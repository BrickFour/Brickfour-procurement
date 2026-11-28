/**
 * Work Order and Contractor Check List PDFs in the client's formats.
 * Work order: company header box on every page, WORK ORDER DETAILS, GENERAL INFORMATION OF CONTRACTOR,
 * letter, SCOPE OF WORK, item table with total, PAYMENT TERMS and the Authority / Purchase Department /
 * signatory / "Accepted & Received by Contractor" line.
 */
import type { WorkOrder } from './src/types.js';

export interface WorkOrderPdfData {
  company: { name: string; address: string; gstin: string };
  wo: WorkOrder;
  contractor: { firmName: string; phone: string; altPhone: string; email: string; address: string; gstin: string; pan: string; tan: string; msmeNo: string };
  totals: { subTotal: number; gst: number; total: number };
  signatory: { name: string; title: string };
}

const INK = '#111827';
const GREY = '#d9d9d9';
const LIGHT = '#efefef';
const LINE = '#111827';

/** 165816 -> "1,65,816 /-"; 1658.5 -> "1,658.50 /-" */
const rupees = (n: number) => {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return `${Number.isInteger(v) ? v.toLocaleString('en-IN') : v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} /-`;
};
const dmy = (iso: string) => {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};
const dash = (s: string) => (String(s || '').trim() ? String(s).trim() : '-');

export async function renderWorkOrderPdf(d: WorkOrderPdfData): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default;
  const doc = new PDFDocument({ size: 'A4', margins: { top: 140, bottom: 50, left: 64, right: 64 }, info: { Title: `Work Order ${d.wo.woNumber}`, Author: d.company.name } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const L = 64;
  const R = 531;
  const W = R - L;

  // Company header box on every page
  const header = () => {
    const y0 = doc.y;
    doc.rect(28, 36, 539, 74).fillAndStroke(GREY, LINE);
    doc.font('Helvetica-Bold').fontSize(16).fillColor(INK).text(d.company.name.toUpperCase(), 28, 50, { width: 539, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(8.5);
    if (d.company.address) doc.text(d.company.address, 48, doc.y + 4, { width: 499, align: 'center' });
    if (d.company.gstin) doc.text(`GST No.: ${d.company.gstin}`, 48, doc.y + 1, { width: 499, align: 'center' });
    doc.y = y0;
    doc.x = L;
  };
  doc.on('pageAdded', header);
  header();
  doc.y = 140;

  /** Bordered table; cells: [text, width, bold?, fill?] per row. Returns the bottom. */
  const table = (rows: { cells: { text: string; w: number; bold?: boolean; fill?: string; align?: 'left' | 'center' | 'right' }[]; minH?: number }[], x = L) => {
    for (const row of rows) {
      doc.fontSize(9);
      const h = Math.max(row.minH || 22, ...row.cells.map((c) => doc.font(c.bold ? 'Helvetica-Bold' : 'Helvetica').heightOfString(c.text || ' ', { width: c.w - 12 }) + 12));
      if (doc.y + h > 792) doc.addPage();
      let cx = x;
      const y = doc.y;
      for (const c of row.cells) {
        if (c.fill) doc.rect(cx, y, c.w, h).fill(c.fill);
        doc.rect(cx, y, c.w, h).strokeColor(LINE).lineWidth(0.7).stroke();
        doc.font(c.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(INK).text(c.text, cx + 6, y + 6, { width: c.w - 12, align: c.align || 'left' });
        cx += c.w;
      }
      doc.y = y + h;
    }
    doc.x = L;
    return doc.y;
  };
  const band = (title: string) => {
    if (doc.y + 60 > 792) doc.addPage();
    const y = doc.y;
    doc.rect(L - 8, y, W + 16, 22).fill(GREY);
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(title, L, y + 7, { width: W });
    doc.y = y + 30;
    doc.x = L;
  };

  // ---- Work order details ----
  table([
    { cells: [{ text: 'WORK ORDER DETAILS', w: W, bold: true, fill: LIGHT }] },
    { cells: [{ text: `Name Work: ${d.wo.workName}`, w: W, bold: true }] },
    {
      cells: [
        { text: 'WO No:', w: 112, bold: true },
        { text: d.wo.woNumber, w: 186, bold: true },
        { text: 'WO Date', w: 74, bold: true },
        { text: dmy(d.wo.woDate), w: W - 372 },
      ],
    },
  ]);
  doc.moveDown(1.6);
  doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text('WORK ORDER', L, doc.y, { width: W, align: 'center' });
  doc.moveDown(1.6);

  // ---- Contractor ----
  const c = d.contractor;
  const cw = [118, 176, 70, W - 364 - 18];
  table(
    [
      { cells: [{ text: 'GENERAL INFORMATION OF CONTRACTOR', w: W - 18, bold: true, fill: LIGHT }] },
      { cells: [{ text: 'Company Name:', w: cw[0] }, { text: c.firmName, w: cw[1], bold: true }, { text: 'GSTN No.:', w: cw[2] }, { text: dash(c.gstin), w: cw[3] }] },
      { cells: [{ text: 'Contact No:', w: cw[0] }, { text: dash(c.phone), w: cw[1] }, { text: 'PAN No:', w: cw[2] }, { text: dash(c.pan), w: cw[3] }] },
      { cells: [{ text: 'Alternate Contact No:', w: cw[0] }, { text: c.altPhone, w: cw[1] }, { text: 'TAN No:', w: cw[2] }, { text: dash(c.tan), w: cw[3] }] },
      { cells: [{ text: 'Email ID:', w: cw[0] }, { text: c.email, w: cw[1] }, { text: 'MSME No:', w: cw[2] }, { text: dash(c.msmeNo), w: cw[3] }] },
      { cells: [{ text: 'Reg. Office Address:', w: cw[0] }, { text: c.address, w: cw[1] }, { text: '', w: cw[2] }, { text: '', w: cw[3] }], minH: 34 },
    ],
    L + 9
  );
  doc.moveDown(1.6);

  // ---- Letter ----
  doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text('Kind Attention', L, doc.y, { continued: true }).font('Helvetica').text(`: ${d.wo.kindAttention}`);
  doc.moveDown(0.5);
  doc.text('Dear Sir,');
  doc.moveDown(0.5);
  doc.text('With reference to the above subject and discussions that we had with your good self, we are pleased to release our work order for above said work under the following terms and conditions', { width: W });
  doc.moveDown(1.2);

  // ---- Scope of work ----
  band('SCOPE OF WORK');
  doc.font('Helvetica').fontSize(10).text('The purpose of this work order is for: ', L, doc.y, { width: W, continued: true }).font('Helvetica-Bold').text(`${d.wo.workName}${d.wo.siteLocation ? `, ${d.wo.siteLocation}` : ''}.`);
  doc.moveDown(1.2);

  const scopeLines = String(d.wo.scope || '').split(/\r?\n/).map((s) => s.trimEnd()).filter((s) => s.trim());
  if (scopeLines.length) {
    if (doc.y + 80 > 792) doc.addPage();
    doc.font('Helvetica').fontSize(10.5).fillColor('#1f3864').text(`Scope of Work – ${d.wo.workName}`, L, doc.y, { width: W });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text('Project: ', { continued: true }).font('Helvetica').text(d.wo.workName);
    doc.font('Helvetica-Bold').text('Site Location: ', { continued: true }).font('Helvetica').text(d.wo.siteLocation || '-');
    doc.moveDown(0.6);
    doc.font('Helvetica').fontSize(10.5).fillColor('#1f3864').text('Scope Includes:');
    doc.moveDown(0.4);
    for (const raw of scopeLines) {
      const line = raw.trim();
      if (doc.y + 16 > 792) doc.addPage();
      const numbered = line.match(/^(\d+)[.)]\s*(.+)$/);
      const bullet = line.match(/^[-•*o]\s+(.+)$/);
      if (numbered) {
        doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(`${numbered[1]}.  ${numbered[2]}`, L + 18, doc.y, { width: W - 18 });
      } else if (bullet) {
        doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(`o   ${bullet[1]}`, L + 44, doc.y, { width: W - 44 });
      } else {
        doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(line, L, doc.y, { width: W });
      }
      doc.moveDown(0.15);
    }
    doc.moveDown(1);
  }

  // ---- Items ----
  if (doc.y + 120 > 792) doc.addPage();
  const iw = [52, 150, 44, 58, 76, W - 52 - 150 - 44 - 58 - 76 - 12];
  const ix = L + 6;
  const head = (t: string, w: number) => ({ text: t, w, align: 'center' as const });
  table([{ cells: [head('Sr. No.', iw[0]), head('Particular', iw[1]), head('Unit', iw[2]), head('Qty', iw[3]), head('Rate', iw[4]), head('Amount', iw[5])], minH: 28 }], ix);
  d.wo.items.forEach((it, n) => {
    const amount = Math.round(it.qty * it.rate * 100) / 100;
    table(
      [
        {
          cells: [
            { text: String(n + 1), w: iw[0], align: 'center' },
            { text: it.particular, w: iw[1], align: 'center' },
            { text: it.unit, w: iw[2], align: 'center' },
            { text: it.qty.toLocaleString('en-IN', { maximumFractionDigits: 3 }), w: iw[3], align: 'center' },
            { text: it.rate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), w: iw[4], align: 'center' },
            { text: rupees(amount), w: iw[5], align: 'center' },
          ],
          minH: 34,
        },
        ...(it.details || []).filter((s) => s.trim()).map((s) => ({
          cells: [{ text: '', w: iw[0] }, { text: s, w: iw[1], align: 'center' as const }, { text: '', w: iw[2] }, { text: '', w: iw[3] }, { text: '', w: iw[4] }, { text: '', w: iw[5] }],
          minH: 30,
        })),
      ],
      ix
    );
  });
  const blank = { text: '', w: 0 };
  const totalRow = (label: string, value: string, bold = false) => ({
    cells: [{ ...blank, w: iw[0] }, { ...blank, w: iw[1] }, { ...blank, w: iw[2] }, { ...blank, w: iw[3] }, { text: label, w: iw[4], bold, align: 'center' as const }, { text: value, w: iw[5], bold, align: 'center' as const }],
    minH: 26,
  });
  table(
    d.totals.gst > 0
      ? [totalRow('Sub Total', rupees(d.totals.subTotal)), totalRow(`GST ${d.wo.gstRate}%`, rupees(d.totals.gst)), totalRow('Total', rupees(d.totals.total), true)]
      : [totalRow('Total', rupees(d.totals.total), true)],
    ix
  );
  doc.moveDown(2);

  // ---- Payment terms ----
  band('PAYMENT TERMS');
  d.wo.paymentTerms.filter((t) => t.trim()).forEach((t, i) => {
    if (doc.y + 16 > 792) doc.addPage();
    doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).fillColor(INK).text(`${i + 1})  ${t.trim()}`, L + 6, doc.y, { width: W - 6 });
    doc.moveDown(0.2);
  });

  // ---- Sign ----
  doc.moveDown(3);
  if (doc.y + 70 > 792) doc.addPage();
  doc.font('Helvetica-Bold').fontSize(9.5).text('Sign', L + 6, doc.y);
  doc.moveDown(3.5);
  if (doc.y + 40 > 792) doc.addPage();
  const sy = doc.y;
  const q = W / 4;
  doc.font('Helvetica-Bold').fontSize(9.5).text('Authority', L, sy, { width: q });
  doc.font('Helvetica').text('Purchase Department', L + q - 10, sy + 6, { width: q + 10, align: 'center' });
  doc.text(d.signatory.name || ' ', L + 2 * q, sy, { width: q, align: 'center' });
  doc.text(d.signatory.title || ' ', L + 2 * q, doc.y, { width: q, align: 'center' });
  doc.text('Accepted & Received by', L + 3 * q - 10, sy, { width: q + 20, align: 'center' });
  doc.text('Contractor', L + 3 * q - 10, doc.y, { width: q + 20, align: 'center' });

  doc.end();
  return done;
}

/* ------------------------------------------------------------------ */
/* Contractor Check List                                               */
/* ------------------------------------------------------------------ */

export interface ChecklistPdfData {
  companyName: string;
  partyName: string;
  meta: string; // bill no., date, amount, WO no.
  documents: { label: string; done: boolean }[];
  checks: { label: string; done: boolean }[];
  remark: string;
  purchase?: { by: string; at: string };
  accounts?: { by: string; at: string };
}

export async function renderChecklistPdf(d: ChecklistPdfData): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default;
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Contractor Check List - ${d.partyName}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const L = 64;
  const R = 531;
  const top = 50;
  doc.font('Helvetica-Bold').fontSize(14).fillColor(INK).text(d.companyName.toUpperCase(), L, top + 14, { width: R - L, align: 'center' });
  let y = top + 34;
  doc.rect(L + 10, y, R - L - 20, 12).strokeColor(LINE).lineWidth(0.7).stroke();
  doc.font('Helvetica').fontSize(7.5).text('CONTRACTOR CHECK LIST', L + 10, y + 3, { width: R - L - 20, align: 'center', underline: true });
  y += 12;
  doc.rect(L + 10, y, R - L - 20, 12).stroke();
  doc.text(`NAME OF PARTY= ${d.partyName}`, L + 14, y + 3, { width: R - L - 28, lineBreak: false, ellipsis: true });
  y += 16;
  if (d.meta) {
    doc.fontSize(7).fillColor('#374151').text(d.meta, L + 14, y, { width: R - L - 28 });
    y += 14;
  }

  const rows = Math.max(9, d.documents.length, d.checks.length);
  const box = (x: number, yy: number, ticked: boolean) => {
    doc.rect(x, yy, 18, 12).strokeColor(LINE).lineWidth(0.8).stroke();
    if (ticked) {
      doc.moveTo(x + 4, yy + 6).lineTo(x + 8, yy + 10).lineTo(x + 15, yy + 2).strokeColor('#047857').lineWidth(1.6).stroke();
    }
  };
  for (let i = 0; i < rows; i++) {
    const ry = y + 6 + i * 24;
    const a = d.documents[i];
    const b = d.checks[i];
    box(L + 14, ry, Boolean(a?.done));
    if (a) doc.font('Helvetica').fontSize(7.5).fillColor(INK).text(a.label.toUpperCase(), L + 64, ry + 3, { width: 150, lineBreak: false, ellipsis: true });
    box(L + 196, ry, Boolean(b?.done));
    if (b) doc.font('Helvetica').fontSize(7.5).fillColor(INK).text(b.label.toUpperCase(), L + 246, ry + 3, { width: R - L - 250, lineBreak: false, ellipsis: true });
  }
  y += 6 + rows * 24;
  doc.rect(L + 14, y, R - L - 70, 30).strokeColor(LINE).lineWidth(0.8).stroke();
  doc.font('Helvetica').fontSize(7.5).fillColor(INK).text(`REMARK= ${d.remark || ''}`, L + 18, y + 4, { width: R - L - 80, height: 24, ellipsis: true });
  y += 42;
  const sign = (x: number, w: number, label: string, s?: { by: string; at: string }) => {
    doc.rect(x, y, w, 46).strokeColor(LINE).lineWidth(0.8).stroke();
    if (s?.by) {
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#047857').text(`Verified by ${s.by}`, x + 6, y + 12, { width: w - 12, align: 'center' });
      doc.font('Helvetica').fontSize(7).fillColor('#374151').text(new Date(s.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }), x + 6, doc.y + 1, { width: w - 12, align: 'center' });
    }
    doc.font('Helvetica').fontSize(7.5).fillColor(INK).text(label, x, y + 50, { width: w, align: 'center' });
  };
  sign(L + 14, 170, 'PURCHASE DEPT', d.purchase);
  sign(L + 226, R - L - 282, 'ACCOUNTS DEPT', d.accounts);
  y += 64;
  doc.rect(L, top, R - L, y - top).strokeColor(LINE).lineWidth(0.8).stroke();

  doc.end();
  return done;
}
