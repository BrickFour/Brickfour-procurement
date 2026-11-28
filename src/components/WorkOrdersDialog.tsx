import { useMemo, useState } from 'react';
import { FileText, Loader2, Plus, Trash2, X, ClipboardSignature, Ban } from 'lucide-react';
import type { ContractorRecord, Project, User, WorkOrder, WorkOrderItem } from '../types';
import { DEFAULT_WO_PAYMENT_TERMS, validateWorkOrder, WorkOrderErrors, workOrderBilled, workOrderItemAmount, workOrderTotals } from '../lib/contractorDocs';
import { openPdfFromApi } from '../lib/openPdf';
import { apiError, userMessage } from '../lib/userError';

const field = 'w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#23408e]/25 focus:border-[#23408e]';
const rs = (n: number) => `Rs. ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

type ItemDraft = { particular: string; details: string; unit: string; qty: string; rate: string };
const blankItem = (): ItemDraft => ({ particular: '', details: '', unit: 'Sq.Ft', qty: '', rate: '' });

function Label({ htmlFor, children, required }: { htmlFor: string; children: React.ReactNode; required?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="block text-xs font-semibold text-slate-700 mb-1">
      {children}
      {required && <span className="text-rose-600"> *</span>}
    </label>
  );
}
const Err = ({ m }: { m?: string }) => (m ? <p role="alert" className="mt-0.5 text-[11px] text-rose-700">{m}</p> : null);

export function openWorkOrderPdf(contractor: ContractorRecord, wo: WorkOrder) {
  return openPdfFromApi('/api/work-orders/pdf', { contractorId: contractor.id, woNumber: wo.woNumber, contractor }, `Work Order ${wo.woNumber}`, 'The work order could not be prepared. Please try again.');
}

/**
 * Work orders of a contractor: list (value, billed so far, PDF in the client's format) and a form to issue a new one.
 * Work orders are numbered by the server per financial year, e.g. UR/FY26-27/03.
 */
export default function WorkOrdersDialog({
  contractor,
  project,
  currentUser,
  onClose,
  onContractorUpdated,
}: {
  contractor: ContractorRecord;
  project?: Project;
  currentUser?: User;
  onClose: () => void;
  onContractorUpdated: (c: ContractorRecord) => void;
}) {
  const isAdmin = currentUser?.role === 'admin';
  const wos = contractor.workOrders || [];
  const [creating, setCreating] = useState(wos.length === 0 && isAdmin);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState('');
  const [errors, setErrors] = useState<WorkOrderErrors>({});

  // Contractor statutory details (printed on the WO, saved on the contractor)
  const [pan, setPan] = useState(contractor.pan || '');
  const [gstin, setGstin] = useState(contractor.gstin || '');
  const [tan, setTan] = useState(contractor.tan || '');
  const [msmeNo, setMsmeNo] = useState(contractor.msmeNo || '');
  const [altPhone, setAltPhone] = useState(contractor.altPhone || '');
  const [address, setAddress] = useState(contractor.address || '');
  // Work order
  const [woDate, setWoDate] = useState(today());
  const [workName, setWorkName] = useState('');
  const [siteLocation, setSiteLocation] = useState(project ? `${project.name}, ${project.location}` : contractor.projectName);
  const [kindAttention, setKindAttention] = useState(contractor.contactPerson ? `Mr. ${contractor.contactPerson.replace(/^(mr|mrs|ms)\.?\s+/i, '')}` : '');
  const [scope, setScope] = useState('');
  const [items, setItems] = useState<ItemDraft[]>([blankItem()]);
  const [gstRate, setGstRate] = useState('0');
  const [terms, setTerms] = useState(DEFAULT_WO_PAYMENT_TERMS.join('\n'));

  const parsedItems: WorkOrderItem[] = items.map((i) => ({
    particular: i.particular.trim(),
    details: i.details.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
    unit: i.unit.trim(),
    qty: Number(i.qty),
    rate: Number(i.rate),
  }));
  const totals = useMemo(() => workOrderTotals({ items: parsedItems.map((i) => ({ ...i, qty: i.qty || 0, rate: i.rate || 0 })), gstRate: Number(gstRate) }), [items, gstRate]);

  const issue = async () => {
    const draft = {
      woDate, workName: workName.trim(), siteLocation: siteLocation.trim(), kindAttention: kindAttention.trim(), scope,
      items: parsedItems, gstRate: Number(gstRate), paymentTerms: terms.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
    };
    const details = { pan: pan.trim().toUpperCase(), gstin: gstin.trim().toUpperCase(), tan: tan.trim().toUpperCase(), msmeNo: msmeNo.trim(), altPhone: altPhone.trim(), address: address.trim() };
    const e = validateWorkOrder(draft, details);
    setErrors(e);
    if (Object.keys(e).length) return setError('Please complete the highlighted fields.');
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/work-orders/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contractorId: contractor.id, issuedById: currentUser?.id, workOrder: draft, contractorDetails: details }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw apiError(json, 'The work order could not be issued. Please try again.');
      onContractorUpdated(json.contractor);
      setCreating(false);
      setWorkName('');
      setScope('');
      setItems([blankItem()]);
      const err = await openWorkOrderPdf(json.contractor, json.workOrder);
      if (err) setError(err);
    } catch (err) {
      setError(userMessage(err, 'The work order could not be issued. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const openPdf = async (wo: WorkOrder) => {
    setPdfBusy(wo.woNumber);
    const err = await openWorkOrderPdf(contractor, wo);
    setPdfBusy('');
    if (err) setError(err);
  };

  const cancelWo = (wo: WorkOrder) => {
    if (!window.confirm(`Cancel work order ${wo.woNumber}? It stays on record as cancelled and no new bills can be raised against it.`)) return;
    onContractorUpdated({ ...contractor, workOrders: wos.map((w) => (w.woNumber === wo.woNumber ? { ...w, status: 'Cancelled' } : w)) });
  };

  const setItem = (i: number, patch: Partial<ItemDraft>) => setItems((prev) => prev.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const inv = (m?: string) => (m ? { 'aria-invalid': true as const } : {});

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="wo-title" className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[92vh] flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-[#23408e] text-white flex items-center justify-center shrink-0"><ClipboardSignature size={18} /></span>
            <div className="min-w-0">
              <h3 id="wo-title" className="text-base font-bold text-slate-900">Work Orders — {contractor.firmName}</h3>
              <p className="text-xs text-slate-500">{contractor.category} • {contractor.projectName}. A work order is issued before work starts; every bill is checked against it.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"><X size={18} /></button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
          {/* Issued work orders */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#23408e] text-white text-left text-xs uppercase tracking-wide">
                    <th className="px-3 py-2.5 font-semibold">WO No.</th>
                    <th className="px-3 py-2.5 font-semibold">Work</th>
                    <th className="px-3 py-2.5 font-semibold text-right">WO Value</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Billed</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold" />
                  </tr>
                </thead>
                <tbody>
                  {wos.length === 0 ? (
                    <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-500">No work order issued to this contractor yet.</td></tr>
                  ) : (
                    [...wos].reverse().map((wo) => {
                      const value = workOrderTotals(wo).total;
                      const billed = workOrderBilled(contractor, wo.woNumber);
                      return (
                        <tr key={wo.woNumber} className="border-b border-slate-100 last:border-0 align-top">
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-900 whitespace-nowrap">{wo.woNumber}</div>
                            <div className="text-[11px] text-slate-500">{wo.woDate.split('-').reverse().join('/')} • by {wo.issuedBy}</div>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700 max-w-xs">{wo.workName}</td>
                          <td className="px-3 py-2.5 text-right font-medium text-slate-900 whitespace-nowrap">{rs(value)}</td>
                          <td className={`px-3 py-2.5 text-right whitespace-nowrap ${billed > value ? 'text-rose-700 font-semibold' : 'text-slate-700'}`}>
                            {rs(billed)}
                            <div className="text-[11px] text-slate-500">{value ? `${Math.round((billed / value) * 100)}%` : ''}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex px-2 py-0.5 rounded-full border text-[11px] font-semibold ${wo.status === 'Cancelled' ? 'bg-slate-100 text-slate-600 border-slate-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200'}`}>{wo.status}</span>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center justify-end gap-1.5">
                              <button type="button" onClick={() => openPdf(wo)} disabled={pdfBusy === wo.woNumber} className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap">
                                {pdfBusy === wo.woNumber ? <Loader2 size={12} className="animate-spin" /> : <FileText size={12} />} PDF
                              </button>
                              {isAdmin && wo.status !== 'Cancelled' && billed === 0 && (
                                <button type="button" onClick={() => cancelWo(wo)} title="Cancel this work order" aria-label={`Cancel ${wo.woNumber}`} className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 cursor-pointer"><Ban size={13} /></button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {error && <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</p>}

          {!creating ? (
            isAdmin ? (
              <button type="button" onClick={() => { setCreating(true); setError(''); }} className="px-4 py-2 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <Plus size={15} /> New Work Order
              </button>
            ) : (
              <p className="text-xs text-slate-500">Work orders are issued by the purchase team (admin).</p>
            )
          ) : (
            <div className="rounded-xl border border-[#c9d6f2] bg-[#f8fafd] p-4 space-y-5">
              <p className="text-sm font-bold text-slate-900">New work order <span className="font-normal text-slate-500">(the WO number is given automatically when it is issued)</span></p>

              <fieldset className="space-y-3">
                <legend className="text-[11px] font-bold uppercase tracking-wide text-[#23408e] mb-2">Contractor details (printed on the WO)</legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div><Label htmlFor="wo-pan" required>PAN No.</Label><input id="wo-pan" value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} maxLength={10} placeholder="GEFPM4765H" {...inv(errors.pan)} className={`${field} font-mono`} /><Err m={errors.pan} /></div>
                  <div><Label htmlFor="wo-gstin">GSTN No.</Label><input id="wo-gstin" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} maxLength={15} placeholder="Leave empty if not registered" {...inv(errors.gstin)} className={`${field} font-mono`} /><Err m={errors.gstin} /></div>
                  <div><Label htmlFor="wo-tan">TAN No.</Label><input id="wo-tan" value={tan} onChange={(e) => setTan(e.target.value.toUpperCase())} maxLength={10} {...inv(errors.tan)} className={`${field} font-mono`} /><Err m={errors.tan} /></div>
                  <div><Label htmlFor="wo-msme">MSME No.</Label><input id="wo-msme" value={msmeNo} onChange={(e) => setMsmeNo(e.target.value.toUpperCase())} maxLength={30} placeholder="UDYAM-MH-26-0012345" className={`${field} font-mono`} /></div>
                  <div><Label htmlFor="wo-alt">Alternate contact no.</Label><input id="wo-alt" value={altPhone} onChange={(e) => setAltPhone(e.target.value)} maxLength={30} className={field} /></div>
                  <div><Label htmlFor="wo-attn" required>Kind attention</Label><input id="wo-attn" value={kindAttention} onChange={(e) => setKindAttention(e.target.value)} maxLength={100} placeholder="Mr. Sangmeshwar Muchlambe" {...inv(errors.kindAttention)} className={field} /><Err m={errors.kindAttention} /></div>
                  <div className="sm:col-span-3"><Label htmlFor="wo-addr" required>Reg. office address</Label><input id="wo-addr" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} {...inv(errors.address)} className={field} /><Err m={errors.address} /></div>
                </div>
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="text-[11px] font-bold uppercase tracking-wide text-[#23408e] mb-2">Work order details</legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2"><Label htmlFor="wo-name" required>Name of work</Label><input id="wo-name" value={workName} onChange={(e) => setWorkName(e.target.value)} maxLength={200} placeholder="Existing Security Cabin Outer Paint Work" {...inv(errors.workName)} className={field} /><Err m={errors.workName} /></div>
                  <div><Label htmlFor="wo-date" required>WO date</Label><input id="wo-date" type="date" value={woDate} onChange={(e) => setWoDate(e.target.value)} {...inv(errors.woDate)} className={field} /><Err m={errors.woDate} /></div>
                  <div className="sm:col-span-3"><Label htmlFor="wo-site" required>Site location</Label><input id="wo-site" value={siteLocation} onChange={(e) => setSiteLocation(e.target.value)} maxLength={200} {...inv(errors.siteLocation)} className={field} /><Err m={errors.siteLocation} /></div>
                  <div className="sm:col-span-3">
                    <Label htmlFor="wo-scope">Detailed scope of work</Label>
                    <textarea id="wo-scope" rows={6} value={scope} onChange={(e) => setScope(e.target.value)} maxLength={6000} className={`${field} font-mono text-xs`}
                      placeholder={'1. Surface Preparation\n- Cleaning of wall surface to remove dust, dirt, oil and loose particles\n2. Primer Application\n- One coat of primer suitable for exterior surface\nAll materials, tools and labour to be arranged by contractor'} />
                    <p className="mt-0.5 text-[11px] text-slate-500">One point per line. "1. Heading" lines become headings and "- text" lines become sub-points.</p>
                  </div>
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-[11px] font-bold uppercase tracking-wide text-[#23408e] mb-2">Items (bill of quantities)</legend>
                {items.map((it, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 bg-white p-3 grid grid-cols-2 sm:grid-cols-12 gap-2 items-start">
                    <div className="col-span-2 sm:col-span-5">
                      <Label htmlFor={`wo-it-${i}`} required>{`${i + 1}. Particular`}</Label>
                      <input id={`wo-it-${i}`} value={it.particular} onChange={(e) => setItem(i, { particular: e.target.value })} placeholder="Existing Security Cabin Outer Paint" className={field} />
                      <textarea aria-label={`Item ${i + 1} details`} rows={2} value={it.details} onChange={(e) => setItem(i, { details: e.target.value })} placeholder={'Details, one per line (optional)\ne.g. (Make- Asian Paint ACE)'} className={`${field} mt-1.5 text-xs`} />
                    </div>
                    <div className="sm:col-span-2"><Label htmlFor={`wo-u-${i}`} required>Unit</Label><input id={`wo-u-${i}`} value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} className={field} /></div>
                    <div className="sm:col-span-2"><Label htmlFor={`wo-q-${i}`} required>Qty</Label><input id={`wo-q-${i}`} type="number" min="0" step="any" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} className={field} /></div>
                    <div className="sm:col-span-2"><Label htmlFor={`wo-r-${i}`} required>Rate (Rs.)</Label><input id={`wo-r-${i}`} type="number" min="0" step="any" value={it.rate} onChange={(e) => setItem(i, { rate: e.target.value })} className={field} /></div>
                    <div className="col-span-2 sm:col-span-1 flex sm:flex-col items-center sm:items-end justify-between gap-1 sm:pt-6">
                      <span className="text-xs font-semibold text-slate-900 whitespace-nowrap">{rs(workOrderItemAmount({ ...parsedItems[i], qty: parsedItems[i].qty || 0, rate: parsedItems[i].rate || 0 }))}</span>
                      {items.length > 1 && (
                        <button type="button" onClick={() => setItems((prev) => prev.filter((_, j) => j !== i))} aria-label={`Remove item ${i + 1}`} className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"><Trash2 size={14} /></button>
                      )}
                    </div>
                  </div>
                ))}
                <Err m={errors.items} />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button type="button" onClick={() => setItems((p) => [...p, blankItem()])} className="px-3 py-1.5 rounded-lg border border-dashed border-slate-300 text-xs font-semibold text-[#23408e] hover:bg-white cursor-pointer inline-flex items-center gap-1"><Plus size={13} /> Add item</button>
                  <div className="flex items-center gap-3 text-sm">
                    <label htmlFor="wo-gst" className="text-xs font-semibold text-slate-700">GST</label>
                    <select id="wo-gst" value={gstRate} onChange={(e) => setGstRate(e.target.value)} className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-sm">
                      {[0, 5, 12, 18, 28].map((g) => <option key={g} value={g}>{g === 0 ? 'Not applicable' : `${g}%`}</option>)}
                    </select>
                    <span className="font-bold text-slate-900">Total {rs(totals.total)}</span>
                  </div>
                </div>
              </fieldset>

              <div>
                <Label htmlFor="wo-terms" required>Payment terms (one per line)</Label>
                <textarea id="wo-terms" rows={3} value={terms} onChange={(e) => setTerms(e.target.value)} {...inv(errors.paymentTerms)} className={`${field} text-xs`} />
                <Err m={errors.paymentTerms} />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button type="button" onClick={() => { setCreating(false); setErrors({}); setError(''); }} className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
                <button type="button" onClick={issue} disabled={busy} className="px-5 py-2 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <ClipboardSignature size={15} />} Issue Work Order
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
