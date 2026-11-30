import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Music,
  Pause,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  Volume2,
} from 'lucide-react';
import { MusicTrack } from '../types/intercom';

interface RideMusicPlayerProps {
  isDucked: boolean;
  onAttachMusicElement: (el: HTMLAudioElement) => void;
  onSetMusicVolume: (volume: number) => void;
  onSetShareWithLobby: (share: boolean) => void;
  onTrackStateChange: (trackName: string | null, isPlaying: boolean) => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function cleanFileName(fileName: string): string {
  return fileName.replace(/\.[^/.]+$/, '');
}

export const RideMusicPlayer: React.FC<RideMusicPlayerProps> = ({
  isDucked,
  onAttachMusicElement,
  onSetMusicVolume,
  onSetShareWithLobby,
  onTrackStateChange,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.65);
  const [shareWithLobby, setShareWithLobby] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tracksRef = useRef<MusicTrack[]>([]);
  tracksRef.current = tracks;

  const currentTrack = tracks[currentIndex] ?? null;

  useEffect(() => {
    onTrackStateChange(currentTrack ? currentTrack.name : null, isPlaying);
  }, [currentTrack, isPlaying, onTrackStateChange]);

  useEffect(() => {
    if (audioRef.current) {
      onAttachMusicElement(audioRef.current);
      onSetMusicVolume(volume);
    }
  }, [onAttachMusicElement, onSetMusicVolume, volume]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      tracksRef.current.forEach((t) => URL.revokeObjectURL(t.url));
    };
  }, []);

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const newTracks: MusicTrack[] = Array.from(fileList).map((file, idx) => ({
      id: `${Date.now()}-${idx}-${file.name}`,
      name: cleanFileName(file.name),
      url: URL.createObjectURL(file),
      duration: 0,
    }));

    setTracks((prev) => {
      const next = [...prev, ...newTracks];
      return next;
    });

    if (!currentTrack && audioRef.current) {
      setCurrentIndex(0);
      setExpanded(true);
    }

    // Reset input value so selecting the same file again still triggers onChange
    e.target.value = '';
  };

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !currentTrack) return;

    if (el.src !== currentTrack.url) {
      el.src = currentTrack.url;
      el.load();
      if (isPlaying) {
        onAttachMusicElement(el);
        el.play().catch(() => setIsPlaying(false));
      }
    }
  }, [currentTrack, isPlaying, onAttachMusicElement]);

  const handleTogglePlay = async () => {
    const el = audioRef.current;
    if (!el || !currentTrack) return;

    onAttachMusicElement(el);
    onSetMusicVolume(volume);

    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    }
  };

  const handlePrev = () => {
    if (tracks.length === 0) return;
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    setCurrentIndex((prev) => (prev - 1 + tracks.length) % tracks.length);
  };

  const handleNext = () => {
    if (tracks.length === 0) return;
    setCurrentIndex((prev) => (prev + 1) % tracks.length);
  };

  const handleSeek = (val: number) => {
    setCurrentTime(val);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
    }
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    onSetMusicVolume(val);
  };

  const handleToggleShare = () => {
    const next = !shareWithLobby;
    setShareWithLobby(next);
    onSetShareWithLobby(next);
  };

  return (
    <section
      aria-label="Ride Music Local MP3 Player"
      className="rounded-2xl bg-[#0B0D12] border border-white/10 overflow-hidden"
    >
      {/* Persistent audio element routed through Web Audio API AudioContext */}
      <audio
        ref={audioRef}
        playsInline
        preload="metadata"
        onTimeUpdate={() => {
          if (audioRef.current) {
            setCurrentTime(audioRef.current.currentTime);
          }
        }}
        onLoadedMetadata={() => {
          if (audioRef.current) {
            setDuration(audioRef.current.duration || 0);
          }
        }}
        onEnded={() => {
          if (tracks.length > 1) {
            setCurrentIndex((prev) => (prev + 1) % tracks.length);
          } else {
            setIsPlaying(false);
            setCurrentTime(0);
          }
        }}
        className="hidden"
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        multiple
        onChange={handleFilesSelected}
        className="hidden"
      />

      {/* Collapsible Header */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full min-h-[56px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Music
            className={`w-5 h-5 shrink-0 ${
              isPlaying ? 'text-amber-500' : 'text-zinc-400'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white truncate">
              Ride Music (Local MP3)
            </div>
            <div className="text-xs text-zinc-400 truncate">
              {currentTrack
                ? `${isPlaying ? 'Playing' : 'Paused'} · ${currentTrack.name}`
                : 'Select local MP3 / audio files'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isPlaying && isDucked && (
            <span className="text-[11px] font-mono text-amber-400 whitespace-nowrap">
              Ducked 25%
            </span>
          )}
          <span className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400">
            {expanded ? (
              <ChevronUp className="w-5 h-5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-5 h-5" aria-hidden="true" />
            )}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-white/8 space-y-4">
          {/* File Picker & Share with Lobby Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[48px] px-4 rounded-xl bg-[#151A22] hover:bg-[#1D2430] border border-white/15 text-xs font-semibold text-zinc-100 flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span>Add Audio Files</span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={shareWithLobby}
              onClick={handleToggleShare}
              className={`min-h-[48px] px-4 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                shareWithLobby
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                  : 'bg-[#151A22] border-white/15 text-zinc-300 hover:bg-[#1D2430]'
              }`}
            >
              <Radio className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {shareWithLobby ? 'Sharing with Lobby' : 'Share Music with Lobby'}
              </span>
            </button>
          </div>

          {/* Now Playing & Transport Controls */}
          <div className="rounded-xl bg-[#07090D] border border-white/8 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium text-white truncate">
                {currentTrack ? currentTrack.name : 'No audio track loaded'}
              </div>
              {isDucked && isPlaying && (
                <span className="text-[11px] font-mono text-amber-400 shrink-0">
                  Voice Ducking
                </span>
              )}
            </div>

            {/* Seek / Progress Slider */}
            <div className="space-y-1">
              <input
                type="range"
                aria-label="Track seek position"
                min={0}
                max={duration > 0 ? duration : 100}
                step={0.5}
                disabled={!currentTrack}
                value={currentTime}
                onChange={(e) => handleSeek(Number(e.target.value))}
                className="moto-slider w-full min-h-[36px] disabled:opacity-40"
              />
              <div className="flex items-center justify-between font-mono text-[11px] text-zinc-400 tabular-nums">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(duration)}</span>
              </div>
            </div>

            {/* Playback Buttons */}
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={handlePrev}
                disabled={tracks.length === 0}
                aria-label="Previous track"
                className="min-h-[48px] min-w-[52px] rounded-xl bg-[#151A22] hover:bg-[#1D2430] disabled:opacity-40 border border-white/10 text-zinc-200 flex items-center justify-center transition-colors cursor-pointer"
              >
                <SkipBack className="w-5 h-5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={!currentTrack}
                aria-label={isPlaying ? 'Pause music' : 'Play music'}
                className="min-h-[52px] flex-1 max-w-[160px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-5 h-5" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-5 h-5" aria-hidden="true" />
                    <span>Play</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleNext}
                disabled={tracks.length === 0}
                aria-label="Next track"
                className="min-h-[48px] min-w-[52px] rounded-xl bg-[#151A22] hover:bg-[#1D2430] disabled:opacity-40 border border-white/10 text-zinc-200 flex items-center justify-center transition-colors cursor-pointer"
              >
                <SkipForward className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Local Music Volume Slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="music-volume-slider"
                className="font-medium text-zinc-300 flex items-center gap-1.5"
              >
                <Volume2 className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                <span>Music Volume</span>
              </label>
              <span className="font-mono text-zinc-400 tabular-nums">
                {Math.round(volume * 100)}%
              </span>
            </div>
            <input
              id="music-volume-slider"
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              className="moto-slider w-full min-h-[40px]"
            />
          </div>

          {/* Loaded Track Queue */}
          {tracks.length > 0 && (
            <ul className="max-h-36 overflow-y-auto divide-y divide-white/8 rounded-xl border border-white/8 bg-[#07090D]">
              {tracks.map((track, idx) => {
                const active = idx === currentIndex;
                return (
                  <li key={track.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentIndex(idx);
                        setIsPlaying(true);
                      }}
                      className={`w-full min-h-[44px] px-3.5 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-500/10 text-amber-300 font-semibold'
                          : 'text-zinc-300 hover:bg-white/[0.03]'
                      }`}
                    >
                      <span className="truncate">
                        {idx + 1}. {track.name}
                      </span>
                      {active && (
                        <span className="font-mono text-[10px] shrink-0">
                          {isPlaying ? 'PLAYING' : 'SELECTED'}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};
