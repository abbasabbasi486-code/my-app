import { useState } from 'react';
import { toPersianDigits } from '../lib/jalali';

interface AvatarProps {
  name: string;
  src?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  dimmed?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-20 w-20 text-2xl',
};

const PALETTES = [
  'bg-blue-100 text-blue-800',
  'bg-teal-100 text-teal-800',
  'bg-amber-100 text-amber-800',
  'bg-slate-200 text-slate-800',
  'bg-indigo-100 text-indigo-800',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '؟';
  if (parts.length === 1) return toPersianDigits(parts[0].slice(0, 1));
  return toPersianDigits(`${parts[0][0]}${parts[parts.length - 1][0]}`);
}

function getColorClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length];
}

export function Avatar({ name, src, size = 'md', className = '', dimmed = false }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;
  const base = `${SIZE_CLASSES[size]} rounded-full shrink-0 overflow-hidden flex items-center justify-center font-semibold select-none ${dimmed ? 'opacity-55 grayscale' : ''} ${className}`;

  if (showImage) {
    return (
      <div className={`${base} bg-slate-100 ring-1 ring-slate-200/80`}>
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src || null)}
          className="h-full w-full object-cover object-top"
        />
      </div>
    );
  }

  return (
    <div
      className={`${base} ${getColorClass(name)} ring-1 ring-slate-200/70`}
      aria-label={name}
    >
      {getInitials(name)}
    </div>
  );
}
