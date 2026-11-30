import { useEffect, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, X } from 'lucide-react';
import { cn } from '../../lib/format';
import { isSafeHttpUrl } from '../../lib/coursework/courseworkRules';
import type { CourseworkItem } from '../../types/coursework';

interface Props {
  item: CourseworkItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Only changed fields are sent; '' clears a link. Resolves true on success. */
  onSave: (values: { submissionLink?: string; submittedListLink?: string }) => Promise<boolean>;
}

const inputClass =
  'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none';

/**
 * "Edit Links" modal for CRs and the course teacher: the submission form and the submitted list can be
 * posted, changed or removed at any time. Only http(s) links are accepted, checked before the round trip.
 */
export function EditLinksDialog({ item, open, onOpenChange, onSave }: Props) {
  const [submission, setSubmission] = useState(item.submissionLink ?? '');
  const [submittedList, setSubmittedList] = useState(item.submittedListLink ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setSubmission(item.submissionLink ?? '');
      setSubmittedList(item.submittedListLink ?? '');
    }
  }, [open, item.submissionLink, item.submittedListLink]);

  const invalid = (value: string) => value.trim() !== '' && !isSafeHttpUrl(value.trim());
  const changes: { submissionLink?: string; submittedListLink?: string } = {};
  if (submission.trim() !== (item.submissionLink ?? '')) changes.submissionLink = submission.trim();
  if (submittedList.trim() !== (item.submittedListLink ?? '')) changes.submittedListLink = submittedList.trim();
  const nothingChanged = Object.keys(changes).length === 0;
  const blocked = invalid(submission) || invalid(submittedList) || nothingChanged;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (blocked || saving) return;
    setSaving(true);
    const ok = await onSave(changes);
    setSaving(false);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="kuet-dialog-overlay fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm" />
        <Dialog.Content className="kuet-dialog-content fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-semibold tracking-tight text-white">Edit links</Dialog.Title>
              <Dialog.Description className="truncate text-sm text-slate-400" title={item.title}>
                {item.courseCode} · {item.title}
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white shrink-0">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <form onSubmit={submit} className="mt-4 space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Submission link</span>
              <input type="url" value={submission} maxLength={500} onChange={(e) => setSubmission(e.target.value)}
                placeholder="https://classroom.google.com/… (empty to remove)" className={cn(inputClass, invalid(submission) && 'border-rose-500')}
                aria-invalid={invalid(submission)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Submitted list link</span>
              <input type="url" value={submittedList} maxLength={500} onChange={(e) => setSubmittedList(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/… (empty to remove)" className={cn(inputClass, invalid(submittedList) && 'border-rose-500')}
                aria-invalid={invalid(submittedList)} />
            </label>
            {(invalid(submission) || invalid(submittedList)) && (
              <p role="alert" className="text-xs text-rose-300">Links must start with http:// or https://</p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Dialog.Close className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">Cancel</Dialog.Close>
              <button type="submit" disabled={blocked || saving}
                className="inline-flex min-w-[7rem] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500">
                {saving && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />}
                Save links
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
