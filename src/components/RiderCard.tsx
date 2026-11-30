import React, { useEffect, useRef } from 'react';
import { Mic, MicOff, Wifi, Globe, Radio } from 'lucide-react';
import { PeerTelemetry, RiderInfo } from '../types/intercom';

interface RiderCardProps {
  rider: RiderInfo;
  isSelf: boolean;
  telemetry?: PeerTelemetry;
  remoteStream?: MediaStream;
  audioResyncNonce?: number;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'RD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export const RiderCard: React.FC<RiderCardProps> = ({
  rider,
  isSelf,
  telemetry,
  remoteStream,
  audioResyncNonce = 0,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !remoteStream || isSelf) return;

    const attachAndPlay = () => {
      if (audioResyncNonce > 0) {
        // Force browser media sink rebind after hotspot/mobile data interface changes
        el.srcObject = null;
      }
      if (el.srcObject !== remoteStream) {
        el.srcObject = remoteStream;
      }
      el.play().catch(() => {
        // Mobile browsers may require an explicit tap (handled by Re-sync Local Audio or Mute toggle)
      });
    };

    attachAndPlay();

    const handleAddTrack = () => attachAndPlay();
    remoteStream.addEventListener('addtrack', handleAddTrack);
    return () => {
      remoteStream.removeEventListener('addtrack', handleAddTrack);
    };
  }, [remoteStream, isSelf, audioResyncNonce]);

  const level = telemetry?.level ?? 0;
  const isSpeaking = Boolean(!rider.isMuted && telemetry?.speaking);
  const routeType = telemetry?.routeType ?? 'connecting';

  // Ring scale driven by live Web Audio RMS amplitude (compositor-only transform + opacity)
  const ringScale = isSpeaking ? 1 + Math.min(0.28, (level / 100) * 0.28) : 1;
  const ringOpacity = isSpeaking ? 0.35 + Math.min(0.6, (level / 100) * 0.6) : 0;

  let routeLabel = 'Connecting';
  let RouteIcon = Radio;
  if (isSelf) {
    routeLabel = 'This Device';
    RouteIcon = Radio;
  } else if (routeType === 'local-lan') {
    routeLabel = 'Local Hotspot';
    RouteIcon = Wifi;
  } else if (routeType === 'stun-p2p') {
    routeLabel = 'Direct P2P';
    RouteIcon = Globe;
  } else if (routeType === 'relay') {
    routeLabel = 'Relay';
    RouteIcon = Globe;
  } else if (routeType === 'disconnected') {
    routeLabel = 'Re-sync Needed';
    RouteIcon = Wifi;
  }

  return (
    <div
      className={`relative rounded-2xl border p-4 sm:p-5 flex flex-col items-center text-center gap-3.5 transition-colors ${
        isSpeaking
          ? 'bg-[#10151D] border-amber-500/60'
          : 'bg-[#0B0D12] border-white/10'
      }`}
    >
      {/* Hidden audio playback element for remote peer */}
      {!isSelf && <audio ref={audioRef} autoPlay playsInline className="hidden" />}

      {/* Live Audio Visualizer Ring around Rider Avatar */}
      <div className="relative w-20 h-20 flex items-center justify-center">
        {/* Outer reactive visualizer ring */}
        <div
          aria-hidden="true"
          style={{
            transform: `scale(${ringScale})`,
            opacity: ringOpacity,
          }}
          className="absolute inset-0 rounded-full border-2 border-amber-400 bg-amber-500/15 transition-transform duration-75 ease-out pointer-events-none"
        />

        {/* Secondary subtle outer pulse ring when speaking strongly */}
        <div
          aria-hidden="true"
          style={{
            transform: `scale(${isSpeaking ? 1.12 + (level / 100) * 0.22 : 1})`,
            opacity: isSpeaking && level > 25 ? 0.35 : 0,
          }}
          className="absolute inset-0 rounded-full border border-amber-300/60 transition-transform duration-100 ease-out pointer-events-none"
        />

        {/* Core circular emblem */}
        <div
          className={`relative w-16 h-16 rounded-full flex items-center justify-center font-display text-2xl font-bold tracking-wide border-2 transition-colors ${
            rider.isMuted
              ? 'bg-[#141820] border-red-500/40 text-zinc-400'
              : isSpeaking
                ? 'bg-amber-500 text-zinc-950 border-amber-300'
                : 'bg-[#141820] border-white/15 text-zinc-100'
          }`}
        >
          {getInitials(rider.name)}
        </div>
      </div>

      {/* Rider Name & Unboxed Role Metadata */}
      <div className="space-y-1 min-w-0 w-full">
        <div className="text-base font-semibold text-white truncate px-1">
          {rider.name}
        </div>
        <div className="flex items-center justify-center gap-1.5 text-xs text-zinc-400">
          <span>{rider.isHost ? 'Host' : 'Rider'}</span>
          {isSelf && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-400 font-medium">You</span>
            </>
          )}
        </div>
      </div>

      {/* Explicit State & Route Readout (Icon + Text, never hue-only) */}
      <div className="w-full pt-2.5 border-t border-white/8 flex items-center justify-between gap-2 text-xs">
        <span
          className={`inline-flex items-center gap-1.5 font-medium ${
            rider.isMuted
              ? 'text-red-400'
              : isSpeaking
                ? 'text-amber-400'
                : 'text-emerald-400'
          }`}
        >
          {rider.isMuted ? (
            <MicOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{rider.isMuted ? 'Muted' : isSpeaking ? 'Speaking' : 'Ready'}</span>
        </span>

        <span
          className={`inline-flex items-center gap-1 text-xs ${
            routeType === 'local-lan'
              ? 'text-emerald-400'
              : routeType === 'disconnected'
                ? 'text-red-400'
                : 'text-zinc-400'
          }`}
        >
          <RouteIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{routeLabel}</span>
        </span>
      </div>
    </div>
  );
};
