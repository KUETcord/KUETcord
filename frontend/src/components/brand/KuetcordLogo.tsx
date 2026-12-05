import { useId } from 'react';
import { cn } from '../../lib/format';

interface KuetcordLogoProps {
  className?: string;
  title?: string;
}

/**
 * Official KUETcord mark: a campus chat bubble carrying the "K" monogram,
 * with an amber presence dot. Mirrors `public/favicon.svg` so the tab icon
 * and in-app logo stay identical.
 */
export function KuetcordLogo({ className, title = 'KUETcord logo' }: KuetcordLogoProps) {
  const gradientId = `kc-bg-${useId().replace(/:/g, '')}`;
  return (
    <svg
      viewBox="0 0 64 64"
      role="img"
      aria-label={title}
      className={cn('shrink-0', className)}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#34d399" />
          <stop offset="0.55" stopColor="#059669" />
          <stop offset="1" stopColor="#065f46" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${gradientId})`} />
      <path
        d="M21 13h22a10 10 0 0 1 10 10v12a10 10 0 0 1-10 10H28l-9.2 7.4c-.9.7-2.2.1-2.2-1.1V44.2A10 10 0 0 1 11 35V23a10 10 0 0 1 10-10z"
        fill="#fff"
      />
      <path
        d="M25.5 20.5v17M38.5 20.5 27 29l11.5 8.5"
        fill="none"
        stroke="#047857"
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="50.5" cy="13.5" r="5.5" fill="#fbbf24" stroke="#065f46" strokeWidth="2.5" />
    </svg>
  );
}
