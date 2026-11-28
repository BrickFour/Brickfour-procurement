/**
 * Purchase Order generation (data + PDF), modelled on a standard Indian GST purchase order.
 */
import fs from 'fs';
import path from 'path';

export interface PartyBlock {
  name: string;
  lines: string[]; // address lines and other details, rendered one per line
  /** Structured details used by the PO layout (older saved POs only have `lines`) */
  gstin?: string;
  address?: string;
  contact?: string;
}

export interface PurchaseOrderLine {
  description: string;
  hsn?: string;
  qty: number;
  unit: string;
  rate: number;
  gstRate: number | null; // null = no GST on this line
  amount: number;
}

export type PurchaseOrderTerm = string | { text: string; bold?: boolean };

export interface PurchaseOrderData {
  poNumber: string;
  poDate: string; // ISO
  deliveryBy: string; // display date
  quotationRef: string;
  prId: string;
  company: { name: string; lines: string[]; address?: string; gstin?: string; phone?: string; email?: string };
  /** "PO For" in the header, e.g. "For Marketing Team" / "For Lotus Heights (Tower A)" */
  poFor?: string;
  /** Person who authorises the PO (shown at the bottom) */
  authorizedBy?: { name: string; title: string };
  vendor: PartyBlock;
  shipTo: PartyBlock;
  billTo: PartyBlock;
  paymentTerms: string;
  deliveryTerms: string;
  placeOfSupply: string;
  requestedBy: string;
  items: PurchaseOrderLine[];
  subTotal: number;
  taxes: { label: string; amount: number }[];
  roundOff: number;
  grandTotal: number;
  amountInWords: string;
  specialInstructions: string;
  terms: PurchaseOrderTerm[];
}

export const GST_STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};
export const stateCodeOf = (gstin?: string) => {
  const code = String(gstin || '').trim().slice(0, 2);
  return GST_STATES[code] ? code : undefined;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
export const formatINR = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Indian-system amount in words, e.g. 539461 -> "Indian Rupees Five Lakh Thirty Nine Thousand Four Hundred Sixty One Only" */
export function amountInWords(amount: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`);
  const three = (n: number) => {
    const h = Math.floor(n / 100);
    const r = n % 100;
    return [h ? `${ones[h]} Hundred` : '', r ? two(r) : ''].filter(Boolean).join(' ');
  };
  const words = (n: number): string => {
    if (n === 0) return 'Zero';
    const parts: string[] = [];
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const rest = n % 1000;
    if (crore) parts.push(`${words(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (rest) parts.push(three(rest));
    return parts.join(' ');
  };
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  return `Indian Rupees ${words(rupees)}${paise ? ` and ${two(paise)} Paise` : ''} Only`;
}

/** GST split: CGST + SGST for intra-state supply, IGST for inter-state, plain GST when a state is unknown */
export function gstLines(taxable: { amount: number; rate: number }[], companyState?: string, vendorState?: string) {
  const byRate = new Map<number, number>();
  for (const t of taxable) if (t.rate > 0) byRate.set(t.rate, (byRate.get(t.rate) || 0) + t.amount);
  const lines: { label: string; amount: number }[] = [];
  for (const [rate, base] of [...byRate.entries()].sort((a, b) => a[0] - b[0])) {
    const tax = round2((base * rate) / 100);
    if (companyState && vendorState && companyState === vendorState) {
      lines.push({ label: `CGST @ ${rate / 2}%`, amount: round2(tax / 2) }, { label: `SGST @ ${rate / 2}%`, amount: round2(tax - round2(tax / 2)) });
    } else if (companyState && vendorState) {
      lines.push({ label: `IGST @ ${rate}%`, amount: tax });
    } else {
      lines.push({ label: `GST @ ${rate}%`, amount: tax });
    }
  }
  return lines;
}

export function findLogoPath(): string | undefined {
  const candidates = [path.join(process.cwd(), 'dist', 'brickfour-logo.jpeg'), path.join(process.cwd(), 'public', 'brickfour-logo.jpeg')];
  return candidates.find((p) => fs.existsSync(p));
}

/** "15900" -> "15,900"; "15900.5" -> "15,900.50" (Indian grouping, paise only when present) */
const formatAmount = (n: number) => {
  const v = round2(Number(n) || 0);
  return Number.isInteger(v) ? v.toLocaleString('en-IN') : formatINR(v);
};

const termText = (t: PurchaseOrderTerm) => (typeof t === 'string' ? t : t.text);
const termBold = (t: PurchaseOrderTerm) => (typeof t === 'string' ? false : Boolean(t.bold));

/** Company details for the header; POs saved before the structured fields existed only have `lines` */
function companyDetails(po: PurchaseOrderData) {
  const c = po.company;
  const lines = c.lines || [];
  const gstin = c.gstin || lines.join(' ').match(/GSTIN:\s*([0-9A-Z]{15})/i)?.[1] || '';
  const address = c.address ?? (lines[0] && !/^GSTIN|^PAN/i.test(lines[0]) ? lines[0] : '');
  const contactLine = lines.find((l) => l !== address && !/GSTIN|PAN/i.test(l)) || '';
  const phone = c.phone ?? (contactLine.split('|')[0] || '').trim();
  const email = c.email ?? (contactLine.split('|')[1] || '').trim();
  return { name: c.name, gstin, address, phone, email };
}

function vendorDetails(v: PartyBlock) {
  const lines = v.lines || [];
  const gstin = v.gstin || lines.join(' ').match(/GSTIN:\s*([0-9A-Z]{15})/i)?.[1] || '';
  const address = v.address ?? lines.filter((l) => l !== '-' && !/^(GSTIN|Contact|Email):/i.test(l)).join(', ');
  const contact = v.contact ?? [lines.find((l) => /^Contact:/i.test(l))?.replace(/^Contact:\s*/i, ''), lines.find((l) => /^Email:/i.test(l))?.replace(/^Email:\s*/i, '')].filter(Boolean).join(', ');
  return { name: v.name, gstin, address, contact };
}

/**
 * Renders the purchase order as an A4 PDF in the client's format:
 * title, company name + GSTN, office address / phone with DATE - P.O.No - PO For, VENDOR and SHIP TO boxes,
 * item table (Sr. No., Description, HSN Code, Unit, QTY, Rate, Total), SUBTOTAL / GST / TAX / GRAND TOTAL,
 * numbered terms and conditions, and the authorised-by / accepted-by-supplier signature line.
 */
export async function renderPurchaseOrderPdf(po: PurchaseOrderData): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default;
  const doc = new PDFDocument({ size: 'A4', margin: 36, info: { Title: `Purchase Order ${po.poNumber}`, Author: po.company.name } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const NAVY = '#2f3f73';
  const TITLE = '#23408e';
  const INK = '#111827';
  const LINE = '#111827';
  const L = 36;
  const R = 559;
  const IL = L + 14; // inner left / right (the page has a frame like the client's sheet)
  const IR = R - 14;
  const IW = IR - IL;
  const FS = 7.8; // body text size
  const company = companyDetails(po);
  const vendor = vendorDetails(po.vendor);
  const dmy = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  const hline = (y: number, x1 = L, x2 = R, w = 0.6) => doc.moveTo(x1, y).lineTo(x2, y).strokeColor(LINE).lineWidth(w).stroke();
  const box = (x: number, y: number, w: number, h: number) => doc.rect(x, y, w, h).strokeColor(LINE).lineWidth(0.6).stroke();
  /** Dark header bar with white text (the client's section headers) */
  const bar = (x: number, y: number, w: number, label: string, align: 'left' | 'center' = 'left') => {
    doc.rect(x, y, w, 12).fill(NAVY);
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#ffffff').text(label, x + 4, y + 3, { width: w - 8, align, lineBreak: false });
    return y + 12;
  };
  /** Bordered text row; `label` is bold, followed by the value. Returns the bottom of the row. */
  const row = (x: number, y: number, w: number, label: string, value: string, opts: { boldValue?: boolean; minH?: number } = {}) => {
    doc.fontSize(FS);
    const text = `${label}${value}`;
    doc.font(opts.boldValue ? 'Helvetica-Bold' : 'Helvetica');
    const h = Math.max(opts.minH || 13, doc.heightOfString(text || ' ', { width: w - 8 }) + 6);
    box(x, y, w, h);
    doc.fillColor(INK);
    if (label) doc.font('Helvetica-Bold').text(label, x + 4, y + 3.5, { width: w - 8, continued: Boolean(value) });
    if (value) doc.font(opts.boldValue ? 'Helvetica-Bold' : 'Helvetica').text(value, label ? undefined : x + 4, label ? undefined : y + 3.5, { width: w - 8 });
    return y + h;
  };

  // ---- Title, company name and GSTN ----
  const top = 36;
  doc.font('Helvetica-Bold').fontSize(16).fillColor(TITLE).text('PURCHASE ORDER', L, top + 6, { width: R - L, align: 'center' });
  let y = top + 28;
  hline(y);
  doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(company.name.toUpperCase(), L, y + 5, { width: R - L, align: 'center' });
  y = doc.y + 1;
  if (company.gstin) {
    doc.font('Helvetica-Bold').fontSize(7.5).text(`GSTN : ${company.gstin}`, L, y, { width: R - L, align: 'center' });
    y = doc.y;
  }
  y += 4;
  hline(y);
  y += 14;

  // ---- Office address (left) and DATE / P.O.No / PO For (right) ----
  const BW = 220;
  let ly = bar(IL, y, BW, 'Office Address -');
  ly = row(IL, ly, BW, '', company.address || '-', { minH: 30 });
  if (company.phone) ly = row(IL, ly, BW, 'Phone: ', company.phone);
  if (company.email) ly = row(IL, ly, BW, 'Email: ', company.email);

  const MW = 205;
  const mx = IR - MW;
  const meta: [string, string][] = [
    ['DATE', dmy(po.poDate)],
    ['P.O.No', po.poNumber],
    ['PO For', po.poFor || po.shipTo?.name || '-'],
  ];
  let ry = y;
  for (const [k, v] of meta) {
    doc.font('Helvetica').fontSize(FS);
    const h = Math.max(14, doc.heightOfString(v, { width: MW * 0.55 - 8 }) + 6);
    box(mx, ry, MW * 0.45, h);
    box(mx + MW * 0.45, ry, MW * 0.55, h);
    doc.fillColor(INK).text(k, mx + 4, ry + 4, { width: MW * 0.45 - 8 });
    doc.font(k === 'P.O.No' ? 'Helvetica-Bold' : 'Helvetica').text(v, mx + MW * 0.45 + 4, ry + 4, { width: MW * 0.55 - 8 });
    ry += h;
  }
  y = Math.max(ly, ry) + 14;

  // ---- VENDOR (left) and SHIP TO (right) ----
  const PW = 230;
  let vy = bar(IL, y, PW, 'VENDOR');
  vy = row(IL, vy, PW, 'Company Name- ', vendor.name, { boldValue: true, minH: 18 });
  vy = row(IL, vy, PW, 'GSTN: ', vendor.gstin || '-', { boldValue: true });
  vy = row(IL, vy, PW, 'Address: ', vendor.address || '-');
  if (vendor.contact) vy = row(IL, vy, PW, 'Contact: ', vendor.contact);

  const sx = IR - PW;
  let sy = bar(sx, y, PW, 'SHIP TO');
  const shipLines = (po.shipTo?.lines || []).filter((l) => l && !/^Attn:/i.test(l));
  sy = row(sx, sy, PW, 'Address - ', [po.shipTo?.name, ...shipLines].filter(Boolean).join(', ') || '-', { minH: 30 });
  y = Math.max(vy, sy) + 14;

  // ---- Items ----
  const cols = [
    { k: 'Sr. No.', w: 34, a: 'center' },
    { k: 'Description', w: 0, a: 'left' }, // takes the remaining width
    { k: 'HSN Code', w: 50, a: 'center' },
    { k: 'Unit', w: 36, a: 'center' },
    { k: 'QTY', w: 44, a: 'center' },
    { k: 'Rate', w: 62, a: 'center' },
    { k: 'Total', w: 76, a: 'right' },
  ] as { k: string; w: number; a: 'left' | 'center' | 'right' }[];
  cols[1].w = IW - cols.reduce((s, c) => s + c.w, 0);
  const colX: number[] = [];
  cols.reduce((x, c) => (colX.push(x), x + c.w), IL);
  const vlines = (y1: number, y2: number) => {
    for (const x of [...colX, IR]) doc.moveTo(x, y1).lineTo(x, y2).strokeColor(LINE).lineWidth(0.6).stroke();
  };

  doc.rect(IL, y, IW, 14).fill(NAVY);
  cols.forEach((c, i) => {
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#ffffff').text(c.k, colX[i] + 3, y + 4, { width: c.w - 6, align: c.a === 'right' ? 'center' : c.a, lineBreak: false });
  });
  y += 14;
  const tableTop = y;
  const MIN_ROWS = 8;
  po.items.forEach((it, i) => {
    const cells = [
      String(i + 1),
      it.description,
      it.hsn || '-',
      it.unit,
      it.qty.toLocaleString('en-IN', { maximumFractionDigits: 3 }),
      formatINR(it.rate),
      formatAmount(it.amount),
    ];
    doc.font('Helvetica').fontSize(FS);
    const h = Math.max(22, doc.heightOfString(it.description, { width: cols[1].w - 8 }) + 12);
    cells.forEach((v, ci) => {
      const th = doc.heightOfString(v, { width: cols[ci].w - 8 });
      doc.fillColor(INK).text(v, colX[ci] + 4, y + (h - th) / 2, { width: cols[ci].w - 8, align: cols[ci].a });
    });
    y += h;
    hline(y, IL, IR);
  });
  for (let i = po.items.length; i < MIN_ROWS; i++) {
    y += 12;
    hline(y, IL, IR);
  }
  vlines(tableTop, y);

  // ---- SUBTOTAL / GST / TAX / GRAND TOTAL (under Rate and Total) ----
  const taxTotal = round2((po.taxes || []).reduce((s, t) => s + t.amount, 0));
  const rates = [...new Set(po.items.map((i) => i.gstRate).filter((r): r is number => typeof r === 'number' && r > 0))];
  const igst = (po.taxes || []).some((t) => /IGST/i.test(t.label));
  const totals: [string, string, boolean][] = [
    ['SUBTOTAL', formatAmount(po.subTotal), false],
    [igst ? 'IGST' : 'GST', rates.length ? rates.map((r) => `${r}%`).join(', ') : '-', false],
    ['TAX', formatAmount(taxTotal), false],
  ];
  if (po.roundOff) totals.push(['ROUND OFF', `${po.roundOff > 0 ? '+' : '-'}${formatINR(Math.abs(po.roundOff))}`, false]);
  totals.push(['GRAND TOTAL', formatAmount(po.grandTotal), true]);
  const lx = colX[5] - 34; // label cell is a little wider than the Rate column
  const lw = colX[6] - lx;
  const vx = colX[6];
  const vw = IR - vx;
  for (const [k, v, strong] of totals) {
    const h = strong ? 15 : 12;
    box(lx, y, lw, h);
    box(vx, y, vw, h);
    doc.font('Helvetica-Bold').fontSize(strong ? 8 : 7).fillColor(INK).text(k, lx + 3, y + (strong ? 4 : 3), { width: lw - 6, align: 'right', lineBreak: false });
    doc.font('Helvetica-Bold').text(v, vx + 3, y + (strong ? 4 : 3), { width: vw - 6, align: 'right', lineBreak: false });
    y += h;
  }
  y += 12;

  // ---- Terms and Conditions ----
  const terms = [...(po.terms || [])];
  doc.font('Helvetica').fontSize(FS);
  const termsH = 12 + terms.reduce((s, t) => s + Math.max(12, doc.heightOfString(termText(t), { width: IW - 26 }) + 4), 0);
  if (y + termsH + 70 > 800) {
    doc.addPage();
    y = 50;
  }
  y = bar(IL, y, IW, 'Terms and Conditions');
  terms.forEach((t, i) => {
    doc.font(termBold(t) ? 'Helvetica-Bold' : 'Helvetica').fontSize(FS);
    const h = Math.max(12, doc.heightOfString(termText(t), { width: IW - 26 }) + 4);
    doc.fillColor(INK).text(String(i + 1), IL + 2, y + 2.5, { width: 14, align: 'right' });
    doc.text(termText(t), IL + 22, y + 2.5, { width: IW - 26 });
    y += h;
    hline(y, IL, IR, 0.4);
  });

  // ---- Signatures ----
  y += 40;
  const third = IW / 3;
  const auth = po.authorizedBy;
  const sig = (x: number, l1: string, l2: string, align: 'left' | 'center' | 'right') => {
    doc.font('Times-Roman').fontSize(8.5).fillColor(INK).text(l1, x, y, { width: third, align });
    doc.text(l2, x, doc.y + 1, { width: third, align });
  };
  sig(IL, 'Authorized by', 'Purchase Department', 'left');
  sig(IL + third, auth?.name || ' ', auth ? auth.title : `For ${company.name}`, 'center');
  sig(IL + 2 * third, ' ', 'Accepted by Supplier', 'right');
  const bottom = doc.y + 8;

  // Frame around the page content, like the client's sheet
  doc.rect(L, top, R - L, bottom - top).strokeColor(LINE).lineWidth(0.8).stroke();

  // The footer sits below the bottom margin: lift the margin so it does not start a new page
  doc.page.margins.bottom = 0;
  doc.font('Helvetica').fontSize(6.5).fillColor('#9ca3af');
  doc.text(`This is a computer-generated purchase order. ${po.poNumber}${po.prId ? ` | Ref. ${po.prId}` : ''}`, L, 815, { width: R - L, align: 'center', lineBreak: false });

  doc.end();
  return done;
}
