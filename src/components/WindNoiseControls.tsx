import React from 'react';
import { Mic, Sliders, Wind } from 'lucide-react';
import { MicMeterReading } from '../audio/windFilterPipeline';
import { AudioDspSettings, MicStatus } from '../types/intercom';

interface WindNoiseControlsProps {
  settings: AudioDspSettings;
  onUpdate: (next: Partial<AudioDspSettings>) => void;
  micMeter: MicMeterReading;
  micStatus: MicStatus;
  isMuted: boolean;
  onRetryMic: () => void;
}

const HIGH_PASS_OPTIONS = [120, 135, 150];

export const WindNoiseControls: React.FC<WindNoiseControlsProps> = ({
  settings,
  onUpdate,
  micMeter,
  micStatus,
  isMuted,
  onRetryMic,
}) => {
  const gateStateLabel = isMuted
    ? 'Mic Muted'
    : micMeter.gateOpen
      ? 'Gate Open · Transmitting'
      : 'Gate Closed · Wind Cut';

  return (
    <section
      aria-label="Wind-Noise and Microphone Sensitivity Controls"
      className="rounded-2xl bg-[#0B0D12] border border-white/10 p-4 sm:p-5 space-y-5"
    >
      <div className="flex items-center justify-between gap-3 border-b border-white/8 pb-3.5">
        <div className="flex items-center gap-2.5">
          <Wind className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">Wind-Noise Audio DSP</h2>
        </div>
        <span className="font-mono text-xs text-zinc-400 tabular-nums">
          {settings.highPassHz} Hz HPF
        </span>
      </div>

      {micStatus !== 'ready' && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-200">
            <Mic className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>
              {micStatus === 'denied'
                ? 'Microphone permission blocked. Listen-only mode active.'
                : 'No active microphone detected. Listen-only mode active.'}
            </span>
          </div>
          <button
            type="button"
            onClick={onRetryMic}
            className="min-h-[40px] px-3 rounded-lg bg-amber-500 text-zinc-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Enable Mic
          </button>
        </div>
      )}

      {/* Noise Gate / Mic Sensitivity Slider + Live Input Meter */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <label htmlFor="noise-gate-slider" className="font-medium text-zinc-200">
            Noise Gate / Mic Sensitivity
          </label>
          <span
            className={`font-mono tabular-nums font-medium ${
              isMuted
                ? 'text-red-400'
                : micMeter.gateOpen
                  ? 'text-emerald-400'
                  : 'text-zinc-400'
            }`}
          >
            {gateStateLabel}
          </span>
        </div>

        {/* Live Pre-Gate Mic Meter Bar with Threshold Marker */}
        <div className="relative h-3 w-full rounded-full bg-[#161B24] overflow-hidden border border-white/8">
          <div
            style={{
              transform: `scaleX(${Math.max(0.01, micMeter.rawLevel / 100)})`,
              transformOrigin: 'left center',
            }}
            className={`h-full w-full transition-transform duration-75 ${
              isMuted
                ? 'bg-zinc-600'
                : micMeter.gateOpen
                  ? 'bg-emerald-500'
                  : 'bg-amber-500/70'
            }`}
          />
          <div
            aria-hidden="true"
            style={{ left: `${settings.gateThreshold}%` }}
            className="absolute top-0 bottom-0 w-0.5 bg-white shadow-sm"
          />
        </div>

        <div className="flex items-center gap-3 pt-1">
          <input
            id="noise-gate-slider"
            type="range"
            min={0}
            max={80}
            step={1}
            value={settings.gateThreshold}
            onChange={(e) => onUpdate({ gateThreshold: Number(e.target.value) })}
            className="moto-slider w-full min-h-[44px]"
          />
          <span className="font-mono text-xs text-zinc-300 w-10 text-right tabular-nums shrink-0">
            {settings.gateThreshold}%
          </span>
        </div>
        <p className="text-xs text-zinc-500">
          Raise threshold above steady wind rumble so only your voice opens the mic.
        </p>
      </div>

      {/* High-Pass Wind Rumble Filter Selector (120Hz - 150Hz) */}
      <div className="space-y-2 pt-1 border-t border-white/8">
        <div className="flex items-center justify-between text-xs pt-2">
          <span className="font-medium text-zinc-200 flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
            <span>High-Pass Wind Cut</span>
          </span>
          <span className="text-zinc-400">Cuts low-end rumble</span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {HIGH_PASS_OPTIONS.map((hz) => {
            const active = settings.highPassHz === hz;
            return (
              <button
                key={hz}
                type="button"
                onClick={() => onUpdate({ highPassHz: hz })}
                className={`min-h-[44px] rounded-xl font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-500 text-zinc-950'
                    : 'bg-[#151A22] text-zinc-300 hover:bg-[#1C222D] border border-white/10'
                }`}
              >
                {hz} Hz
              </button>
            );
          })}
        </div>
      </div>

      {/* Dynamics Compressor Toggle */}
      <div className="pt-2 border-t border-white/8 flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-medium text-zinc-200">Speech Dynamics Leveler</div>
          <div className="text-xs text-zinc-400">
            Balances loud helmet speech vs. road noise
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.compressorEnabled}
          onClick={() => onUpdate({ compressorEnabled: !settings.compressorEnabled })}
          className={`min-h-[44px] min-w-[74px] px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            settings.compressorEnabled
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              : 'bg-[#151A22] text-zinc-400 border border-white/10'
          }`}
        >
          {settings.compressorEnabled ? 'Active' : 'Bypass'}
        </button>
      </div>
    </section>
  );
};
