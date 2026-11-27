import React, { useState } from 'react';
import { ChevronDown, ChevronUp, RefreshCw, Wifi } from 'lucide-react';

interface HotspotGuideBannerProps {
  isHost: boolean;
  hasLocalLanPeer: boolean;
  isReconnecting: boolean;
  onResyncAudio: () => void;
}

export const HotspotGuideBanner: React.FC<HotspotGuideBannerProps> = ({
  isHost,
  hasLocalLanPeer,
  isReconnecting,
  onResyncAudio,
}) => {
  const [expanded, setExpanded] = useState(true);

  return (
    <section
      aria-label="Offline Hotspot Setup Guide"
      className="rounded-2xl bg-[#0B0D12] border border-white/10 overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full min-h-[56px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Wifi
            className={`w-5 h-5 shrink-0 ${
              hasLocalLanPeer ? 'text-emerald-400' : 'text-amber-500'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white truncate">
              Offline Hotspot Setup Guide
            </div>
            <div className="text-xs text-zinc-400 truncate">
              {hasLocalLanPeer
                ? 'Local LAN Wi-Fi route active'
                : '3-step setup to ride with mobile data off'}
            </div>
          </div>
        </div>

        <span className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 shrink-0">
          {expanded ? (
            <ChevronUp className="w-5 h-5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-5 h-5" aria-hidden="true" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="px-4 sm:px-5 pb-4 pt-1 border-t border-white/8 space-y-4">
          <ol className="space-y-3 text-sm text-zinc-300 pt-2">
            <li className="flex items-start gap-3">
              <span className="font-mono text-xs font-bold text-amber-400 mt-0.5 shrink-0 tabular-nums">
                01.
              </span>
              <span>
                <strong className="text-white font-medium">
                  Connect to the lobby while online.
                </strong>{' '}
                Wait until all riders appear in the lobby list above.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="font-mono text-xs font-bold text-amber-400 mt-0.5 shrink-0 tabular-nums">
                02.
              </span>
              <span>
                <strong className="text-white font-medium">
                  {isHost
                    ? 'Turn on your Phone Hotspot;'
                    : 'Host turns on Phone Hotspot;'}
                </strong>{' '}
                other riders connect to Host&apos;s Wi-Fi.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="font-mono text-xs font-bold text-amber-400 mt-0.5 shrink-0 tabular-nums">
                03.
              </span>
              <span>
                <strong className="text-white font-medium">
                  Turn off mobile data—voice stays connected locally.
                </strong>{' '}
                If audio pauses after switching Wi-Fi, tap Re-sync below.
              </span>
            </li>
          </ol>

          <button
            type="button"
            onClick={onResyncAudio}
            disabled={isReconnecting}
            className="w-full min-h-[48px] px-4 rounded-xl bg-[#151A22] hover:bg-[#1C222D] active:scale-[0.99] border border-white/12 text-sm font-semibold text-amber-400 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-4 h-4 shrink-0 ${isReconnecting ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {isReconnecting ? 'Re-syncing Local Audio...' : 'Re-sync Local Audio'}
            </span>
          </button>
        </div>
      )}
    </section>
  );
};
