import { useCallback, useEffect, useRef, useState } from 'react';
import { PeerTelemetry, RiderInfo } from '../types/intercom';

export interface PiPHudState {
  roomCode: string;
  myPeerId: string | null;
  riders: RiderInfo[];
  telemetry: Record<string, PeerTelemetry>;
  isMuted: boolean;
  hasLocalLanPeer: boolean;
  trackName: string | null;
  isMusicPlaying: boolean;
  isMusicDucked: boolean;
}

export function usePiPHud(state: PiPHudState) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const renderTimerRef = useRef<number | null>(null);
  const stateRef = useRef<PiPHudState>(state);
  stateRef.current = state;

  const [isPipActive, setIsPipActive] = useState(false);
  const [pipError, setPipError] = useState<string | null>(null);

  const pipSupported =
    typeof document !== 'undefined' &&
    Boolean(document.pictureInPictureEnabled) &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype;

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const s = stateRef.current;
    const w = canvas.width;
    const h = canvas.height;

    // OLED deep carbon background
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, w, h);

    // Top HUD bar
    ctx.fillStyle = '#0E1116';
    ctx.fillRect(0, 0, w, 58);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 58);
    ctx.lineTo(w, 58);
    ctx.stroke();

    // Brand + Room Code
    ctx.fillStyle = '#F59E0B';
    ctx.font = 'bold 22px "JetBrains Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(`RIDE-${s.roomCode}`, 18, 29);

    // Transport Route Status
    const remoteRiders = s.riders.filter((r) => r.peerId !== s.myPeerId);
    let routeText = 'SOLO';
    let routeColor = '#A1A1AA';
    if (s.hasLocalLanPeer) {
      routeText = 'LOCAL HOTSPOT';
      routeColor = '#34D399';
    } else if (remoteRiders.length > 0) {
      const anyDisconnected = remoteRiders.some(
        (r) => s.telemetry[r.peerId]?.routeType === 'disconnected'
      );
      if (anyDisconnected) {
        routeText = 'RE-SYNC NEEDED';
        routeColor = '#F87171';
      } else {
        routeText = 'DIRECT P2P';
        routeColor = '#FBBF24';
      }
    }

    ctx.fillStyle = routeColor;
    ctx.font = 'bold 13px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(routeText, w - 18, 20);

    // Mic Mute Indicator
    ctx.fillStyle = s.isMuted ? '#EF4444' : '#34D399';
    ctx.font = 'bold 13px "JetBrains Mono", monospace';
    ctx.fillText(s.isMuted ? 'MIC MUTED' : 'MIC LIVE', w - 18, 40);
    ctx.textAlign = 'left';

    // Connected Riders List (up to 4)
    const startY = 74;
    const rowHeight = 36;
    const displayRiders = s.riders.slice(0, 4);

    displayRiders.forEach((rider, idx) => {
      const y = startY + idx * rowHeight;
      const t = s.telemetry[rider.peerId];
      const level = t?.level ?? 0;
      const speaking = Boolean(!rider.isMuted && t?.speaking);

      // Row card background
      ctx.fillStyle = speaking ? '#141B24' : '#0B0D12';
      ctx.beginPath();
      ctx.roundRect(16, y, w - 32, 30, 8);
      ctx.fill();

      ctx.strokeStyle = speaking ? 'rgba(245,158,11,0.75)' : 'rgba(255,255,255,0.08)';
      ctx.lineWidth = speaking ? 1.5 : 1;
      ctx.stroke();

      // Speaking activity dot
      ctx.fillStyle = rider.isMuted
        ? '#EF4444'
        : speaking
          ? '#F59E0B'
          : '#3F3F46';
      ctx.beginPath();
      ctx.arc(32, y + 15, speaking ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Rider Callsign
      ctx.fillStyle = '#F4F4F5';
      ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
      const label =
        rider.peerId === s.myPeerId ? `${rider.name} (You)` : rider.name;
      ctx.fillText(label.slice(0, 22), 48, y + 15);

      // Right-aligned live audio meter bar + status
      const barWidth = 64;
      const barX = w - 30 - barWidth;
      ctx.fillStyle = '#181C24';
      ctx.fillRect(barX, y + 11, barWidth, 8);

      if (!rider.isMuted && level > 0) {
        ctx.fillStyle = speaking ? '#F59E0B' : '#10B981';
        ctx.fillRect(barX, y + 11, Math.min(barWidth, (level / 100) * barWidth), 8);
      } else if (rider.isMuted) {
        ctx.fillStyle = '#F87171';
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText('MUTED', w - 28, y + 15);
        ctx.textAlign = 'left';
      }
    });

    // Bottom Track Strip
    ctx.fillStyle = '#0E1116';
    ctx.fillRect(0, h - 42, w, 42);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(0, h - 42);
    ctx.lineTo(w, h - 42);
    ctx.stroke();

    ctx.fillStyle = s.trackName && s.isMusicPlaying ? '#F59E0B' : '#71717A';
    ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
    const trackDisplay = s.trackName
      ? `♪ ${s.isMusicPlaying ? '' : '(Paused) '}${s.trackName}`
      : '♪ No Ride Music Playing';
    ctx.fillText(trackDisplay.slice(0, 38), 18, h - 21);

    if (s.isMusicPlaying && s.isMusicDucked) {
      ctx.fillStyle = '#FBBF24';
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText('DUCKED', w - 18, h - 21);
      ctx.textAlign = 'left';
    }
  }, []);

  const stopPipLoop = useCallback(() => {
    if (renderTimerRef.current !== null) {
      window.clearInterval(renderTimerRef.current);
      renderTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleLeavePiP = () => {
      setIsPipActive(false);
      stopPipLoop();
    };

    video.addEventListener('leavepictureinpicture', handleLeavePiP);
    return () => {
      video.removeEventListener('leavepictureinpicture', handleLeavePiP);
    };
  }, [stopPipLoop]);

  useEffect(() => {
    return () => {
      if (document.pictureInPictureElement === videoRef.current) {
        document.exitPictureInPicture().catch(() => {});
      }
      stopPipLoop();
    };
  }, [stopPipLoop]);

  const togglePiP = useCallback(async () => {
    setPipError(null);
    const canvas = canvasRef.current;
    const video = videoRef.current;

    if (!canvas || !video) return;

    if (document.pictureInPictureElement === video) {
      try {
        await document.exitPictureInPicture();
      } catch {
        // ignore
      }
      setIsPipActive(false);
      stopPipLoop();
      return;
    }

    if (!document.pictureInPictureEnabled || typeof video.requestPictureInPicture !== 'function') {
      setPipError('Picture-in-Picture is not supported in this browser.');
      return;
    }

    try {
      drawFrame();
      const stream = canvas.captureStream(15);
      streamRef.current = stream;
      video.srcObject = stream;
      await video.play();
      await video.requestPictureInPicture();

      setIsPipActive(true);
      if (renderTimerRef.current !== null) {
        window.clearInterval(renderTimerRef.current);
      }
      // setInterval continues ticking in background while PiP is open
      renderTimerRef.current = window.setInterval(drawFrame, 67);
    } catch {
      stopPipLoop();
      setIsPipActive(false);
      setPipError('Could not launch Mini HUD Picture-in-Picture.');
    }
  }, [drawFrame, stopPipLoop]);

  return {
    canvasRef,
    videoRef,
    pipSupported,
    isPipActive,
    pipError,
    togglePiP,
  };
}
