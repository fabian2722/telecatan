import { Bookmark } from 'lucide-react';
import { useState } from 'react';

interface AvatarProps {
  name: string;
  photoURL?: string;
  isOnline?: boolean;
  isSaved?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-lg',
};

const PALETTE = [
  'bg-sky-600 text-white',
  'bg-indigo-600 text-white',
  'bg-teal-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
  'bg-cyan-700 text-white',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return (name.slice(0, 2) || 'TC').toUpperCase();
}

function getTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

export function Avatar({ name, photoURL, isOnline, isSaved, size = 'md' }: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (isSaved) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} relative shrink-0 rounded-full bg-sky-500 text-white flex items-center justify-center font-semibold`}
      >
        <Bookmark className={size === 'lg' ? 'w-7 h-7' : 'w-5 h-5'} />
      </div>
    );
  }

  return (
    <div className={`${SIZE_CLASSES[size]} relative shrink-0`}>
      {photoURL && !imgFailed ? (
        <img
          src={photoURL}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full rounded-full object-cover bg-slate-200 dark:bg-slate-800"
        />
      ) : (
        <div
          className={`w-full h-full rounded-full flex items-center justify-center font-display font-semibold ${getTone(
            name
          )}`}
        >
          {getInitials(name)}
        </div>
      )}
      {isOnline && (
        <span
          aria-label="En línea"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
        />
      )}
    </div>
  );
}
