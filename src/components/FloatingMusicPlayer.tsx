import {
  ChevronDown,
  ChevronUp,
  ListMusic,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatDuration, getAudioCoverUrl, type AudioTrack } from '../types/telecatan';
import { AudioArtwork, checkCoverAvailability } from './AudioArtwork';

interface FloatingMusicPlayerProps {
  track: AudioTrack | null;
  playlist: AudioTrack[];
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSelectTrack: (track: AudioTrack) => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
  onPlayStateChange: (playing: boolean) => void;
}

export function FloatingMusicPlayer({
  track,
  playlist,
  isPlaying,
  onTogglePlay,
  onSelectTrack,
  onNext,
  onPrev,
  onClose,
  onPlayStateChange,
}: FloatingMusicPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [showPlaylist, setShowPlaylist] = useState(false);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !track) return;

    const targetUrl = new URL(track.streamUrl, window.location.origin).href;
    if (el.src !== targetUrl) {
      setCurrentTime(0);
      setDuration(0);
      el.src = track.streamUrl;
      el.load();
    }

    if (isPlaying) {
      el.play().catch(() => {
        onPlayStateChange(false);
      });
    } else {
      el.pause();
    }
  }, [track, isPlaying, onPlayStateChange]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = muted ? 0 : volume;
  }, [volume, muted]);

  useEffect(() => {
    if (!track || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const coverUrl = getAudioCoverUrl(track.streamUrl);
    checkCoverAvailability(coverUrl).then((hasCover) => {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.senderName,
          album: 'Telecatan',
          artwork: hasCover
            ? [{ src: window.location.origin + coverUrl, sizes: '512x512', type: 'image/jpeg' }]
            : [],
        });
      } catch {
        // Ignore browsers without full MediaMetadata support
      }
    });
  }, [track]);

  if (!track) return null;

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const progressPct = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0;

  return (
    <div className="relative z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3 sm:px-4 py-2.5">
      <audio
        ref={audioRef}
        preload="metadata"
        onPlay={() => {
          if (!isPlaying) onPlayStateChange(true);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          setDuration(Number.isFinite(d) && d > 0 ? d : 0);
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onEnded={() => {
          if (playlist.length > 1) {
            onNext();
          } else {
            onPlayStateChange(false);
          }
        }}
      />

      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
        {/* Controls */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          <button
            type="button"
            onClick={onPrev}
            disabled={playlist.length <= 1}
            aria-label="Pista anterior"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30 transition-colors cursor-pointer"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pausar música' : 'Reproducir música'}
            className="w-8 h-8 rounded-full bg-sky-500 hover:bg-sky-400 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={playlist.length <= 1}
            aria-label="Siguiente pista"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30 transition-colors cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        {/* Album Artwork */}
        <div className="w-10 h-10 rounded-lg bg-sky-500/15 text-sky-500 overflow-hidden flex items-center justify-center shrink-0 border border-slate-200/70 dark:border-slate-700/80">
          <AudioArtwork streamUrl={track.streamUrl} title={track.title} iconClassName="w-4 h-4" />
        </div>

        {/* Track Info + Interactive Scrub Bar */}
        <div className="min-w-0 flex-1 space-y-1 overflow-hidden">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span
              title={track.senderName ? `${track.title} · ${track.senderName}` : track.title}
              className="flex-1 min-w-0 truncate text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-white"
            >
              {track.title}
            </span>
            <span className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
              {formatDuration(currentTime)} / {formatDuration(safeDuration)}
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={safeDuration || 100}
            step={0.1}
            value={safeDuration > 0 ? currentTime : 0}
            aria-label="Progreso de reproducción"
            onChange={(e) => {
              const nextTime = Number(e.target.value);
              setCurrentTime(nextTime);
              if (audioRef.current) {
                audioRef.current.currentTime = nextTime;
              }
            }}
            style={{
              background: `linear-gradient(to right, #0ea5e9 ${progressPct}%, rgba(148,163,184,0.28) ${progressPct}%)`,
            }}
            className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-sky-500"
          />
        </div>

        {/* Volume & Playlist */}
        <div className="hidden md:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Activar sonido' : 'Silenciar'}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            {muted || volume === 0 ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            aria-label="Volumen"
            onChange={(e) => {
              setMuted(false);
              setVolume(Number(e.target.value));
            }}
            className="w-20 h-1.5 rounded-full accent-sky-500 cursor-pointer"
          />
        </div>

        <button
          type="button"
          onClick={() => setShowPlaylist((s) => !s)}
          aria-label="Lista de reproducción"
          title="Lista de reproducción"
          className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
        >
          <ListMusic className="w-4 h-4" />
          <span className="font-mono-tabular">{playlist.length}</span>
          {showPlaylist ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar reproductor"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Expandable Playlist */}
      {showPlaylist && playlist.length > 0 && (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200 dark:border-slate-800 max-h-48 overflow-y-auto space-y-1">
          {playlist.map((item, idx) => {
            const active = item.fileId === track.fileId;
            return (
              <button
                key={`${item.fileId}-${idx}`}
                type="button"
                onClick={() => onSelectTrack(item)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="w-4 text-[11px] font-mono-tabular text-slate-400 shrink-0 text-right">
                    {idx + 1}.
                  </span>
                  <span className="w-6 h-6 rounded-md bg-sky-500/15 text-sky-500 overflow-hidden flex items-center justify-center shrink-0">
                    <AudioArtwork
                      streamUrl={item.streamUrl}
                      title={item.title}
                      iconClassName="w-3 h-3"
                    />
                  </span>
                  <span className="truncate">{item.title}</span>
                </span>
                <span className="text-[11px] text-slate-400 shrink-0 truncate max-w-[120px]">
                  {item.senderName}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
