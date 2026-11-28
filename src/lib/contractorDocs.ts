/**
 * Contractor work orders and the contractor bill checklist (client's formats), shared by the screens and the server.
 *
 * Flow (real-estate contracting): contractor engaged -> WORK ORDER issued (scope, quantities, rates, payment terms)
 * -> contractor raises a bill (tax invoice / RA bill) against the WO -> Purchase dept checks the documents and the
 * bill against the WO (CHECKLIST) -> Accounts dept checks and signs -> bill approved -> paid.
 */
import type { ContractorBill, ContractorBillChecklist, ContractorRecord, WorkOrder, WorkOrderItem } from '../types';

/** Left column of the client's checklist: documents received with the bill */
export const CONTRACTOR_CHECKLIST_DOCUMENTS = [
  { key: 'taxInvoice', label: 'Tax invoice' },
  { key: 'workOrderNo', label: 'Work order no.' },
  { key: 'quotation', label: 'Quotation' },
  { key: 'comparisonSheet', label: 'Comparison sheet' },
  { key: 'workStatusReport', label: 'Work status report' },
  { key: 'measurementSheet', label: 'Measurement sheet' },
  { key: 'workStatusPhoto', label: 'Current work status photo' },
] as const;

/** Right column of the client's checklist: verifications */
export const CONTRACTOR_CHECKLIST_CHECKS = [
  { key: 'invoiceWoMatch', label: 'Tax invoice WO number match with PO sent' },
  { key: 'wsrSigned', label: 'Work status report signed by engineer & design team' },
  { key: 'woSigned', label: 'WO signed by all' },
  { key: 'invoiceRateMatch', label: 'Tax invoice rate match with WO rates' },
  { key: 'measurementSigned', label: 'Measurement sheet signed by engineer and design team' },
] as const;

export const CHECKLIST_ITEMS = [...CONTRACTOR_CHECKLIST_DOCUMENTS, ...CONTRACTOR_CHECKLIST_CHECKS];

export const emptyChecklist = (): ContractorBillChecklist => ({ items: {}, extra: [], remark: '' });

/** Items not ticked yet (labels) */
export function checklistMissing(c?: ContractorBillChecklist | null): string[] {
  const items = c?.items || {};
  return [
    ...CHECKLIST_ITEMS.filter((i) => !items[i.key]).map((i) => i.label),
    ...(c?.extra || []).filter((e) => e.label?.trim() && !e.done).map((e) => e.label.trim()),
  ];
}

/**
 * Why this bill cannot have its status (Approved / Paid) yet, or '' when it can.
 * Historical bills (settled before PRAVAH) and Pending Review / Disputed bills need no checklist.
 */
export function billStatusBlocker(bill: Partial<ContractorBill>): string {
  if (bill.historical || (bill.status !== 'Approved' && bill.status !== 'Paid')) return '';
  const missing = checklistMissing(bill.checklist);
  if (missing.length) return `the checklist is not complete (${missing.length} item${missing.length === 1 ? '' : 's'} open: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '...' : ''})`;
  if (!bill.checklist?.purchase?.by) return 'the Purchase department has not signed the checklist';
  if (!bill.checklist?.accounts?.by) return 'the Accounts department has not signed the checklist';
  return '';
}

/* ---------------- Work orders ---------------- */

export const workOrderItemAmount = (i: WorkOrderItem) => Math.round((Number(i.qty) || 0) * (Number(i.rate) || 0) * 100) / 100;

export function workOrderTotals(wo: Pick<WorkOrder, 'items' | 'gstRate'>) {
  const subTotal = Math.round(wo.items.reduce((s, i) => s + workOrderItemAmount(i), 0) * 100) / 100;
  const gst = Math.round(subTotal * ((Number(wo.gstRate) || 0) / 100) * 100) / 100;
  return { subTotal, gst, total: Math.round((subTotal + gst) * 100) / 100 };
}

/** Indian financial year of a date: 2026-05-02 -> "FY26-27" */
export function financialYear(isoDate: string): string {
  const d = new Date(`${String(isoDate).slice(0, 10)}T12:00:00Z`);
  const y = Number.isNaN(d.getTime()) ? new Date().getFullYear() : d.getUTCFullYear();
  const start = (Number.isNaN(d.getTime()) ? new Date().getMonth() : d.getUTCMonth()) >= 3 ? y : y - 1;
  return `FY${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const TAN_RE = /^[A-Z]{4}[0-9]{5}[A-Z]$/;

export type WorkOrderErrors = Partial<Record<'workName' | 'woDate' | 'siteLocation' | 'items' | 'paymentTerms' | 'kindAttention' | 'gstRate' | 'pan' | 'gstin' | 'tan' | 'address', string>>;

/** Required details of a work order and of the contractor printed on it */
export function validateWorkOrder(
  wo: Partial<WorkOrder>,
  contractor: Partial<Pick<ContractorRecord, 'pan' | 'gstin' | 'tan' | 'address'>>
): WorkOrderErrors {
  const e: WorkOrderErrors = {};
  const t = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  if (!t(wo.workName)) e.workName = 'Name of the work is required.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t(wo.woDate))) e.woDate = 'Work order date is required.';
  if (!t(wo.siteLocation)) e.siteLocation = 'Site location is required.';
  if (!t(wo.kindAttention)) e.kindAttention = 'Kind attention (contractor representative) is required.';
  const items = Array.isArray(wo.items) ? wo.items : [];
  if (!items.length) e.items = 'Add at least one item with unit, quantity and rate.';
  else if (items.some((i) => !t(i?.particular) || !t(i?.unit) || !(Number(i?.qty) > 0) || !(Number(i?.rate) > 0)))
    e.items = 'Every item needs a particular, unit, quantity and rate (more than 0).';
  if (!(Array.isArray(wo.paymentTerms) && wo.paymentTerms.some((p) => t(p)))) e.paymentTerms = 'Add the payment terms.';
  if (![0, 5, 12, 18, 28].includes(Number(wo.gstRate))) e.gstRate = 'Choose the GST rate (0 if not applicable).';
  const pan = t(contractor.pan).toUpperCase();
  if (!pan) e.pan = "Contractor's PAN is required (needed for TDS on contract payments).";
  else if (!PAN_RE.test(pan)) e.pan = 'Enter a valid PAN (e.g. GEFPM4765H).';
  const gstin = t(contractor.gstin).toUpperCase();
  if (gstin && !GSTIN_RE.test(gstin)) e.gstin = 'Enter a valid 15-character GSTIN, or leave it empty if not registered.';
  else if (gstin && pan && PAN_RE.test(pan) && gstin.slice(2, 12) !== pan) e.gstin = `GSTIN does not match the PAN (it contains PAN ${gstin.slice(2, 12)}).`;
  const tan = t(contractor.tan).toUpperCase();
  if (tan && !TAN_RE.test(tan)) e.tan = 'Enter a valid TAN (e.g. PNEA12345B), or leave it empty.';
  if (!t(contractor.address)) e.address = "Contractor's registered office address is required.";
  return e;
}

/** Work order value and how much of it has been billed (non-disputed bills against that WO) */
export function workOrderBilled(contractor: Pick<ContractorRecord, 'pastBills'>, woNumber: string, exceptBillId?: string) {
  return (contractor.pastBills || [])
    .filter((b) => b.workOrderNo === woNumber && b.status !== 'Disputed' && b.id !== exceptBillId)
    .reduce((s, b) => s + (Number(b.amount) || 0), 0);
}

export const DEFAULT_WO_PAYMENT_TERMS = [
  '40% advance with work order & balance after immediate work completion',
  'As per work done qty measurement on actual site',
  'It is mandatory to submit Work order copy along with Invoice.',
];
