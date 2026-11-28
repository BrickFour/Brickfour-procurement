/**
 * Purchase Requisition (PR) form in the client's A4 format: PR No / PR Date / Meeting Place, the six
 * "Meeting Members Names involved in PR Discussion", the item table (S.No, Material/Item Name or Description,
 * Qty with unit, Date of Material Requirement, Material being used for which work), COMMENT (If Any) and the
 * Project Manager / Site Engineer signature boxes. Fields that were not entered are left blank to fill in by hand.
 */

export interface PurchaseRequisitionItem {
  description: string;
  details?: string;
  qty: string; // e.g. "250 Bags"
  requiredDate: string; // dd/mm/yyyy
  usedFor: string;
}

export interface PurchaseRequisitionData {
  prNo: string;
  prDate: string; // dd/mm/yyyy
  meetingPlace: string;
  meetingMembers: string[]; // up to 6
  items: PurchaseRequisitionItem[];
  comment: string;
  footer: string;
}

export async function renderPurchaseRequisitionPdf(pr: PurchaseRequisitionData): Promise<Buffer> {
  const PDFDocument = (await import('pdfkit')).default;
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Purchase Requisition ${pr.prNo}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const INK = '#1f2937';
  const GREY = '#7f7f7f';
  const L = 40;
  const R = 555;
  const W = R - L;
  const line = (x1: number, y1: number, x2: number, y2: number, w = 0.8) => doc.moveTo(x1, y1).lineTo(x2, y2).strokeColor(INK).lineWidth(w).stroke();
  const text = (s: string, x: number, y: number, w: number, o: { bold?: boolean; size?: number; align?: 'left' | 'center' | 'right' } = {}) =>
    doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(o.size || 9.5).fillColor(INK).text(s, x, y, { width: w, align: o.align || 'left' });

  const top = 40;
  // ---- Title bar ----
  doc.rect(L, top, W, 30).fill(GREY);
  doc.font('Helvetica-Bold').fontSize(14).fillColor('#ffffff').text('PURCHASE REQUISITION', L, top + 9, { width: W, align: 'center' });
  let y = top + 30;

  // ---- Header grid: PR details (left) and meeting members (right) ----
  const split = L + 200; // left column
  const mid = split + (R - split) * 0.6;
  const rowH = 24;
  const members = Array.from({ length: 6 }, (_, i) => (pr.meetingMembers[i] || '').trim());
  // row 1
  text(`PR No:  `, L + 14, y + 8, 50);
  text(pr.prNo, L + 52, y + 8, split - L - 60, { bold: true });
  text('Meeting Members Names involved in PR Discussion:', split + 8, y + 8, R - split - 16);
  line(L, y + rowH, R, y + rowH, 0.6);
  // rows 2-4 (members in pairs)
  for (let r = 0; r < 3; r++) {
    const ry = y + rowH * (r + 1);
    const a = members[r * 2];
    const b = members[r * 2 + 1];
    text(`${r * 2 + 1})  ${a}`, split + 8, ry + 8, mid - split - 14, { size: 9 });
    text(`${r * 2 + 2})  ${b}`, mid + 8, ry + 8, R - mid - 14, { size: 9 });
    if (r < 2) line(split, ry + rowH, R, ry + rowH, 0.6);
  }
  // left column rows: PR Date, Meeting Place (two lines)
  const y2 = y + rowH;
  text('PR Date:', L + 14, y2 + 8, 60);
  text(pr.prDate, L + 62, y2 + 8, split - L - 70, { bold: true });
  line(L, y2 + rowH, split, y2 + rowH, 0.6);
  const y3 = y2 + rowH;
  text('Meeting Place:', L + 14, y3 + 8, 80);
  if (pr.meetingPlace) {
    doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(pr.meetingPlace, L + 88, y3 + 8, { width: split - L - 96, height: rowH * 2 - 10, ellipsis: true });
  } else {
    line(L + 88, y3 + 18, split - 10, y3 + 18, 0.5);
    line(L + 14, y3 + rowH + 14, split - 10, y3 + rowH + 14, 0.5);
  }
  line(split, y, split, y + rowH * 4); // left / right separator
  line(mid, y + rowH, mid, y + rowH * 4);
  y += rowH * 4;
  line(L, y, R, y);

  // ---- Item table ----
  const cols = [
    { k: 'S.No', w: 42 },
    { k: 'Material/Item Name\nOr Description', w: 168 },
    { k: 'Qty with\nunit', w: 72 },
    { k: 'Date of Material\nRequirement', w: 104 },
    { k: 'Material being used\nfor which work.', w: W - 42 - 168 - 72 - 104 },
  ];
  const xs: number[] = [];
  cols.reduce((x, c) => (xs.push(x), x + c.w), L);
  const headH = 40;
  cols.forEach((c, i) => {
    doc.font('Helvetica-Bold').fontSize(9.5);
    const th = doc.heightOfString(c.k, { width: c.w - 8, align: 'center' });
    text(c.k, xs[i] + 4, y + (headH - th) / 2, c.w - 8, { bold: true, align: 'center' });
  });
  const tableTop = y;
  y += headH;
  line(L, y, R, y);

  const commentH = 92;
  const signH = 64;
  const bodyBottom = 842 - 40 - 22 - signH - commentH; // leave room for the comment, signatures and footer
  let iy = y + 8;
  pr.items.forEach((it, i) => {
    const cells: [number, string, boolean][] = [
      [0, String(i + 1), false],
      [2, it.qty, false],
      [3, it.requiredDate, false],
      [4, it.usedFor, false],
    ];
    doc.font('Helvetica-Bold').fontSize(9.5);
    const nameH = doc.heightOfString(it.description, { width: cols[1].w - 12 });
    text(it.description, xs[1] + 6, iy, cols[1].w - 12, { bold: true });
    let h = nameH;
    if (it.details) {
      doc.font('Helvetica').fontSize(8.5).fillColor('#374151');
      const dh = doc.heightOfString(it.details, { width: cols[1].w - 12 });
      doc.text(it.details, xs[1] + 6, iy + nameH + 2, { width: cols[1].w - 12, height: Math.max(20, bodyBottom - iy - nameH - 10), ellipsis: true });
      h += dh + 2;
    }
    for (const [ci, v] of cells) {
      doc.font('Helvetica').fontSize(9.5);
      h = Math.max(h, doc.heightOfString(v || ' ', { width: cols[ci].w - 12 }));
      text(v, xs[ci] + 6, iy, cols[ci].w - 12, { align: ci === 4 ? 'left' : 'center' });
    }
    iy += h + 14;
  });
  y = bodyBottom;
  for (let i = 1; i < xs.length; i++) line(xs[i], tableTop, xs[i], y, 0.6);
  line(L, y, R, y);

  // ---- Comment ----
  text('COMMENT (If Any):', L + 10, y + 8, 160, { bold: true, size: 10 });
  if (pr.comment) {
    doc.font('Helvetica').fontSize(9).fillColor(INK).text(pr.comment, L + 10, y + 24, { width: W - 20, height: commentH - 30, ellipsis: true });
  }
  y += commentH;
  line(L, y, R, y);

  // ---- Signatures ----
  const half = L + W * 0.54;
  line(half, y, half, y + signH);
  text('Project Manager Signature', L, y + signH - 18, half - L, { size: 9, align: 'center' });
  text('Site Engineer Signature', half, y + signH - 18, R - half, { size: 9, align: 'center' });
  y += signH;

  // Outer frame
  doc.rect(L, top, W, y - top).strokeColor(INK).lineWidth(1.2).stroke();

  doc.page.margins.bottom = 0;
  doc.font('Helvetica').fontSize(7).fillColor('#9ca3af').text(pr.footer, L, y + 8, { width: W, align: 'center', lineBreak: false });

  doc.end();
  return done;
}
