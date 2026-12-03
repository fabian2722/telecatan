import { Music } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getAudioCoverUrl } from '../types/telecatan';

const coverAvailabilityCache = new Map<string, boolean>();
const pendingCoverChecks = new Map<string, Promise<boolean>>();

export function checkCoverAvailability(coverUrl: string): Promise<boolean> {
  if (!coverUrl) return Promise.resolve(false);
  if (coverAvailabilityCache.has(coverUrl)) {
    return Promise.resolve(Boolean(coverAvailabilityCache.get(coverUrl)));
  }
  const existing = pendingCoverChecks.get(coverUrl);
  if (existing) return existing;

  const task = fetch(coverUrl, { method: 'HEAD' })
    .then((res) => {
      const ok = res.status === 200;
      coverAvailabilityCache.set(coverUrl, ok);
      return ok;
    })
    .catch(() => {
      coverAvailabilityCache.set(coverUrl, false);
      return false;
    })
    .finally(() => {
      pendingCoverChecks.delete(coverUrl);
    });

  pendingCoverChecks.set(coverUrl, task);
  return task;
}

interface AudioArtworkProps {
  streamUrl: string;
  title: string;
  className?: string;
  iconClassName?: string;
}

export function AudioArtwork({
  streamUrl,
  title,
  className = '',
  iconClassName = 'w-4 h-4',
}: AudioArtworkProps) {
  const coverUrl = getAudioCoverUrl(streamUrl);
  const [hasCover, setHasCover] = useState<boolean>(() =>
    coverUrl ? Boolean(coverAvailabilityCache.get(coverUrl)) : false
  );

  useEffect(() => {
    let active = true;
    if (!coverUrl) {
      setHasCover(false);
      return;
    }
    if (coverAvailabilityCache.has(coverUrl)) {
      setHasCover(Boolean(coverAvailabilityCache.get(coverUrl)));
      return;
    }
    checkCoverAvailability(coverUrl).then((available) => {
      if (active) setHasCover(available);
    });
    return () => {
      active = false;
    };
  }, [coverUrl]);

  if (hasCover && coverUrl) {
    return (
      <img
        src={coverUrl}
        alt={`Portada de ${title}`}
        onError={() => {
          coverAvailabilityCache.set(coverUrl, false);
          setHasCover(false);
        }}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  return <Music className={iconClassName} />;
}
