import React, { useCallback, useState } from 'react';
import {
  Check,
  Copy,
  Mic,
  MicOff,
  Moon,
  PhoneOff,
  PictureInPicture2,
  Radio,
  RefreshCw,
  Sun,
  UserPlus,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { MicMeterReading } from '../audio/windFilterPipeline';
import { usePiPHud } from '../hooks/usePiPHud';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { useWakeLock } from '../hooks/useWakeLock';
import {
  AudioDspSettings,
  MicStatus,
  PeerTelemetry,
  RiderInfo,
} from '../types/intercom';
import { HotspotGuideBanner } from './HotspotGuideBanner';
import { RideMusicPlayer } from './RideMusicPlayer';
import { RiderCard } from './RiderCard';
import { WindNoiseControls } from './WindNoiseControls';

interface LobbyScreenProps {
  roomCode: string;
  myPeerId: string | null;
  isHost: boolean;
  riders: RiderInfo[];
  remoteStreams: Record<string, MediaStream>;
  telemetry: Record<string, PeerTelemetry>;
  isMuted: boolean;
  chimesMuted: boolean;
  micStatus: MicStatus;
  micMeter: MicMeterReading;
  dspSettings: AudioDspSettings;
  isReconnecting: boolean;
  statusNote: string | null;
  audioResyncNonce: number;
  onToggleMute: () => void;
  onToggleChimesMuted: () => void;
  onUpdateDsp: (next: Partial<AudioDspSettings>) => void;
  onResyncAudio: () => void;
  onRetryMic: () => void;
  onLeaveRide: () => void;
  onAttachMusicElement: (el: HTMLAudioElement) => void;
  onSetMusicVolume: (volume: number) => void;
  onSetShareMusicWithLobby: (share: boolean) => void;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  roomCode,
  myPeerId,
  isHost,
  riders,
  remoteStreams,
  telemetry,
  isMuted,
  chimesMuted,
  micStatus,
  micMeter,
  dspSettings,
  isReconnecting,
  statusNote,
  audioResyncNonce,
  onToggleMute,
  onToggleChimesMuted,
  onUpdateDsp,
  onResyncAudio,
  onRetryMic,
  onLeaveRide,
  onAttachMusicElement,
  onSetMusicVolume,
  onSetShareMusicWithLobby,
}) => {
  const [copied, setCopied] = useState(false);
  const [trackName, setTrackName] = useState<string | null>(null);
  const [isMusicPlaying, setIsMusicPlaying] = useState(false);

  const handleTrackStateChange = useCallback(
    (name: string | null, playing: boolean) => {
      setTrackName(name);
      setIsMusicPlaying(playing);
    },
    []
  );

  const isOnline = useOnlineStatus();
  const {
    supported: wakeLockSupported,
    keepAwakeEnabled,
    isLocked: wakeLockActive,
    toggleKeepAwake,
  } = useWakeLock(true);

  const formattedCode = `RIDE-${roomCode}`;
  const openSlots = Math.max(0, 4 - riders.length);
  const hasLocalLanPeer = Object.entries(telemetry).some(
    ([pid, t]) => pid !== myPeerId && t.routeType === 'local-lan'
  );

  const { canvasRef, videoRef, isPipActive, pipError, togglePiP } = usePiPHud({
    roomCode,
    myPeerId,
    riders,
    telemetry,
    isMuted,
    hasLocalLanPeer,
    trackName,
    isMusicPlaying,
    isMusicDucked: micMeter.musicDucked,
  });

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(formattedCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback copy if clipboard API restricted
      const input = document.createElement('input');
      input.value = formattedCode;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[#050608] text-zinc-100 pb-24">
      {/* Offscreen PiP HUD canvas & video stream elements */}
      <canvas
        ref={canvasRef}
        width={480}
        height={270}
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 pointer-events-none opacity-0"
      />
      <video
        ref={videoRef}
        muted
        playsInline
        autoPlay
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-px h-px pointer-events-none opacity-0"
      />

      {/* Compact Non-Sticky Top Bar */}
      <header className="w-full border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <Radio className="w-5 h-5 text-amber-500" aria-hidden="true" />
            <span className="font-display text-2xl font-bold tracking-tight text-white">
              MotoMesh
            </span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 text-xs sm:text-sm text-zinc-400 whitespace-nowrap shrink-0">
            {!isOnline && (
              <span className="inline-flex items-center gap-1 text-amber-400 font-medium">
                <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Offline</span>
              </span>
            )}
            <span className="font-mono tabular-nums text-zinc-200 hidden sm:inline">
              {riders.length}/4 Riders · {isHost ? 'Host' : 'Joined'}
            </span>
            <button
              type="button"
              onClick={togglePiP}
              aria-pressed={isPipActive}
              className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isPipActive
                  ? 'bg-amber-500 text-zinc-950 border-amber-400'
                  : 'bg-[#151A22] hover:bg-[#1D2430] text-zinc-100 border-white/15'
              }`}
            >
              <PictureInPicture2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isPipActive ? 'Close HUD' : 'Mini HUD (PiP)'}</span>
            </button>
          </div>
        </div>
      </header>

      {pipError && (
        <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 pt-3">
          <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 px-4 py-2 text-xs text-amber-200">
            {pipError}
          </div>
        </div>
      )}

      {/* Main Responsive Workspace */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-7 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Room Code Banner + 4-Rider Live Audio Visualizer Grid */}
        <div className="lg:col-span-7 space-y-5">
          {/* Room Code & One-Tap Copy Card */}
          <section
            aria-label="Ride Lobby Code"
            className="rounded-2xl bg-[#0B0D12] border border-white/10 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="text-xs text-zinc-400">
                Share code with up to 3 other riders
              </div>
              <div className="font-mono text-3xl sm:text-4xl font-bold tracking-[0.14em] text-amber-400 tabular-nums">
                {formattedCode}
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopyCode}
              className={`min-h-[48px] px-5 rounded-xl font-semibold text-sm flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                copied
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'bg-[#151A22] hover:bg-[#1D2430] text-white border border-white/15'
              }`}
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Copy Code</span>
                </>
              )}
            </button>
          </section>

          {/* Keep Screen Awake & System Chimes Controls */}
          <section
            aria-label="Riding Screen and Chime Controls"
            className="grid grid-cols-2 gap-3"
          >
            <button
              type="button"
              onClick={toggleKeepAwake}
              aria-pressed={keepAwakeEnabled}
              className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                keepAwakeEnabled
                  ? 'bg-[#10151D] border-amber-500/45 text-white'
                  : 'bg-[#0B0D12] border-white/10 text-zinc-400'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                {keepAwakeEnabled ? (
                  <Sun className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                ) : (
                  <Moon className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
                )}
                <span className="text-xs font-semibold truncate">
                  Keep Screen Awake
                </span>
              </span>
              <span
                className={`text-[11px] font-mono shrink-0 ${
                  keepAwakeEnabled ? 'text-amber-400' : 'text-zinc-500'
                }`}
              >
                {!wakeLockSupported
                  ? 'Auto'
                  : keepAwakeEnabled
                    ? wakeLockActive
                      ? 'On'
                      : 'Armed'
                    : 'Off'}
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleChimesMuted}
              aria-pressed={!chimesMuted}
              className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                !chimesMuted
                  ? 'bg-[#10151D] border-white/15 text-white'
                  : 'bg-[#0B0D12] border-white/10 text-zinc-400'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                {chimesMuted ? (
                  <VolumeX className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                )}
                <span className="text-xs font-semibold truncate">
                  System Chimes
                </span>
              </span>
              <span
                className={`text-[11px] font-mono shrink-0 ${
                  chimesMuted ? 'text-zinc-500' : 'text-emerald-400'
                }`}
              >
                {chimesMuted ? 'Muted' : 'On'}
              </span>
            </button>
          </section>

          {statusNote && (
            <div className="rounded-xl border border-white/10 bg-[#0E1116] px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-zinc-300">
              <span>{statusNote}</span>
              <button
                type="button"
                onClick={onResyncAudio}
                disabled={isReconnecting}
                className="min-h-[36px] px-3 rounded-lg bg-amber-500/15 text-amber-400 font-semibold hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Re-sync Local Audio
              </button>
            </div>
          )}

          {/* Connected Riders Mesh Grid */}
          <section aria-label="Connected Riders" className="space-y-3">
            <div className="flex items-center justify-between">
              <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                Active Intercom Mesh
              </h1>
              <span className="text-xs text-zinc-400 font-mono tabular-nums">
                {riders.length} of 4 Connected
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              {riders.map((rider) => (
                <RiderCard
                  key={rider.peerId}
                  rider={rider}
                  isSelf={rider.peerId === myPeerId}
                  telemetry={telemetry[rider.peerId]}
                  remoteStream={remoteStreams[rider.peerId]}
                  audioResyncNonce={audioResyncNonce}
                />
              ))}

              {Array.from({ length: openSlots }).map((_, idx) => (
                <div
                  key={`open-${idx}`}
                  className="rounded-2xl border border-dashed border-white/10 bg-[#07090C] p-4 sm:p-5 flex flex-col items-center justify-center text-center gap-2 min-h-[194px]"
                >
                  <div className="w-14 h-14 rounded-full border border-white/10 bg-[#0B0E14] flex items-center justify-center text-zinc-600">
                    <UserPlus className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="text-xs font-medium text-zinc-500">
                    Open Rider Slot
                  </div>
                  <div className="text-[11px] font-mono text-zinc-600">
                    Code {formattedCode}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right Column: Hotspot Guide, Ride Music Player & Wind-Noise DSP Console */}
        <div className="lg:col-span-5 space-y-5">
          <HotspotGuideBanner
            isHost={isHost}
            hasLocalLanPeer={hasLocalLanPeer}
            isReconnecting={isReconnecting}
            onResyncAudio={onResyncAudio}
          />

          <RideMusicPlayer
            isDucked={micMeter.musicDucked}
            onAttachMusicElement={onAttachMusicElement}
            onSetMusicVolume={onSetMusicVolume}
            onSetShareWithLobby={onSetShareMusicWithLobby}
            onTrackStateChange={handleTrackStateChange}
          />

          <WindNoiseControls
            settings={dspSettings}
            onUpdate={onUpdateDsp}
            micMeter={micMeter}
            micStatus={micStatus}
            isMuted={isMuted}
            onRetryMic={onRetryMic}
          />
        </div>
      </main>

      {/* Fixed Thumb-Zone Control Dock (<= 76px height, well within 15% mobile sticky cap) */}
      <nav
        aria-label="Intercom Primary Controls"
        className="fixed bottom-0 left-0 right-0 z-40 bg-[#07090D]/95 backdrop-blur-md border-t border-white/12"
      >
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-[74px] flex items-center justify-between gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={isMuted}
            className={`flex-1 min-h-[52px] px-4 rounded-xl font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap ${
              isMuted
                ? 'bg-red-500 text-white hover:bg-red-400'
                : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
            }`}
          >
            {isMuted ? (
              <>
                <MicOff className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Unmute Mic</span>
              </>
            ) : (
              <>
                <Mic className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Mute Mic</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onResyncAudio}
            disabled={isReconnecting}
            title="Re-sync Local Audio (ICE Restart)"
            className="min-h-[52px] px-3.5 sm:px-5 rounded-xl bg-[#151A22] hover:bg-[#1D2430] active:scale-[0.98] border border-white/15 text-zinc-100 font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw
              className={`w-4 h-4 text-amber-400 shrink-0 ${
                isReconnecting ? 'animate-spin' : ''
              }`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Re-sync Local Audio</span>
            <span className="sm:hidden">Re-sync</span>
          </button>

          <button
            type="button"
            onClick={onLeaveRide}
            className="min-h-[52px] px-4 sm:px-5 rounded-xl bg-red-950/60 hover:bg-red-900/70 active:scale-[0.98] border border-red-500/35 text-red-200 font-semibold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <PhoneOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Leave Ride</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
