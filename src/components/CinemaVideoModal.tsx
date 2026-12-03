import {
  AlertCircle,
  Download,
  Loader2,
  Maximize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatBytes, formatDuration, type VideoMediaItem } from '../types/telecatan';

interface CinemaVideoModalProps {
  video: VideoMediaItem | null;
  pauseSignal?: number;
  onVideoPlay?: () => void;
  onClose: () => void;
}

const SPEEDS = [0.5, 1, 1.25, 1.5, 2];

export function CinemaVideoModal({
  video,
  pauseSignal,
  onVideoPlay,
  onClose,
}: CinemaVideoModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [activeSrc, setActiveSrc] = useState('');
  const [compatMode, setCompatMode] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'missing' | 'codec' | null>(null);
  const [autoplayMutedNotice, setAutoplayMutedNotice] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const prevPauseSignalRef = useRef(pauseSignal);

  useEffect(() => {
    if (pauseSignal !== undefined && pauseSignal !== prevPauseSignalRef.current) {
      prevPauseSignalRef.current = pauseSignal;
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
    }
  }, [pauseSignal]);

  useEffect(() => {
    if (!video) {
      setActiveSrc('');
      setCompatMode(false);
      return;
    }
    setActiveSrc(video.streamUrl);
    setCompatMode(false);
    setCurrentTime(0);
    setDuration(0);
    setIsBuffering(true);
    setMediaError(null);
    setErrorKind(null);
    setAutoplayMutedNotice(false);
  }, [video?.streamUrl]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !video || !activeSrc) return;

    let cancelled = false;
    setIsBuffering(true);
    setMediaError(null);
    setErrorKind(null);

    el.src = activeSrc;
    el.muted = false;
    setMuted(false);
    el.load();

    el.play()
      .then(() => {
        if (!cancelled) setIsPlaying(true);
      })
      .catch(async (err) => {
        if (cancelled) return;
        if (err && (err as { name?: string }).name === 'NotAllowedError') {
          el.muted = true;
          setMuted(true);
          setAutoplayMutedNotice(true);
          try {
            await el.play();
            if (!cancelled) setIsPlaying(true);
          } catch {
            if (!cancelled) setIsPlaying(false);
          }
        } else {
          setIsPlaying(false);
        }
      });

    return () => {
      cancelled = true;
      el.pause();
    };
  }, [activeSrc, video]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !video) return;
    el.playbackRate = playbackRate;
    el.volume = muted ? 0 : volume;
    el.muted = muted;
  }, [playbackRate, volume, muted, video]);

  useEffect(() => {
    if (!video) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      const el = videoRef.current;
      if (!el) return;
      if (e.key === ' ') {
        e.preventDefault();
        if (el.paused) el.play().catch(() => {});
        else el.pause();
      } else if (e.key === 'ArrowRight') {
        const maxDur = Number.isFinite(el.duration) ? el.duration : el.currentTime + 10;
        el.currentTime = Math.min(maxDur, el.currentTime + 10);
      } else if (e.key === 'ArrowLeft') {
        el.currentTime = Math.max(0, el.currentTime - 10);
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'f') {
        containerRef.current?.requestFullscreen?.().catch(() => {});
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [video, onClose]);

  if (!video) return null;

  const handleVideoError = async () => {
    const el = videoRef.current;
    if (!el || !el.getAttribute('src')) return;

    try {
      const probeResp = await fetch(video.streamUrl, { method: 'HEAD' });
      if (!probeResp.ok) {
        setIsBuffering(false);
        setIsPlaying(false);
        setErrorKind('missing');
        setMediaError(
          'Este archivo ya no está disponible en el almacenamiento del servidor. Súbelo de nuevo para reproducirlo.'
        );
        return;
      }
    } catch {
      // Network error checking file; still attempt compat fallback below if not tried
    }

    if (!compatMode) {
      const separator = video.streamUrl.includes('?') ? '&' : '?';
      setCompatMode(true);
      setIsBuffering(true);
      setMediaError(null);
      setErrorKind(null);
      setActiveSrc(`${video.streamUrl}${separator}compat=1`);
      return;
    }

    setIsBuffering(false);
    setIsPlaying(false);
    setErrorKind('codec');
    setMediaError(
      'No se pudo reproducir este archivo en el navegador. Puedes descargarlo directamente.'
    );
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const skipBy = (delta: number) => {
    const el = videoRef.current;
    if (!el) return;
    const maxDur = Number.isFinite(el.duration) ? el.duration : el.currentTime + 30;
    el.currentTime = Math.max(0, Math.min(maxDur, el.currentTime + delta));
  };

  const handlePiP = async () => {
    const el = videoRef.current;
    if (!el) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (el.requestPictureInPicture) {
        await el.requestPictureInPicture();
      }
    } catch {
      // Browser does not support PiP for current state
    }
  };

  const handleFullscreen = () => {
    const target = containerRef.current;
    if (!target) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      target.requestFullscreen?.().catch(() => {});
    }
  };

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const progressPct = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/92 backdrop-blur-sm p-3 sm:p-6">
      <div
        ref={containerRef}
        className="w-full max-w-5xl rounded-2xl bg-slate-950 border border-slate-800 overflow-hidden shadow-2xl flex flex-col"
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-800 bg-slate-900/90">
          <div className="min-w-0">
            <h3 className="font-display text-sm sm:text-base font-semibold text-white truncate">
              {video.title}
            </h3>
            <p className="text-xs text-slate-400 font-mono-tabular">
              {formatBytes(video.sizeBytes)} · {compatMode ? 'Modo compatible universal' : 'Reproducción instantánea'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={`${video.streamUrl}&download=1`}
              download={video.title}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Descargar</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar reproductor de video"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Video Viewport */}
        <div className="relative bg-black flex items-center justify-center aspect-video max-h-[70vh]">
          <video
            ref={videoRef}
            preload="auto"
            playsInline
            onClick={togglePlay}
            onLoadStart={() => setIsBuffering(true)}
            onWaiting={() => setIsBuffering(true)}
            onLoadedData={() => setIsBuffering(false)}
            onCanPlay={() => setIsBuffering(false)}
            onSeeked={() => setIsBuffering(false)}
            onPlaying={() => {
              setIsBuffering(false);
              setIsPlaying(true);
              onVideoPlay?.();
            }}
            onPlay={() => onVideoPlay?.()}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              const dur = e.currentTarget.duration;
              setDuration(Number.isFinite(dur) ? dur : 0);
              setIsBuffering(false);
            }}
            onDurationChange={(e) => {
              const dur = e.currentTarget.duration;
              if (Number.isFinite(dur) && dur > 0) setDuration(dur);
            }}
            onError={() => {
              void handleVideoError();
            }}
            className="w-full h-full object-contain cursor-pointer"
          />

          {isBuffering && !mediaError && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/45">
              <Loader2 className="w-9 h-9 text-sky-400 animate-spin" />
              <span className="text-xs font-medium text-slate-200">
                {compatMode
                  ? 'Adaptando video para reproducción universal...'
                  : 'Cargando stream instantáneo...'}
              </span>
            </div>
          )}

          {autoplayMutedNotice && !mediaError && (
            <button
              type="button"
              onClick={() => {
                setMuted(false);
                setAutoplayMutedNotice(false);
              }}
              className="absolute top-4 left-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900/85 border border-slate-700 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Volume2 className="w-4 h-4 text-sky-400" />
              <span>Activar sonido</span>
            </button>
          )}

          {mediaError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-950/90 space-y-4">
              <AlertCircle className="w-10 h-10 text-amber-400" />
              <p className="text-sm text-slate-200 max-w-md leading-relaxed">{mediaError}</p>
              {errorKind !== 'missing' && (
                <a
                  href={`${video.streamUrl}&download=1`}
                  download={video.title}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-semibold"
                >
                  <Download className="w-4 h-4" />
                  <span>Descargar archivo completo</span>
                </a>
              )}
            </div>
          )}
        </div>

        {/* Custom Advanced Controls */}
        <div className="px-5 py-3.5 bg-slate-900 border-t border-slate-800 space-y-2.5">
          <input
            type="range"
            min={0}
            max={safeDuration || 100}
            step={0.1}
            value={safeDuration > 0 ? currentTime : 0}
            disabled={safeDuration === 0}
            aria-label="Barra de progreso de video"
            onChange={(e) => {
              const next = Number(e.target.value);
              setCurrentTime(next);
              if (videoRef.current) videoRef.current.currentTime = next;
            }}
            style={{
              background: `linear-gradient(to right, #0ea5e9 ${progressPct}%, rgba(148,163,184,0.28) ${progressPct}%)`,
            }}
            className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-sky-500 disabled:opacity-50"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => skipBy(-10)}
                aria-label="Retroceder 10 segundos"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                className="w-9 h-9 rounded-full bg-sky-500 hover:bg-sky-400 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>

              <button
                type="button"
                onClick={() => skipBy(10)}
                aria-label="Adelantar 10 segundos"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
              </button>

              <span className="text-xs font-mono-tabular text-slate-300">
                {formatDuration(currentTime)}
                {safeDuration > 0 ? ` / ${formatDuration(safeDuration)}` : ''}
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setMuted((m) => !m);
                    setAutoplayMutedNotice(false);
                  }}
                  aria-label="Silenciar video"
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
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
                  aria-label="Volumen de video"
                  onChange={(e) => {
                    setMuted(false);
                    setAutoplayMutedNotice(false);
                    setVolume(Number(e.target.value));
                  }}
                  className="w-20 h-1.5 accent-sky-500 cursor-pointer"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-800">
                {SPEEDS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaybackRate(spd)}
                    className={`px-2 py-1 rounded text-[11px] font-mono-tabular transition-colors cursor-pointer ${
                      playbackRate === spd
                        ? 'bg-sky-500 text-white font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handlePiP}
                title="Picture-in-Picture"
                aria-label="Picture-in-Picture"
                className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleFullscreen}
                title="Pantalla completa"
                aria-label="Pantalla completa"
                className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
