import { useState } from 'react';
import { CheckCircle2, ClipboardCheck, FileText, Loader2, X, AlertTriangle, Info, BadgeCheck, Ban, Banknote } from 'lucide-react';
import type { ContractorBill, ContractorBillChecklist, ContractorRecord, User } from '../types';
import {
  CONTRACTOR_CHECKLIST_CHECKS,
  CONTRACTOR_CHECKLIST_DOCUMENTS,
  billStatusBlocker,
  checklistMissing,
  emptyChecklist,
  workOrderBilled,
  workOrderTotals,
} from '../lib/contractorDocs';
import { openPdfFromApi } from '../lib/openPdf';

const rs = (n: number) => `Rs. ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Contractor Check List for one bill (client's format): documents received + verifications, remark,
 * Purchase dept sign-off, then Accounts dept sign-off. Only then can the bill be approved and paid.
 * Changing a tick after a sign-off removes the sign-offs, so they always cover what is ticked.
 */
export default function BillChecklistDialog({
  contractor,
  bill,
  currentUser,
  onClose,
  onSave,
}: {
  contractor: ContractorRecord;
  bill: ContractorBill;
  currentUser?: User;
  onClose: () => void;
  onSave: (billId: string, patch: Partial<ContractorBill>) => void;
}) {
  const isAdmin = currentUser?.role === 'admin';
  const [cl, setCl] = useState<ContractorBillChecklist>(() => {
    const base = bill.checklist || emptyChecklist();
    const extra = [...(base.extra || [])];
    while (extra.length < 2) extra.push({ label: '', done: false });
    return { ...base, items: { ...base.items }, extra };
  });
  const [status, setStatus] = useState<ContractorBill['status']>(bill.status);
  const [message, setMessage] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const locked = status === 'Paid';

  // System checks against the work order
  const wo = (contractor.workOrders || []).find((w) => w.woNumber === bill.workOrderNo);
  const woValue = wo ? workOrderTotals(wo).total : 0;
  const billedBefore = wo ? workOrderBilled(contractor, wo.woNumber, bill.id) : 0;
  const hints: { ok: boolean; text: string }[] = [];
  if (!bill.workOrderNo) hints.push({ ok: false, text: 'No work order number is recorded on this bill.' });
  else if (!wo) hints.push({ ok: false, text: `Work order ${bill.workOrderNo} was not issued to this contractor in PRAVAH.` });
  else {
    hints.push(wo.status === 'Cancelled' ? { ok: false, text: `Work order ${wo.woNumber} has been cancelled.` } : { ok: true, text: `Work order ${wo.woNumber} was issued to this contractor on ${wo.woDate.split('-').reverse().join('/')}.` });
    const after = billedBefore + bill.amount;
    hints.push(
      after > woValue + 0.5
        ? { ok: false, text: `Billed up to this bill: ${rs(after)}, more than the work order value of ${rs(woValue)} (by ${rs(after - woValue)}). Check quantities against the measurement sheet.` }
        : { ok: true, text: `Billed up to this bill: ${rs(after)} of the work order value ${rs(woValue)} (${woValue ? Math.round((after / woValue) * 100) : 0}%).` }
    );
  }

  const persist = (next: ContractorBillChecklist, nextStatus = status, note = '') => {
    setCl(next);
    setStatus(nextStatus);
    const clean = { ...next, extra: (next.extra || []).filter((e) => e.label.trim()) };
    onSave(bill.id, { checklist: clean, status: nextStatus });
    setMessage(note);
  };

  /** Any change of the ticks removes earlier sign-offs (and an approval) */
  const change = (patch: Partial<ContractorBillChecklist>) => {
    const signed = Boolean(cl.purchase || cl.accounts);
    const next: ContractorBillChecklist = { ...cl, ...patch, ...(signed ? { purchase: undefined, accounts: undefined } : {}) };
    persist(next, status === 'Approved' ? 'Pending Review' : status, signed ? 'The checklist changed, so the sign-offs were removed. Please sign again.' : '');
  };

  const missing = checklistMissing(cl);
  const sign = (dept: 'purchase' | 'accounts') => {
    if (missing.length) return setMessage(`Tick every item first (${missing.length} open).`);
    if (dept === 'accounts' && !cl.purchase) return setMessage('The Purchase department signs first.');
    persist({ ...cl, [dept]: { by: currentUser?.name || 'Admin', at: new Date().toISOString() } }, status, '');
  };
  const unsign = (dept: 'purchase' | 'accounts') =>
    persist({ ...cl, [dept]: undefined, ...(dept === 'purchase' ? { accounts: undefined } : {}) }, status === 'Approved' ? 'Pending Review' : status);

  const setBillStatus = (next: ContractorBill['status']) => {
    const blocker = billStatusBlocker({ ...bill, checklist: cl, status: next });
    if (blocker) return setMessage(`This bill cannot be marked ${next}: ${blocker}.`);
    if (next === 'Disputed' && !cl.remark?.trim()) return setMessage('Write the reason in the remark first.');
    persist(cl, next, next === 'Approved' ? 'Bill approved for payment.' : next === 'Paid' ? 'Bill marked as paid.' : '');
  };

  const pdf = async () => {
    setPdfBusy(true);
    const c = { ...contractor, pastBills: contractor.pastBills.map((b) => (b.id === bill.id ? { ...b, checklist: cl, status } : b)) };
    const err = await openPdfFromApi('/api/contractor-checklist/pdf', { contractorId: contractor.id, billId: bill.id, contractor: c }, `Checklist ${bill.billNumber}`, 'The checklist could not be prepared. Please try again.');
    setPdfBusy(false);
    if (err) setMessage(err);
  };

  const tick = (key: string, label: string) => (
    <label key={key} className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${cl.items[key] ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white'} ${locked ? 'opacity-70' : 'cursor-pointer hover:border-[#23408e]/40'}`}>
      <input type="checkbox" disabled={locked} checked={Boolean(cl.items[key])} onChange={(e) => change({ items: { ...cl.items, [key]: e.target.checked } })} className="mt-0.5 w-4 h-4 accent-[#23408e] shrink-0" />
      <span className="text-slate-800">{label}</span>
    </label>
  );
  const signBox = (dept: 'purchase' | 'accounts', label: string) => {
    const s = cl[dept];
    return (
      <div className={`rounded-xl border p-3 flex flex-col items-center justify-center text-center gap-1 min-h-[96px] ${s ? 'border-emerald-300 bg-emerald-50' : 'border-slate-300 bg-white'}`}>
        <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">{label}</span>
        {s ? (
          <>
            <span className="text-sm font-semibold text-emerald-800 inline-flex items-center gap-1"><BadgeCheck size={15} /> {s.by}</span>
            <span className="text-[11px] text-slate-500">{new Date(s.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            {isAdmin && !locked && <button type="button" onClick={() => unsign(dept)} className="text-[11px] text-slate-500 hover:text-rose-700 underline cursor-pointer">Remove sign-off</button>}
          </>
        ) : isAdmin && !locked ? (
          <button type="button" onClick={() => sign(dept)} disabled={dept === 'accounts' && !cl.purchase} className="mt-1 px-3 py-1.5 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
            Sign as {dept === 'purchase' ? 'Purchase' : 'Accounts'}
          </button>
        ) : (
          <span className="text-xs text-slate-400">Not signed</span>
        )}
      </div>
    );
  };

  const statusCls: Record<ContractorBill['status'], string> = {
    'Pending Review': 'bg-amber-50 text-amber-800 border-amber-200',
    Approved: 'bg-sky-50 text-sky-800 border-sky-200',
    Paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    Disputed: 'bg-rose-50 text-rose-700 border-rose-200',
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="cl-title" className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[92vh] flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-[#23408e] text-white flex items-center justify-center shrink-0"><ClipboardCheck size={18} /></span>
            <div className="min-w-0">
              <h3 id="cl-title" className="text-base font-bold text-slate-900">Contractor Check List</h3>
              <p className="text-xs text-slate-500">
                {contractor.firmName} • Bill {bill.billNumber} • {rs(bill.amount)}{bill.workOrderNo ? ` • WO ${bill.workOrderNo}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusCls[status]}`}>{status}</span>
            <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"><X size={18} /></button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
          {/* System checks */}
          <div className="space-y-1.5">
            {hints.map((h, i) => (
              <p key={i} className={`flex items-start gap-2 text-xs rounded-lg px-3 py-2 border ${h.ok ? 'bg-[#f5f8fd] border-[#d9e3f5] text-slate-700' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                {h.ok ? <Info size={14} className="text-[#23408e] shrink-0 mt-px" /> : <AlertTriangle size={14} className="shrink-0 mt-px" />}
                <span><strong>System check:</strong> {h.text}</span>
              </p>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <fieldset className="space-y-2">
              <legend className="text-[11px] font-bold uppercase tracking-wide text-[#23408e] mb-2">Documents received</legend>
              {CONTRACTOR_CHECKLIST_DOCUMENTS.map((d) => tick(d.key, d.label))}
              {(cl.extra || []).map((e, i) => (
                <div key={i} className="flex items-center gap-2.5 rounded-lg border border-dashed border-slate-300 px-3 py-1.5">
                  <input type="checkbox" aria-label={`Other document ${i + 1} received`} disabled={locked || !e.label.trim()} checked={e.done} onChange={(ev) => change({ extra: (cl.extra || []).map((x, j) => (j === i ? { ...x, done: ev.target.checked } : x)) })} className="w-4 h-4 accent-[#23408e] shrink-0" />
                  <input aria-label={`Other document ${i + 1}`} disabled={locked} value={e.label} onChange={(ev) => change({ extra: (cl.extra || []).map((x, j) => (j === i ? { label: ev.target.value, done: ev.target.value.trim() ? x.done : false } : x)) })} placeholder="Other document (optional)" maxLength={60} className="flex-1 min-w-0 text-sm bg-transparent focus:outline-hidden" />
                </div>
              ))}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-[11px] font-bold uppercase tracking-wide text-[#23408e] mb-2">Verification</legend>
              {CONTRACTOR_CHECKLIST_CHECKS.map((d) => tick(d.key, d.label))}
            </fieldset>
          </div>

          <div>
            <label htmlFor="cl-remark" className="block text-xs font-semibold text-slate-700 mb-1">Remark</label>
            <textarea id="cl-remark" rows={2} disabled={locked} value={cl.remark || ''} onChange={(e) => setCl({ ...cl, remark: e.target.value })} onBlur={() => persist(cl)} maxLength={300} placeholder="e.g. Measurement sheet for 2nd floor pending; deduct 5% retention" className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:outline-hidden focus:ring-2 focus:ring-[#23408e]/25 focus:border-[#23408e]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {signBox('purchase', 'Purchase Dept')}
            {signBox('accounts', 'Accounts Dept')}
          </div>
          <p className="text-xs text-slate-500">
            {missing.length ? `${missing.length} item${missing.length === 1 ? '' : 's'} still open. ` : 'All items ticked. '}
            The Purchase department signs first, then Accounts. Changing a tick afterwards removes both sign-offs.
          </p>

          {message && <p role="status" className="text-sm rounded-lg px-3 py-2 bg-slate-50 border border-slate-200 text-slate-800">{message}</p>}
        </div>

        <div className="shrink-0 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 px-4 sm:px-6 py-3 border-t border-slate-200 bg-white">
          <button type="button" onClick={pdf} disabled={pdfBusy} className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 cursor-pointer">
            {pdfBusy ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />} Print checklist
          </button>
          {isAdmin && (
            <div className="flex flex-col sm:flex-row gap-2">
              {status !== 'Paid' && status !== 'Disputed' && (
                <button type="button" onClick={() => setBillStatus('Disputed')} className="px-3.5 py-2 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"><Ban size={15} /> Mark disputed</button>
              )}
              {status === 'Disputed' && (
                <button type="button" onClick={() => setBillStatus('Pending Review')} className="px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold cursor-pointer">Back to review</button>
              )}
              {(status === 'Pending Review' || status === 'Disputed') && (
                <button type="button" onClick={() => setBillStatus('Approved')} className="px-4 py-2 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"><CheckCircle2 size={15} /> Approve for payment</button>
              )}
              {status === 'Approved' && (
                <button type="button" onClick={() => setBillStatus('Paid')} className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"><Banknote size={15} /> Mark as paid</button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
