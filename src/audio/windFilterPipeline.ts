import { AudioDspSettings, MicStatus } from '../types/intercom';

export interface MicMeterReading {
  rawLevel: number;
  gateOpen: boolean;
  outputLevel: number;
  musicDucked: boolean;
}

export type RideCueType = 'joined' | 'left' | 'resync';

export class WindFilterPipeline {
  private ctx: AudioContext | null = null;
  private rawStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private highPassNode: BiquadFilterNode | null = null;
  private compressorNode: DynamicsCompressorNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private gateGainNode: GainNode | null = null;
  private destinationNode: MediaStreamAudioDestinationNode | null = null;

  // Music routing & auto-ducking nodes
  private musicElement: HTMLAudioElement | null = null;
  private musicSourceNode: MediaElementAudioSourceNode | null = null;
  private musicVolumeGain: GainNode | null = null;
  private musicDuckGain: GainNode | null = null;
  private musicShareGain: GainNode | null = null;
  private musicVolume = 0.65;
  private shareMusicWithLobby = false;
  private musicDucked = false;
  private lastVoiceActivityAt = 0;

  private remoteAnalysers = new Set<() => number>();

  private keepAliveOsc: OscillatorNode | null = null;
  private keepAliveGain: GainNode | null = null;
  private visibilityHandler: (() => void) | null = null;

  private meterTimer: number | null = null;
  private timeDomainBuffer: Uint8Array<ArrayBuffer> | null = null;

  private muted = false;
  private chimesMuted = false;
  private gateOpen = false;
  private lastAboveThresholdAt = 0;
  private settings: AudioDspSettings = {
    highPassHz: 135,
    gateThreshold: 16,
    compressorEnabled: true,
  };

  private onMeterCallback: ((reading: MicMeterReading) => void) | null = null;

  public getProcessedStream(): MediaStream | null {
    return this.destinationNode?.stream ?? null;
  }

  public getAudioContext(): AudioContext | null {
    return this.ctx;
  }

  public setOnMeterUpdate(cb: ((reading: MicMeterReading) => void) | null): void {
    this.onMeterCallback = cb;
  }

  public async initialize(
    initialSettings?: Partial<AudioDspSettings>
  ): Promise<{ stream: MediaStream; micStatus: MicStatus }> {
    if (initialSettings) {
      this.settings = { ...this.settings, ...initialSettings };
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    if (!this.ctx) {
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }

    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Ignore resume failure before user gesture
      }
    }

    if (!this.destinationNode) {
      this.destinationNode = this.ctx.createMediaStreamDestination();
    }

    // Keep mobile AudioContext alive while backgrounded or screen-dimmed
    this.startKeepAliveOscillator();
    this.attachVisibilityResume();
    this.setupMusicNodes();

    let micStatus: MicStatus = 'ready';

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      micStatus = 'unavailable';
      this.startMeterLoop();
      return { stream: this.destinationNode.stream, micStatus };
    }

    try {
      this.rawStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
          channelCount: 1,
        },
        video: false,
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      micStatus =
        name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? 'denied'
          : 'unavailable';
      this.startMeterLoop();
      return { stream: this.destinationNode.stream, micStatus };
    }

    this.buildGraph();
    this.startMeterLoop();

    return { stream: this.destinationNode.stream, micStatus };
  }

  private setupMusicNodes(): void {
    if (!this.ctx || !this.destinationNode) return;
    if (!this.musicVolumeGain) {
      this.musicVolumeGain = this.ctx.createGain();
      this.musicVolumeGain.gain.value = this.musicVolume;
    }
    if (!this.musicDuckGain) {
      this.musicDuckGain = this.ctx.createGain();
      this.musicDuckGain.gain.value = 1.0;
    }
    if (!this.musicShareGain) {
      this.musicShareGain = this.ctx.createGain();
      this.musicShareGain.gain.value = this.shareMusicWithLobby ? 1.0 : 0.0;
    }

    try {
      this.musicVolumeGain.disconnect();
      this.musicDuckGain.disconnect();
      this.musicShareGain.disconnect();
    } catch {
      // ignore
    }

    this.musicVolumeGain.connect(this.musicDuckGain);
    // Rider always hears music locally
    this.musicDuckGain.connect(this.ctx.destination);
    // Mix ducked music into outgoing PeerJS stream when enabled
    this.musicDuckGain.connect(this.musicShareGain);
    this.musicShareGain.connect(this.destinationNode);

    if (this.musicSourceNode) {
      try {
        this.musicSourceNode.disconnect();
        this.musicSourceNode.connect(this.musicVolumeGain);
      } catch {
        // ignore
      }
    }
  }

  public attachMusicElement(el: HTMLAudioElement): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }
    if (!this.destinationNode) {
      this.destinationNode = this.ctx.createMediaStreamDestination();
    }
    this.setupMusicNodes();

    if (this.musicElement === el && this.musicSourceNode) {
      return;
    }

    // createMediaElementSource can only be called once per HTMLAudioElement
    this.musicElement = el;
    try {
      this.musicSourceNode = this.ctx.createMediaElementSource(el);
      if (this.musicVolumeGain) {
        this.musicSourceNode.connect(this.musicVolumeGain);
      }
    } catch {
      // Element already wired to an AudioContext
    }
  }

  public setMusicVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.musicVolume = clamped;
    if (this.ctx && this.musicVolumeGain) {
      this.musicVolumeGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.02);
    }
  }

  public setShareMusicWithLobby(share: boolean): void {
    this.shareMusicWithLobby = share;
    if (this.ctx && this.musicShareGain) {
      this.musicShareGain.gain.setTargetAtTime(
        share ? 1.0 : 0.0,
        this.ctx.currentTime,
        0.03
      );
    }
  }

  private buildGraph(): void {
    if (!this.ctx || !this.rawStream || !this.destinationNode) return;

    this.teardownGraphNodes();

    this.sourceNode = this.ctx.createMediaStreamSource(this.rawStream);

    // 1. High-Pass Filter (120Hz-150Hz) to strip low-frequency helmet wind rumble
    this.highPassNode = this.ctx.createBiquadFilter();
    this.highPassNode.type = 'highpass';
    this.highPassNode.frequency.value = this.settings.highPassHz;
    this.highPassNode.Q.value = 0.707;

    // 2. DynamicsCompressorNode to level out helmet speech vs ambient noise
    this.compressorNode = this.ctx.createDynamicsCompressor();
    this.compressorNode.threshold.value = this.settings.compressorEnabled ? -24 : 0;
    this.compressorNode.knee.value = 18;
    this.compressorNode.ratio.value = this.settings.compressorEnabled ? 6 : 1;
    this.compressorNode.attack.value = 0.003;
    this.compressorNode.release.value = 0.25;

    // 3. AnalyserNode placed pre-gate so meter reflects true mic input vs threshold
    this.analyserNode = this.ctx.createAnalyser();
    this.analyserNode.fftSize = 256;
    this.analyserNode.smoothingTimeConstant = 0.7;
    this.timeDomainBuffer = new Uint8Array(new ArrayBuffer(this.analyserNode.fftSize));

    // 4. GainNode acting as an adjustable smooth Noise Gate + Mute switch
    this.gateGainNode = this.ctx.createGain();
    this.gateGainNode.gain.value = this.muted ? 0 : 1;

    this.sourceNode.connect(this.highPassNode);
    this.highPassNode.connect(this.compressorNode);
    this.compressorNode.connect(this.analyserNode);
    this.analyserNode.connect(this.gateGainNode);
    this.gateGainNode.connect(this.destinationNode);
  }

  private teardownGraphNodes(): void {
    try {
      this.sourceNode?.disconnect();
      this.highPassNode?.disconnect();
      this.compressorNode?.disconnect();
      this.analyserNode?.disconnect();
      this.gateGainNode?.disconnect();
    } catch {
      // Nodes may already be disconnected
    }
    this.sourceNode = null;
    this.highPassNode = null;
    this.compressorNode = null;
    this.analyserNode = null;
    this.gateGainNode = null;
  }

  private startMeterLoop(): void {
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
    }

    const HOLD_MS = 320;
    const DUCK_RESTORE_DELAY_MS = 1200;

    this.meterTimer = window.setInterval(() => {
      if (!this.ctx) return;

      const nowMs = performance.now();
      const nowAudio = this.ctx.currentTime;
      let rawLevel = 0;

      if (this.analyserNode && this.timeDomainBuffer && this.gateGainNode) {
        this.analyserNode.getByteTimeDomainData(this.timeDomainBuffer);

        let sumSquares = 0;
        for (let i = 0; i < this.timeDomainBuffer.length; i++) {
          const normalized = (this.timeDomainBuffer[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / this.timeDomainBuffer.length);
        // Scale RMS into an intuitive 0-100 gauge range
        rawLevel = Math.min(100, Math.round(rms * 340));

        if (this.muted) {
          this.gateOpen = false;
          this.gateGainNode.gain.setTargetAtTime(0, nowAudio, 0.01);
        } else {
          if (rawLevel >= this.settings.gateThreshold) {
            this.lastAboveThresholdAt = nowMs;
            if (!this.gateOpen) {
              this.gateOpen = true;
            }
            this.gateGainNode.gain.setTargetAtTime(1, nowAudio, 0.015);
          } else if (nowMs - this.lastAboveThresholdAt <= HOLD_MS) {
            this.gateOpen = true;
            this.gateGainNode.gain.setTargetAtTime(1, nowAudio, 0.015);
          } else {
            this.gateOpen = false;
            this.gateGainNode.gain.setTargetAtTime(0, nowAudio, 0.08);
          }
        }
      }

      // Check local voice gate OR any incoming remote peer voice activity for auto-ducking
      const localVoiceActive = !this.muted && this.gateOpen && rawLevel >= this.settings.gateThreshold;
      let remoteVoiceActive = false;
      this.remoteAnalysers.forEach((getLevel) => {
        if (getLevel() > 8) {
          remoteVoiceActive = true;
        }
      });

      if (localVoiceActive || remoteVoiceActive) {
        this.lastVoiceActivityAt = nowMs;
        if (!this.musicDucked) {
          this.musicDucked = true;
          this.musicDuckGain?.gain.setTargetAtTime(0.25, nowAudio, 0.06);
        }
      } else if (
        this.musicDucked &&
        nowMs - this.lastVoiceActivityAt >= DUCK_RESTORE_DELAY_MS
      ) {
        this.musicDucked = false;
        this.musicDuckGain?.gain.setTargetAtTime(1.0, nowAudio, 0.22);
      }

      const outputLevel = this.muted || !this.gateOpen ? 0 : rawLevel;
      this.onMeterCallback?.({
        rawLevel,
        gateOpen: this.gateOpen,
        outputLevel,
        musicDucked: this.musicDucked,
      });
    }, 50);
  }

  public updateSettings(next: Partial<AudioDspSettings>): void {
    this.settings = { ...this.settings, ...next };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    if (this.highPassNode && next.highPassHz !== undefined) {
      this.highPassNode.frequency.setTargetAtTime(next.highPassHz, now, 0.02);
    }

    if (this.compressorNode && next.compressorEnabled !== undefined) {
      this.compressorNode.threshold.setTargetAtTime(
        next.compressorEnabled ? -24 : 0,
        now,
        0.02
      );
      this.compressorNode.ratio.setTargetAtTime(
        next.compressorEnabled ? 6 : 1,
        now,
        0.02
      );
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.gateGainNode) {
      const now = this.ctx.currentTime;
      if (muted) {
        this.gateOpen = false;
        this.gateGainNode.gain.setTargetAtTime(0, now, 0.01);
      }
    }
  }

  public setChimesMuted(muted: boolean): void {
    this.chimesMuted = muted;
  }

  public async resumeContext(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  private startKeepAliveOscillator(): void {
    if (!this.ctx || this.keepAliveOsc) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 30;
      gain.gain.value = 0.0001; // Inaudible (-80 dB), keeps mobile audio session active
      osc.connect(gain);
      // Routed ONLY to local AudioContext destination, never to outgoing WebRTC stream
      gain.connect(this.ctx.destination);
      osc.start();
      this.keepAliveOsc = osc;
      this.keepAliveGain = gain;
    } catch {
      // Ignore if AudioContext not yet started
    }
  }

  private stopKeepAliveOscillator(): void {
    try {
      this.keepAliveOsc?.stop();
      this.keepAliveOsc?.disconnect();
      this.keepAliveGain?.disconnect();
    } catch {
      // Ignore already stopped
    }
    this.keepAliveOsc = null;
    this.keepAliveGain = null;
  }

  private attachVisibilityResume(): void {
    if (this.visibilityHandler) return;
    this.visibilityHandler = () => {
      if (document.visibilityState === 'visible' && this.ctx?.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  private detachVisibilityResume(): void {
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
  }

  /**
   * Plays synthesized audio cues strictly to local earbuds (ctx.destination)
   * without entering the outgoing PeerJS MediaStreamDestinationNode.
   */
  public playCue(type: RideCueType): void {
    if (this.chimesMuted || !this.ctx) return;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;

    const scheduleTone = (
      freq: number,
      startOffset: number,
      duration: number,
      peakGain: number,
      wave: OscillatorType = 'sine'
    ) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + startOffset);

      env.gain.setValueAtTime(0.0001, now + startOffset);
      env.gain.linearRampToValueAtTime(peakGain, now + startOffset + 0.014);
      env.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      osc.connect(env);
      env.connect(this.ctx.destination);

      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (type === 'joined') {
      // Soft ascending two-tone chime (C5 -> E5)
      scheduleTone(523.25, 0, 0.13, 0.11, 'sine');
      scheduleTone(659.25, 0.11, 0.18, 0.12, 'sine');
    } else if (type === 'left') {
      // Soft descending two-tone chime (D5 -> A4)
      scheduleTone(587.33, 0, 0.13, 0.11, 'sine');
      scheduleTone(440.0, 0.11, 0.2, 0.11, 'sine');
    } else if (type === 'resync') {
      // Quick single confirmation blip (A5)
      scheduleTone(880.0, 0, 0.09, 0.1, 'triangle');
    }
  }

  public createRemoteAnalyser(stream: MediaStream): {
    getLevel: () => number;
    cleanup: () => void;
  } {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    // Check if stream has audio tracks before creating source
    if (stream.getAudioTracks().length === 0) {
      return {
        getLevel: () => 0,
        cleanup: () => {},
      };
    }

    const remoteSource = this.ctx.createMediaStreamSource(stream);
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.75;
    remoteSource.connect(analyser);

    const buf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    const getLevel = () => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const n = (buf[i] - 128) / 128;
        sum += n * n;
      }
      const rms = Math.sqrt(sum / buf.length);
      return Math.min(100, Math.round(rms * 360));
    };

    this.remoteAnalysers.add(getLevel);

    return {
      getLevel,
      cleanup: () => {
        this.remoteAnalysers.delete(getLevel);
        try {
          remoteSource.disconnect();
          analyser.disconnect();
        } catch {
          // Ignore already disconnected
        }
      },
    };
  }

  public dispose(): void {
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    this.remoteAnalysers.clear();
    this.detachVisibilityResume();
    this.stopKeepAliveOscillator();
    this.teardownGraphNodes();
    try {
      this.musicSourceNode?.disconnect();
      this.musicVolumeGain?.disconnect();
      this.musicDuckGain?.disconnect();
      this.musicShareGain?.disconnect();
    } catch {
      // ignore
    }
    this.musicSourceNode = null;
    this.musicVolumeGain = null;
    this.musicDuckGain = null;
    this.musicShareGain = null;
    this.musicElement = null;
    if (this.rawStream) {
      this.rawStream.getTracks().forEach((t) => t.stop());
      this.rawStream = null;
    }
    if (this.destinationNode) {
      this.destinationNode.stream.getTracks().forEach((t) => t.stop());
      this.destinationNode = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
