import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, MessageSquare } from 'lucide-react';
import { toast } from 'sonner';
import { errorMessage } from '../../hooks/useCollabSource';
import { TEAM_CHAT_PREVIEW_MESSAGE } from '../../lib/collab/demoCollabSource';
import type { TeamChat } from '../../types/collab';

interface Props {
  /** Opens (creating on first use) the team's conversation in Member B's engine. */
  open: () => Promise<TeamChat>;
  /** Preview mode has no message engine; the button explains that instead of failing. */
  demo: boolean;
}

/** "Team chat": opens the team's conversation in Core Messaging (`/messaging?c=`). */
export function TeamChatButton({ open, demo }: Props) {
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);

  const go = async () => {
    if (demo) {
      toast.info(TEAM_CHAT_PREVIEW_MESSAGE);
      return;
    }
    setOpening(true);
    try {
      const chat = await open();
      navigate(`/messaging?c=${chat.conversationId}`);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not open the team chat'));
      setOpening(false);
    }
  };

  return (
    <button
      type="button"
      onClick={go}
      disabled={opening}
      title={demo ? TEAM_CHAT_PREVIEW_MESSAGE : undefined}
      className="inline-flex min-w-[7.5rem] items-center justify-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-white disabled:opacity-50"
    >
      {opening
        ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        : <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />}
      Team chat
    </button>
  );
}
