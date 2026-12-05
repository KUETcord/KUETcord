import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Loader2, X } from 'lucide-react';
import { cn } from '../../lib/format';
import { CATEGORY_LABELS, MODE_LABELS } from '../../lib/collab/kanban';
import {
  EMPTY_OPPORTUNITY_FORM,
  toOpportunityPayload,
  validateOpportunity,
  type OpportunityFormValues,
} from '../../lib/collab/opportunityForm';
import {
  OPPORTUNITY_CATEGORIES,
  type CreateOpportunityPayload,
  type OpportunityCategory,
  type OpportunityMode,
} from '../../types/collab';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Sends the listing; resolves true when the server accepted it (the dialog then closes and resets). */
  onSubmit: (payload: CreateOpportunityPayload) => Promise<boolean>;
}

const MODES: OpportunityMode[] = ['ONLINE', 'ON_SITE', 'HYBRID'];

const inputClass =
  'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none';

function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-slate-300">
        {label}
        {required && <span className="text-rose-300" aria-hidden="true"> *</span>}
      </span>
      {children}
    </label>
  );
}

/**
 * "Submit opportunity" form for the Contest & Challenge Board (POST /api/v1/opportunities). Any signed-in
 * student can list a contest; it appears with an "Unverified" badge until a moderator verifies it.
 * Validation mirrors CreateOpportunityRequest so most mistakes are caught before the round trip.
 */
export function SubmitOpportunityDialog({ open, onOpenChange, onSubmit }: Props) {
  const [values, setValues] = useState<OpportunityFormValues>(EMPTY_OPPORTUNITY_FORM);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setValues(EMPTY_OPPORTUNITY_FORM);
      setTouched(false);
    }
  }, [open]);

  const set = <K extends keyof OpportunityFormValues>(key: K, value: OpportunityFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const payload = toOpportunityPayload(values);
  const problem = validateOpportunity(payload, Date.now());

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (problem || !payload || saving) return;
    setSaving(true);
    const ok = await onSubmit(payload);
    setSaving(false);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="kuet-dialog-overlay fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm" />
        <Dialog.Content className="kuet-dialog-content fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-4 border-b border-slate-800 p-5">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-semibold tracking-tight text-white">Submit an opportunity</Dialog.Title>
              <Dialog.Description className="text-sm text-slate-400">
                Share a contest, hackathon or call. It is listed as Unverified until a moderator checks the source.
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label="Close" className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
              <Field label="Title" required>
                <input value={values.title} maxLength={150} onChange={(e) => set('title', e.target.value)}
                  placeholder="e.g. ICPC Asia Dhaka Regional 2026" className={inputClass} />
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Category" required>
                  <select value={values.category} onChange={(e) => set('category', e.target.value as OpportunityCategory | '')}
                    className={inputClass}>
                    <option value="">Choose a category</option>
                    {OPPORTUNITY_CATEGORIES.map((key) => (
                      <option key={key} value={key}>{CATEGORY_LABELS[key]}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Mode">
                  <select value={values.mode} onChange={(e) => set('mode', e.target.value as OpportunityMode)} className={inputClass}>
                    {MODES.map((mode) => (
                      <option key={mode} value={mode}>{MODE_LABELS[mode]}</option>
                    ))}
                  </select>
                </Field>
              </div>

              <Field label="Organizer" required>
                <input value={values.organizer} maxLength={100} onChange={(e) => set('organizer', e.target.value)}
                  placeholder="e.g. KUET Computer Club" className={inputClass} />
              </Field>

              <Field label="Official source link" required>
                <input type="url" value={values.sourceUrl} maxLength={500} onChange={(e) => set('sourceUrl', e.target.value)}
                  placeholder="https://…" className={inputClass} />
              </Field>

              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Registration deadline" required>
                  <input type="datetime-local" value={values.registrationDeadline}
                    onChange={(e) => set('registrationDeadline', e.target.value)} className={cn(inputClass, 'tabular-nums')} />
                </Field>
                <Field label="Starts" required>
                  <input type="datetime-local" value={values.startDate}
                    onChange={(e) => set('startDate', e.target.value)} className={cn(inputClass, 'tabular-nums')} />
                </Field>
                <Field label="Ends" required>
                  <input type="datetime-local" value={values.endDate}
                    onChange={(e) => set('endDate', e.target.value)} className={cn(inputClass, 'tabular-nums')} />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Min team size">
                  <input type="number" min={1} max={20} value={values.teamSizeMin}
                    onChange={(e) => set('teamSizeMin', e.target.value)} className={cn(inputClass, 'tabular-nums')} />
                </Field>
                <Field label="Max team size">
                  <input type="number" min={1} max={20} value={values.teamSizeMax}
                    onChange={(e) => set('teamSizeMax', e.target.value)} className={cn(inputClass, 'tabular-nums')} />
                </Field>
              </div>

              <Field label="Eligibility">
                <input value={values.eligibility} maxLength={2000} onChange={(e) => set('eligibility', e.target.value)}
                  placeholder="e.g. Undergraduate students, all departments" className={inputClass} />
              </Field>

              <Field label="Description">
                <textarea value={values.description} maxLength={5000} rows={3} onChange={(e) => set('description', e.target.value)}
                  placeholder="What is it about, prizes, format…" className={cn(inputClass, 'resize-y')} />
              </Field>

              {touched && problem && (
                <p role="alert" className="text-xs text-rose-300">{problem}</p>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-800 p-4">
              <Dialog.Close className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">Cancel</Dialog.Close>
              <button type="submit" disabled={saving}
                className="inline-flex min-w-[7rem] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white transition-transform duration-100 ease-out hover:bg-emerald-500 active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500">
                {saving && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />}
                Submit
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
