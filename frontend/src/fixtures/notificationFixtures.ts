import type { NotificationItem, NotificationPage } from '../types/notifications';

/**
 * Demo inbox for the bell when there is no backend session (`data` is the `?data=` value). `worst` stresses the UI:
 * 1,284 unread (badge shows 99+), an 80-char emoji title and a 300-char unbroken preview.
 */
export function buildNotificationFixture(data: string, now: Date = new Date()): NotificationPage {
  const worst = data === 'worst';
  const empty = data === 'empty';
  if (empty) return { notifications: [], nextCursor: null, hasMore: false, unreadCount: 0 };

  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
  const items: NotificationItem[] = [
    {
      id: 106, type: 'MENTION', title: 'Sadia Islam mentioned you in CSE 3220 Software Engineering Lab Team',
      preview: '@you can you push the STOMP PR before the viva?', targetType: 'CONVERSATION', targetId: 1,
      createdAt: at(2), readAt: null, read: false,
    },
    {
      id: 105, type: 'CT_RESCHEDULED', title: 'CT rescheduled: CSE 3201 CT-2 (Operating Systems)',
      preview: 'Moved to Thursday 10:00 · Room 304', targetType: 'CT_EVENT', targetId: 42,
      createdAt: at(25), readAt: null, read: false,
    },
    {
      id: 104, type: 'TASK_ASSIGNED', title: 'You were assigned “Write the k6 chat pagination script”',
      preview: 'KUETcord · due 2026-12-12', targetType: 'PLAYGROUND', targetId: 3,
      createdAt: at(90), readAt: null, read: false,
    },
    {
      id: 103, type: 'MESSAGE', title: 'New message from Rahim Ahmed',
      preview: 'Posted the revision notes in the study circle', targetType: 'CONVERSATION', targetId: 2,
      createdAt: at(60 * 5), readAt: at(60 * 4), read: true,
    },
    {
      id: 102, type: 'STUDY_SESSION_SCHEDULED', title: 'New study session: Automata revision marathon',
      preview: 'Theory of Computation Circle · CSE 3101', targetType: 'STUDY_CIRCLE', targetId: 4,
      createdAt: at(60 * 26), readAt: at(60 * 20), read: true,
    },
  ];

  if (worst) {
    items.unshift({
      id: 107, type: 'MESSAGE',
      title: '🎓📚 CSE 3220 Software Engineering Lab — Final Viva Prep, Demo Rehearsal & Docs 🚀🔥',
      preview: 'x'.repeat(300), targetType: 'CONVERSATION', targetId: 1,
      createdAt: at(0), readAt: null, read: false,
    });
  }
  return { notifications: items, nextCursor: null, hasMore: false, unreadCount: worst ? 1_284 : 3 };
}
