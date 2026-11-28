import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { AtSign, Bell, BellOff, Check } from 'lucide-react';
import { cn } from '../../lib/format';
import { describePreference, effectiveMode, MODE_CHOICES, type ModeChoice } from '../../lib/notifications/preferences';
import type { ConversationType } from '../../types/messaging';
import type { NotificationPreference } from '../../types/notifications';

interface Props {
  conversationType: ConversationType;
  preference: NotificationPreference | undefined;
  onChoose: (choice: ModeChoice) => void;
  disabled?: boolean;
}

/** Conversation header Notify/Mute control: All messages, Mentions only, Mute 1 h / 8 h / until changed. */
export function NotificationModeMenu({ conversationType, preference, onChoose, disabled }: Props) {
  const mode = effectiveMode(preference, conversationType);
  const status = describePreference(preference, conversationType);
  const Icon = mode === 'MUTED' ? BellOff : mode === 'MENTIONS_ONLY' ? AtSign : Bell;
  const timedMute = mode === 'MUTED' && preference?.muteUntil != null;

  const isCurrent = (choice: ModeChoice) => {
    if (choice.mode !== mode) return false;
    if (choice.mode !== 'MUTED') return true;
    // Highlight "until I turn it back on" only for an open-ended mute.
    return choice.muteForMs == null ? !timedMute : false;
  };

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={`Notification settings: ${status}`}
          title={status}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors duration-150 ease-out hover:bg-slate-800 disabled:opacity-50 shrink-0',
            mode === 'MUTED' ? 'text-amber-300' : 'text-slate-300 hover:text-white',
          )}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden max-w-[11rem] truncate tabular-nums sm:inline">{status}</span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          collisionPadding={16}
          className="kuet-popover-content z-50 min-w-[14rem] rounded-xl border border-slate-800 bg-slate-900 p-1 shadow-2xl focus:outline-none"
        >
          <DropdownMenu.Label className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Notify me about
          </DropdownMenu.Label>
          {MODE_CHOICES.map((choice, index) => (
            <div key={choice.key}>
              {index === 2 && <DropdownMenu.Separator className="my-1 h-px bg-slate-800" />}
              <DropdownMenu.Item
                onSelect={() => onChoose(choice)}
                className="flex cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-sm text-slate-200 outline-none data-[highlighted]:bg-slate-800 data-[highlighted]:text-white"
              >
                <span>{choice.label}</span>
                {isCurrent(choice) && <Check className="h-4 w-4 text-emerald-400 shrink-0" aria-label="Current setting" />}
              </DropdownMenu.Item>
            </div>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
