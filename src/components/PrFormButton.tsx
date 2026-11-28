import { useState } from 'react';
import { FileText, Loader2 } from 'lucide-react';
import type { ProjectRequirement } from '../types';
import { openPrForm } from '../lib/prForm';

/** Opens the Purchase Requisition form (client's PR format) for this request, ready to print / sign */
export default function PrFormButton({ pr, variant = 'outline' }: { pr: ProjectRequirement; variant?: 'outline' | 'onDark' | 'link' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cls =
    variant === 'onDark'
      ? 'px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/30 text-white text-sm font-semibold'
      : variant === 'link'
        ? 'text-xs font-semibold text-[#23408e] hover:underline'
        : 'px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold';
  return (
    <span className="inline-flex flex-col items-start">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError('');
          setError(await openPrForm(pr));
          setBusy(false);
        }}
        title="Open the Purchase Requisition form to print and sign"
        className={`${cls} inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-wait`}
      >
        {busy ? <Loader2 size={variant === 'link' ? 12 : 15} className="animate-spin" /> : <FileText size={variant === 'link' ? 12 : 15} />}
        PR Form
      </button>
      {error && (
        <span role="alert" className={`mt-1 text-xs ${variant === 'onDark' ? 'text-rose-100' : 'text-rose-700'}`}>
          {error}
        </span>
      )}
    </span>
  );
}
