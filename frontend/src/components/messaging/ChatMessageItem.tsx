import { memo, type ReactNode } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { AlertCircle, Check, Loader2, RotateCw } from 'lucide-react';
import { cn, formatExactDateTime } from '../../lib/format';
import { UserAvatar } from '../common/UserAvatar';
import type { ChatMessage } from '../../lib/chat/messageStore';

const timeFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const MENTION_TOKEN_RE = /(?<![\w@.])@([A-Za-z0-9._-]{1,50})/g;

interface ProfileLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
}

function ProfileLink({ to, children, ...rest }: ProfileLinkProps) {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link to={to} {...rest}>
        {children}
      </Link>
    );
  }
  return (
    <a href={to} {...rest}>
      {children}
    </a>
  );
}

interface Props {
  message: ChatMessage;
  isOwn: boolean;
  /** Collapse avatar/name when the previous message is from the same sender. */
  grouped: boolean;
  onRetry: (clientKey: string) => void;
  currentUsername?: string | null;
  currentUserAvatarUrl?: string | null;
  /**
   * When provided (DIRECT and GROUP_DM conversations), only usernames in this set render
   * as clickable mention pills; any other `@token` renders as plain text.
   */
  allowedMentionUsernames?: ReadonlySet<string>;
}

function renderMessageContent(
  content: string | null,
  isOwn: boolean,
  currentUsername?: string | null,
  allowedMentionUsernames?: ReadonlySet<string>,
): ReactNode {
  if (!content) return null;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  const selfLower = currentUsername?.toLowerCase() ?? null;
  const allowedLower = allowedMentionUsernames
    ? new Set(Array.from(allowedMentionUsernames, (u) => u.toLowerCase()))
    : null;

  for (const match of content.matchAll(MENTION_TOKEN_RE)) {
    const matchIndex = match.index ?? 0;
    const rawToken = match[1] ?? '';
    const cleanedUsername = rawToken.replace(/[.-]+$/, '');
    if (!cleanedUsername) continue;

    if (allowedLower && !allowedLower.has(cleanedUsername.toLowerCase())) {
      continue;
    }

    if (matchIndex > lastIndex) {
      parts.push(content.slice(lastIndex, matchIndex));
    }

    const trailingPunctuation = rawToken.slice(cleanedUsername.length);
    const isSelfMention = selfLower != null && cleanedUsername.toLowerCase() === selfLower;

    parts.push(
      <ProfileLink
        key={`${matchIndex}-${cleanedUsername}`}
        to={`/users/u/${encodeURIComponent(cleanedUsername)}`}
        data-mention={cleanedUsername}
        data-mention-self={isSelfMention ? 'true' : 'false'}
        className={cn(
          'inline rounded px-1 py-0.5 font-semibold transition-colors duration-100',
          isSelfMention
            ? isOwn
              ? 'bg-emerald-950/40 text-emerald-100 ring-1 ring-emerald-200/50 hover:bg-emerald-950/60'
              : 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40 hover:bg-emerald-500/35'
            : isOwn
              ? 'bg-slate-950/25 text-sky-100 hover:bg-slate-950/40'
              : 'bg-sky-500/20 text-sky-200 hover:bg-sky-500/30',
        )}
      >
        @{cleanedUsername}
      </ProfileLink>,
    );

    if (trailingPunctuation) {
      parts.push(trailingPunctuation);
    }

    lastIndex = matchIndex + match[0].length;
  }

  if (lastIndex === 0) return content;
  if (lastIndex < content.length) {
    parts.push(content.slice(lastIndex));
  }
  return parts;
}

export const ChatMessageItem = memo(function ChatMessageItem({
  message,
  isOwn,
  grouped,
  onRetry,
  currentUsername,
  currentUserAvatarUrl,
  allowedMentionUsernames,
}: Props) {
  const name = message.senderName ?? 'Unknown student';
  const avatarUrl = message.senderAvatarUrl ?? (isOwn ? currentUserAvatarUrl : null) ?? null;
  const time = timeFormat.format(new Date(message.createdAt));
  const profilePath = `/users/${message.senderId}`;

  return (
    <div
      className={cn('flex gap-3 px-4', grouped ? 'pt-0.5' : 'pt-3', isOwn && 'flex-row-reverse')}
      data-testid="chat-message"
      data-delivery={message.delivery}
    >
      {grouped ? (
        <div className="w-8 shrink-0" aria-hidden="true" />
      ) : (
        <ProfileLink
          to={profilePath}
          aria-label={`View ${name}'s profile`}
          className={cn(
            'inline-flex h-8 w-8 shrink-0 overflow-hidden rounded-full transition-opacity duration-100 hover:opacity-90',
            isOwn ? 'ring-1 ring-emerald-500/30' : 'ring-1 ring-slate-700 hover:ring-slate-500',
          )}
        >
          <UserAvatar
            name={name}
            avatarUrl={avatarUrl}
            className={cn(
              'h-8 w-8 border text-[11px] transition-colors duration-100',
              isOwn
                ? 'border-emerald-500/30 bg-emerald-600/25 text-emerald-300'
                : 'border-slate-700 bg-slate-800 text-slate-300',
            )}
          />
        </ProfileLink>
      )}

      <div className={cn('flex min-w-0 max-w-[75%] flex-col', isOwn ? 'items-end' : 'items-start')}>
        {!grouped && (
          <div className={cn('mb-1 flex min-w-0 max-w-full items-baseline gap-2', isOwn && 'flex-row-reverse')}>
            <ProfileLink
              to={profilePath}
              aria-label={`View ${name}'s profile`}
              className="truncate text-xs font-semibold text-slate-200 hover:text-emerald-300 hover:underline"
              title={name}
            >
              {isOwn ? 'You' : name}
            </ProfileLink>
            <time
              className="shrink-0 text-[11px] text-slate-500 tabular-nums"
              dateTime={message.createdAt}
              title={formatExactDateTime(message.createdAt)}
            >
              {time}
            </time>
          </div>
        )}

        <div
          className={cn(
            'max-w-full whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm leading-relaxed [overflow-wrap:anywhere]',
            'transition-opacity duration-150 ease-out',
            isOwn ? 'rounded-tr-md bg-emerald-600/90 text-white' : 'rounded-tl-md bg-slate-800 text-slate-100',
            message.delivery === 'SENDING' && 'opacity-70 motion-safe:animate-pulse',
            message.delivery === 'FAILED' && 'bg-rose-950/60 text-rose-100 ring-1 ring-rose-500/40',
            message.deleted && 'italic text-slate-400',
          )}
        >
          {message.deleted
            ? 'This message was deleted'
            : renderMessageContent(message.content, isOwn, currentUsername, allowedMentionUsernames)}
        </div>

        {isOwn && <DeliveryStatus message={message} onRetry={onRetry} />}
      </div>
    </div>
  );
});

function DeliveryStatus({ message, onRetry }: { message: ChatMessage; onRetry: (key: string) => void }) {
  if (message.delivery === 'SENDING') {
    return (
      <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500">
        <Loader2 className="h-3 w-3 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
        Sending…
      </span>
    );
  }
  if (message.delivery === 'FAILED') {
    return (
      <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-rose-300" role="alert">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Not delivered
        <button
          type="button"
          onClick={() => onRetry(message.clientKey)}
          className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-1.5 py-0.5 font-medium text-rose-200 hover:bg-rose-500/25"
        >
          <RotateCw className="h-3 w-3 shrink-0" aria-hidden="true" />
          Retry
        </button>
      </span>
    );
  }
  return (
    <span className="mt-1 inline-flex items-center text-emerald-400" aria-label="Sent">
      <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
    </span>
  );
}
