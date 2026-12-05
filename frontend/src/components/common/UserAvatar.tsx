import { useState } from 'react';
import { cn, getInitials } from '../../lib/format';

export interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  className?: string;
  ariaHidden?: boolean;
}

/**
 * Circular user profile avatar that renders the user's real profile picture when
 * `avatarUrl` is set, and falls back gracefully (including on image load error)
 * to crisp initials.
 */
export function UserAvatar({ name, avatarUrl, className, ariaHidden }: UserAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const src = avatarUrl?.trim() || null;
  const showImage = Boolean(src && failedUrl !== src);

  if (showImage && src) {
    return (
      <img
        src={src}
        alt={ariaHidden ? '' : name}
        aria-hidden={ariaHidden || undefined}
        loading="lazy"
        onError={() => setFailedUrl(src)}
        className={cn('rounded-full object-cover shrink-0', className)}
      />
    );
  }

  return (
    <span
      aria-hidden={ariaHidden || undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
        className,
      )}
    >
      {getInitials(name)}
    </span>
  );
}
