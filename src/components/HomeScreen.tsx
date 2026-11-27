import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Mic, Radio, ShieldAlert, Users, Wifi, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { parseRoomCode } from '../webrtc/useMotoMesh';
import { PWAInstallButton } from './PWAInstallButton';

interface HomeScreenProps {
  defaultName: string;
  onNameChange: (name: string) => void;
  onCreateLobby: (name: string) => Promise<void>;
  onJoinLobby: (code: string, name: string) => Promise<void>;
  isLoading: boolean;
  errorMessage: string | null;
  onClearError: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  defaultName,
  onNameChange,
  onCreateLobby,
  onJoinLobby,
  isLoading,
  errorMessage,
  onClearError,
}) => {
  const [view, setView] = useState<'home' | 'join'>('home');
  const [riderName, setRiderName] = useState(defaultName);
  const [codeInput, setCodeInput] = useState('');
  const isOnline = useOnlineStatus();

  const handleNameUpdate = (val: string) => {
    setRiderName(val);
    onNameChange(val);
  };

  const handleCodeChange = (val: string) => {
    // Allow pasting full "RIDE-4K9A" or typing 4 alphanumeric chars
    const stripped = val
      .toUpperCase()
      .replace(/^RIDE[-\s]?/, '')
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 4);
    setCodeInput(stripped);
    if (errorMessage) onClearError();
  };

  const parsedJoinCode = parseRoomCode(codeInput);

  const handleSubmitJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsedJoinCode || isLoading) return;
    onJoinLobby(parsedJoinCode, riderName);
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[#050608] text-zinc-100">
      {/* Compact Top Bar */}
      <header className="w-full border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <Radio className="w-5 h-5 text-amber-500" aria-hidden="true" />
            <span className="font-display text-2xl font-bold tracking-tight text-white">
              MotoMesh
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs sm:text-sm text-zinc-400 whitespace-nowrap">
              P2P Rider Intercom · Up to 4 Riders
            </span>
            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center py-8 sm:py-12">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Primary Action Column */}
          <section className="lg:col-span-7 flex flex-col gap-6">
            <div className="space-y-3">
              <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-white leading-[1.05] text-balance">
                Helmet-to-helmet voice over local hotspot
              </h1>
              <p className="text-sm sm:text-base text-zinc-400 max-w-xl leading-relaxed">
                Start a 4-rider voice mesh while online, switch onto the lead rider&apos;s
                phone hotspot, and keep talking with mobile data turned off.
              </p>
            </div>

            {!isOnline && (
              <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/35 bg-amber-950/25 px-4 py-3 text-xs sm:text-sm text-amber-200">
                <WifiOff className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>
                  Offline Mode — App shell cached. Connect online briefly to pair a new
                  ride lobby before switching to hotspot.
                </span>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-3 text-sm text-red-200"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={onClearError}
                  aria-label="Dismiss error"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-red-300 hover:bg-red-500/15 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Rider Callsign Input */}
            <div className="space-y-2 max-w-lg">
              <label
                htmlFor="rider-name-input"
                className="block text-sm font-medium text-zinc-300"
              >
                Rider Callsign
              </label>
              <input
                id="rider-name-input"
                type="text"
                maxLength={20}
                value={riderName}
                onChange={(e) => handleNameUpdate(e.target.value)}
                placeholder="e.g., Alex · Lead"
                className="w-full min-h-[52px] rounded-xl bg-[#0E1116] border border-white/15 px-4 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition-colors"
              />
            </div>

            {view === 'home' ? (
              <div className="flex flex-col gap-3.5 max-w-lg pt-1">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => onCreateLobby(riderName)}
                  className="w-full min-h-[64px] px-6 py-4 rounded-2xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] disabled:opacity-60 text-zinc-950 font-bold text-lg flex items-center justify-between transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                >
                  <span className="flex items-center gap-3 whitespace-nowrap">
                    <Users className="w-6 h-6 shrink-0" aria-hidden="true" />
                    <span>{isLoading ? 'Starting Lobby...' : 'Create Ride Lobby'}</span>
                  </span>
                  <ArrowRight className="w-5 h-5 shrink-0" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    onClearError();
                    setView('join');
                  }}
                  className="w-full min-h-[64px] px-6 py-4 rounded-2xl bg-[#0E1116] hover:bg-[#151A22] active:scale-[0.99] disabled:opacity-60 border border-white/15 text-zinc-100 font-semibold text-lg flex items-center justify-between transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                >
                  <span className="flex items-center gap-3 whitespace-nowrap">
                    <Wifi className="w-6 h-6 text-amber-500 shrink-0" aria-hidden="true" />
                    <span>Join Ride Lobby</span>
                  </span>
                  <ArrowRight className="w-5 h-5 text-zinc-400 shrink-0" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSubmitJoin}
                className="flex flex-col gap-4 max-w-lg rounded-2xl bg-[#0B0E13] border border-white/12 p-5"
              >
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      onClearError();
                      setView('home');
                    }}
                    className="min-h-[44px] px-2 -ml-2 inline-flex items-center gap-2 text-sm font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                  <span className="text-xs text-zinc-400">Enter 4-character ride code</span>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="room-code-input"
                    className="block text-sm font-medium text-zinc-300"
                  >
                    Room Code
                  </label>
                  <div className="flex items-center rounded-xl bg-[#050608] border border-white/15 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 overflow-hidden">
                    <span className="pl-4 pr-2 font-mono text-xl sm:text-2xl font-bold text-zinc-500 select-none">
                      RIDE-
                    </span>
                    <input
                      id="room-code-input"
                      type="text"
                      autoFocus
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={9}
                      value={codeInput}
                      onChange={(e) => handleCodeChange(e.target.value)}
                      placeholder="4K9A"
                      className="w-full min-h-[60px] bg-transparent pr-4 font-mono text-2xl sm:text-3xl font-bold tracking-[0.22em] text-amber-400 placeholder:text-zinc-700 focus:outline-none uppercase"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!parsedJoinCode || isLoading}
                  className="w-full min-h-[60px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.99] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-bold text-lg flex items-center justify-center gap-2.5 transition-all cursor-pointer"
                >
                  <span>{isLoading ? 'Connecting...' : 'Connect to Ride'}</span>
                  <ArrowRight className="w-5 h-5" aria-hidden="true" />
                </button>
              </form>
            )}
          </section>

          {/* Technical Architecture Overview Column */}
          <aside className="lg:col-span-5 rounded-2xl bg-[#0B0D12] border border-white/10 p-6 space-y-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <h2 className="font-display text-2xl font-bold tracking-tight text-white">
                Built for the road
              </h2>
              <Mic className="w-5 h-5 text-amber-500" aria-hidden="true" />
            </div>

            <ol className="space-y-5">
              <li className="space-y-1">
                <div className="text-sm font-semibold text-white">
                  01. Local Hotspot Mesh
                </div>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Configures WebRTC ICE to prefer local host LAN routes alongside STUN so
                  voice travels directly over your group&apos;s phone Wi-Fi hotspot.
                </p>
              </li>

              <li className="border-t border-white/8 pt-4 space-y-1">
                <div className="text-sm font-semibold text-white">
                  02. Wind-Noise Filtering
                </div>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Routes helmet mic audio through a 120–150 Hz high-pass filter, speech
                  dynamics compressor, and adjustable noise gate before transmission.
                </p>
              </li>

              <li className="border-t border-white/8 pt-4 space-y-1">
                <div className="text-sm font-semibold text-white">
                  03. One-Tap ICE Re-Sync
                </div>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Switching onto a hotspot changes your device IP—use Re-sync Local Audio
                  to trigger an instant ICE restart without dropping the lobby.
                </p>
              </li>
            </ol>
          </aside>
        </div>
      </main>
    </div>
  );
};
