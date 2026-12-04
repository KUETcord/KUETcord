import { useCallback, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import * as Popover from '@radix-ui/react-popover';
import {
  AtSign,
  Bell,
  CalendarClock,
  CheckCheck,
  ClipboardCheck,
  Flag,
  GraduationCap,
  MessageSquare,
} from 'lucide-react';
import { useNotifications } from '../../hooks/useNotifications';
import { cn, formatSmartTimestamp } from '../../lib/format';
import { badgeLabel, notificationHref } from '../../lib/notifications/notificationStore';
import type { NotificationItem } from '../../types/notifications';

function iconFor(type: string) {
  if (type === 'MENTION') return AtSign;
  if (type === 'MESSAGE') return MessageSquare;
  if (type === 'TASK_ASSIGNED') return ClipboardCheck;
  if (type === 'MILESTONE_REACHED') return Flag;
  if (type === 'STUDY_SESSION_SCHEDULED') return GraduationCap;
  if (type.startsWith('CT_')) return CalendarClock;
  return Bell;
}

/**
 * Header bell: unread badge (99+ cap, tabular-nums) and a popover inbox with mark-one / mark-all read.
 * Clicking an entry marks it read and opens its target (conversation, playground, study circle, CT Hub).
 */
export function NotificationBell() {
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const isAlreadyVisible = useCallback(
    (item: NotificationItem) =>
      item.targetType === 'CONVERSATION' &&
      document.visibilityState === 'visible' &&
      window.location.pathname === '/messaging' &&
      new URLSearchParams(window.location.search).get('c') === String(item.targetId),
    [],
  );
  // Keyed on ?data= only, so navigating (which changes the rest of the URL) keeps demo read marks.
  const demoData = new URLSearchParams(location.search).get('data') ?? 'demo';
  const { state, loadMore, markRead, markAllRead } = useNotifications({
    demoData,
    isAlreadyVisible,
  });

  const openItem = (item: NotificationItem) => {
    if (!item.read) markRead(item.id);
    setOpen(false);
    navigate(notificationHref(item));
  };

  const unread = state.unreadCount;
  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          className="relative rounded-lg p-2 text-slate-300 transition-colors duration-150 ease-out hover:bg-slate-800 hover:text-white shrink-0"
        >
          <Bell className="h-5 w-5" aria-hidden="true" />
          {unread > 0 && (
            <span
              data-testid="notification-badge"
              className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold leading-none text-white tabular-nums ring-2 ring-slate-900"
            >
              {badgeLabel(unread)}
            </span>
          )}
        </button>
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={16}
          className="kuet-popover-content z-50 flex max-h-[min(32rem,calc(100vh-6rem))] w-[22rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-2xl focus:outline-none"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">Notifications</p>
              <p className="text-xs text-slate-400 tabular-nums">
                {unread > 0 ? `${unread.toLocaleString()} unread` : 'All caught up'}
              </p>
            </div>
            <button
              type="button"
              onClick={markAllRead}
              disabled={unread === 0}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-emerald-300 transition-colors duration-150 ease-out hover:bg-emerald-500/10 disabled:cursor-not-allowed disabled:text-slate-600 disabled:hover:bg-transparent shrink-0"
            >
              <CheckCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Mark all read
            </button>
          </div>

          {state.loaded && state.items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <Bell className="h-7 w-7 text-slate-600 shrink-0" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-300">No notifications yet</p>
              <p className="text-xs text-slate-500">Mentions, DMs, task assignments and CT updates show up here.</p>
            </div>
          ) : (
            <ul className="min-h-0 flex-1 overflow-y-auto py-1" aria-label="Notification list">
              {state.items.map((item) => {
                const Icon = iconFor(item.type);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => openItem(item)}
                      data-read={item.read}
                      className={cn(
                        'flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-slate-800/70',
                        !item.read && 'bg-emerald-500/[0.04]',
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-8 w-8 items-center justify-center rounded-full shrink-0',
                          item.read ? 'bg-slate-800 text-slate-400' : 'bg-emerald-500/15 text-emerald-300',
                        )}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'line-clamp-2 text-sm [overflow-wrap:anywhere]',
                            item.read ? 'text-slate-300' : 'font-medium text-white',
                          )}
                          title={item.title}
                        >
                          {item.title}
                        </span>
                        {item.preview && (
                          <span className="block truncate text-xs text-slate-400" title={item.preview}>
                            {item.preview}
                          </span>
                        )}
                        <time className="mt-0.5 block text-[11px] text-slate-500 tabular-nums" dateTime={item.createdAt}>
                          {formatSmartTimestamp(item.createdAt)}
                        </time>
                      </span>
                      {!item.read && (
                        <span className="mt-2 h-2 w-2 rounded-full bg-emerald-400 shrink-0" aria-label="Unread" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {state.hasMore && (
            <button
              type="button"
              onClick={loadMore}
              className="border-t border-slate-800 px-4 py-2 text-xs font-medium text-slate-300 transition-colors duration-150 ease-out hover:bg-slate-800 hover:text-white"
            >
              Load older notifications
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
