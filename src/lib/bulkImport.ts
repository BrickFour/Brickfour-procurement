/**
 * Bulk upload of materials and vendors (Excel .xlsx or .csv).
 *
 * Shared by the server (to build the downloadable templates / sample files) and the browser (to validate an
 * uploaded sheet and build the import plan). Pure TypeScript: no DOM and no Node APIs.
 *
 * Format rules (also written into the template's "Instructions" sheet):
 *  - Materials are uploaded per site: the site is chosen in the upload window, so the file has no site column.
 *  - Vendors pick what they can supply from dropdowns that list the uploaded materials ("Material List" sheet),
 *    so spelling mistakes cannot happen. Typed values are still accepted and matched (spelling-tolerant, then AI).
 *  - Header names are matched loosely (case, spaces, "*" and punctuation are ignored; common synonyms work).
 *  - Re-uploading is safe: an existing material (same site + name) or vendor (same email, else same name)
 *    is updated instead of duplicated. Up to BULK_MAX_ROWS rows per file.
 */
import type { Material, Project, Vendor, InventoryTransaction, ProjectRequirement, VendorQuotation, BillType } from '../types';
import { STANDARD_MATERIAL_GROUPS, formatMaterialCode, resolveMaterialCode, resolveMaterialGroup } from './materialCodes.js';
import { MSME_CATEGORIES, normaliseVendorRegistration, validateVendorRegistration } from './vendorValidation.js';
import { MATERIAL_CATEGORIES as MASTER_CATEGORIES, MATERIAL_MASTER, masterMaterial, categoryByCode, categoryByName } from './materialCatalog.js';

export const BULK_MAX_ROWS = 2000;
/** Upload size limit (the live server accepts requests up to ~4.5 MB; base64 adds a third). */
export const BULK_MAX_FILE_BYTES = 3 * 1024 * 1024;
/** Number of "Materials Can Supply" dropdown columns in the vendor template */
export const VENDOR_SUPPLY_COLUMNS = 3;

export type BulkKind = 'materials' | 'vendors';

export interface BulkColumn {
  key: string;
  header: string;
  required?: boolean;
  /** Must be filled for a new record (older files without the column can still update existing records) */
  requiredForNew?: boolean;
  aliases: string[];
  note: string;
  width: number;
}

export const MATERIAL_CATEGORIES = ['Structural', 'Finishing', 'Masonry', 'Plumbing', 'Electrical', 'Others'] as const;
export const COMMON_UNITS = ['Bags', 'Tons', 'Kg', 'Brass', 'Cu M', 'Pieces', 'Nos', 'Liters', 'Boxes', 'Sq Ft', 'Sq M', 'Meters', 'Rmt', 'Sets', 'Rolls'];
export const GST_RATE_OPTIONS = [0, 5, 12, 18, 28];
export const VENDOR_STATUSES: Vendor['status'][] = ['Approved', 'Verified', 'Preferred', 'Under Review'];

export const MATERIAL_COLUMNS: BulkColumn[] = [
  { key: 'name', header: 'Material Name *', required: true, aliases: ['material', 'material name', 'item', 'item name', 'description', 'material description', 'resource'], note: 'Name shown everywhere in the app. The same name on the same site updates the existing material.', width: 34 },
  { key: 'code', header: 'Material Code', aliases: ['code', 'material code', 'item code', 'erp code', 'group code'], note: '3-digit code (see "Material Codes" sheet). Leave blank to detect it from the name. Vendors are matched to materials through this code.', width: 15 },
  { key: 'category', header: 'Category', aliases: ['category', 'material category', 'type'], note: `One of: ${MATERIAL_CATEGORIES.join(', ')}. Blank = taken from the material code.`, width: 14 },
  { key: 'unit', header: 'Unit *', required: true, aliases: ['unit', 'uom', 'unit of measure', 'unit of measurement', 'units'], note: `Unit of measurement, e.g. ${COMMON_UNITS.slice(0, 8).join(', ')}.`, width: 10 },
  { key: 'stock', header: 'Current Stock', aliases: ['stock', 'current stock', 'opening stock', 'quantity', 'qty', 'balance', 'stock qty', 'available stock'], note: 'Quantity on site now (opening stock). Number, default 0.', width: 14 },
  { key: 'minStock', header: 'Minimum Stock Level *', required: true, aliases: ['min stock', 'minimum stock', 'minimum stock level', 'min level', 'reorder level', 'safety stock', 'min threshold', 'threshold'], note: 'Low-stock alert level (number). Below this the material is flagged as Low Stock.', width: 20 },
  { key: 'rate', header: 'Unit Rate (Rs, excl. GST)', aliases: ['rate', 'unit rate', 'unit cost', 'cost', 'price', 'rate rs', 'unit price', 'purchase rate', 'unit rate rs excl gst'], note: 'Last purchase rate per unit, before GST. Used for stock value and estimation cost.', width: 20 },
  { key: 'billType', header: 'Bill Type (GST/URD)', aliases: ['bill type', 'gst urd', 'bill type gst urd', 'tax type'], note: 'GST for registered suppliers, URD for unregistered. Default GST.', width: 16 },
  { key: 'gstRate', header: 'GST Rate %', aliases: ['gst', 'gst rate', 'gst %', 'gst rate %', 'tax rate', 'gst percent'], note: `One of ${GST_RATE_OPTIONS.join(', ')}. Default 18 (0 for URD).`, width: 11 },
];

const supplyColumns: BulkColumn[] = Array.from({ length: VENDOR_SUPPLY_COLUMNS }, (_, i) =>
  i === 0
    ? {
        key: 'materials',
        header: 'Materials Can Supply',
        aliases: ['materials can supply', 'materials can supply *', 'can supply', 'materials supplied', 'materials', 'items supplied', 'products', 'supplies', 'material codes', 'material supplied'],
        note: 'Optional: specific materials (pick from the "Material List" sheet, e.g. "OPC Cement (CIV-0005)") when the vendor supplies only some items of a category. Type several separated by commas.',
        width: 36,
      }
    : {
        key: `materials${i + 1}`,
        header: `Materials Can Supply ${i + 1}`,
        aliases: [`materials can supply ${i + 1}`, `can supply ${i + 1}`, `material ${i + 1}`],
        note: 'Optional: another material this vendor can supply (pick from the dropdown).',
        width: 30,
      }
);

/**
 * Vendor template in the client's "Supplier Database" layout (Supplier ID, Supplier / Company Name, Contact Person,
 * Mobile No., Email ID, Material Category, Address, City, GSTIN, Payment Terms, Remarks) plus the details PRAVAH needs
 * for every new vendor (PAN, bank details, MSME). Older templates (Vendor Name, Email, Phone, ...) are still read.
 */
export const VENDOR_COLUMNS: BulkColumn[] = [
  { key: 'supplierId', header: 'Supplier ID', aliases: ['supplier id', 'vendor id', 'supplier code', 'vendor code'], note: 'Optional: your own supplier number, e.g. SUP-001.', width: 12 },
  { key: 'name', header: 'Supplier / Company Name *', required: true, aliases: ['supplier company name', 'vendor', 'vendor name', 'supplier', 'supplier name', 'company', 'company name', 'firm', 'firm name', 'name'], note: 'Company / firm name.', width: 32 },
  { key: 'contact', header: 'Contact Person', aliases: ['contact', 'contact person', 'contact name', 'person'], note: 'Optional.', width: 20 },
  { key: 'phone', header: 'Mobile No.', aliases: ['mobile no', 'phone', 'mobile', 'phone number', 'mobile number', 'contact number', 'contact no'], note: 'Optional.', width: 16 },
  { key: 'email', header: 'Email ID *', required: true, aliases: ['email id', 'email', 'e mail', 'mail', 'email address'], note: 'RFQ emails and quote links are sent here. The same email updates the existing vendor.', width: 30 },
  {
    key: 'materialCategory',
    header: 'Material Category *',
    aliases: ['material category', 'material categories', 'category', 'categories', 'main category'],
    note: 'Main material category the vendor supplies (dropdown), e.g. "Civil Construction Materials". Several can be typed separated by commas. Needed unless specific materials are given under Materials Can Supply.',
    width: 34,
  },
  ...supplyColumns,
  { key: 'address', header: 'Address', aliases: ['address', 'location', 'office address', 'registered address'], note: 'Optional.', width: 30 },
  { key: 'city', header: 'City', aliases: ['city', 'town'], note: 'Optional.', width: 14 },
  { key: 'gstin', header: 'GSTIN *', requiredForNew: true, aliases: ['gstin', 'gstin number', 'gst no', 'gst number', 'gst'], note: 'Required for new vendors. 15-character GSTIN, e.g. 27AABCS1234A1Z5.', width: 18 },
  { key: 'pan', header: 'PAN *', requiredForNew: true, aliases: ['pan', 'pan no', 'pan number', 'pan card', 'pan card number'], note: 'Required for new vendors. 10-character PAN, e.g. AABCS1234A (must match the GSTIN).', width: 14 },
  { key: 'accountName', header: 'Bank Account Holder *', requiredForNew: true, aliases: ['bank account holder', 'account holder', 'account holder name', 'account name', 'beneficiary name'], note: 'Required for new vendors. Name on the bank account.', width: 26 },
  { key: 'accountNumber', header: 'Bank Account Number *', requiredForNew: true, aliases: ['bank account number', 'account number', 'account no', 'bank account no', 'a c no'], note: 'Required for new vendors. 9-18 digits (format the cell as Text so Excel keeps all digits).', width: 22 },
  { key: 'ifsc', header: 'IFSC *', requiredForNew: true, aliases: ['ifsc', 'ifsc code', 'bank ifsc'], note: 'Required for new vendors. 11 characters, e.g. HDFC0001234.', width: 14 },
  { key: 'bankName', header: 'Bank Name *', requiredForNew: true, aliases: ['bank name', 'bank'], note: 'Required for new vendors.', width: 20 },
  { key: 'branch', header: 'Bank Branch', aliases: ['bank branch', 'branch'], note: 'Optional.', width: 18 },
  { key: 'msme', header: 'MSME Registered *', requiredForNew: true, aliases: ['msme registered', 'msme', 'msme status', 'is msme'], note: 'Required for new vendors: Yes or No.', width: 16 },
  { key: 'udyamNumber', header: 'Udyam Number', aliases: ['udyam number', 'udyam', 'udyam registration number', 'msme number', 'msme registration number'], note: 'Required when MSME Registered is Yes, e.g. UDYAM-MH-26-0012345.', width: 22 },
  { key: 'msmeCategory', header: 'MSME Category', aliases: ['msme category', 'msme type', 'enterprise type'], note: 'Required when MSME Registered is Yes: Micro, Small or Medium.', width: 15 },
  { key: 'terms', header: 'Payment Terms', aliases: ['payment terms', 'credit period', 'credit', 'terms', 'payment'], note: 'e.g. 15 Days, 30 Days, 45 Days, Advance. Default 30 Days.', width: 16 },
  { key: 'remarks', header: 'Remarks', aliases: ['remarks', 'remark', 'notes', 'comments'], note: 'Optional.', width: 24 },
  { key: 'leadDays', header: 'Lead Time (Days)', aliases: ['lead time', 'lead days', 'lead time days', 'delivery days', 'lead'], note: 'Usual delivery time in days. Default 3.', width: 15 },
  { key: 'rating', header: 'Rating (0-5)', aliases: ['rating', 'score', 'vendor rating'], note: 'Default 4.0.', width: 12 },
  { key: 'status', header: 'Status', aliases: ['status', 'vendor status', 'approval status'], note: `One of: ${VENDOR_STATUSES.join(', ')}. Default Approved.`, width: 14 },
];

export const columnsFor = (kind: BulkKind) => (kind === 'materials' ? MATERIAL_COLUMNS : VENDOR_COLUMNS);

/** "Unit Rate (Rs, excl. GST) *" -> "unit rate rs excl gst" */
export function normalizeHeader(h: string): string {
  return String(h || '')
    .toLowerCase()
    .replace(/[*()[\]/\\.,:%_\-–#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parsed sheet as returned by /api/bulk/parse: headers as written and each row as header -> text. */
export interface ParsedSheet {
  headers: string[];
  rows: { rowNumber: number; values: Record<string, string> }[];
}

/** Maps a sheet's headers to template column keys. */
export function mapColumns(kind: BulkKind, headers: string[]) {
  const cols = columnsFor(kind);
  const mapping: Record<string, string> = {}; // column key -> sheet header
  for (const header of headers) {
    const n = normalizeHeader(header);
    if (!n) continue;
    const col =
      cols.find((c) => normalizeHeader(c.header) === n && !mapping[c.key]) ||
      cols.find((c) => !mapping[c.key] && c.aliases.some((a) => normalizeHeader(a) === n));
    if (col) mapping[col.key] = header;
  }
  const missing = cols.filter((c) => c.required && !mapping[c.key]).map((c) => c.header.replace(' *', ''));
  return { mapping, missing };
}

export interface RowIssue {
  rowNumber: number;
  message: string;
}

const num = (raw: string | undefined): number | null => {
  const t = String(raw ?? '').replace(/[,₹\s]|rs\.?/gi, '').trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};
const clean = (s: string | undefined, max = 200) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const nameKey = (s: string) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const round2 = (n: number) => Math.round(n * 100) / 100;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ------------------------------------------------------------------ */
/* Sample (demo) data detection                                        */
/* ------------------------------------------------------------------ */

/**
 * Sample materials that can be removed safely: bundled demo records (of one site when projectId is given)
 * with no real activity (no stock movement other than the bundled demo movements).
 */
export function findRemovableSampleMaterials(
  materials: Material[],
  transactions: InventoryTransaction[],
  sampleMaterialIds: Set<string>,
  sampleTransactionIds: Set<string>,
  projectId?: string
) {
  const usedByRealActivity = new Set(
    transactions.filter((t) => !sampleTransactionIds.has(t.id)).map((t) => t.materialId)
  );
  const inScope = materials.filter((m) => sampleMaterialIds.has(m.id) && (!projectId || m.projectId === projectId));
  const removable = inScope.filter((m) => !usedByRealActivity.has(m.id));
  const removableIds = new Set(removable.map((m) => m.id));
  const transactionIds = transactions.filter((t) => removableIds.has(t.materialId)).map((t) => t.id);
  const keptSamples = inScope.filter((m) => usedByRealActivity.has(m.id));
  return { removable, transactionIds, keptSamples };
}

/** Sample vendors that can be removed safely: demo vendors never invited to, quoting on or awarded an RFQ. */
export function findRemovableSampleVendors(
  vendors: Vendor[],
  prs: ProjectRequirement[],
  quotes: VendorQuotation[],
  sampleVendorIds: Set<string>
) {
  const inUse = new Set<string>();
  for (const pr of prs) {
    (pr.invitedVendorIds || []).forEach((id) => inUse.add(id));
    if (pr.selectedVendorId) inUse.add(pr.selectedVendorId);
  }
  quotes.forEach((q) => inUse.add(q.vendorId));
  const removable = vendors.filter((v) => sampleVendorIds.has(v.id) && !inUse.has(v.id));
  const keptSamples = vendors.filter((v) => sampleVendorIds.has(v.id) && inUse.has(v.id));
  return { removable, keptSamples };
}

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */

export interface MaterialImportPlan {
  add: Material[];
  update: Material[];
  removeMaterialIds: string[];
  removeTransactionIds: string[];
  errors: RowIssue[];
  warnings: RowIssue[];
  totalRows: number;
}

const randomId = () => Math.random().toString(36).slice(2, 8);

export function buildMaterialImportPlan(
  sheet: ParsedSheet,
  ctx: {
    project: Project;
    materials: Material[];
    transactions: InventoryTransaction[];
    sampleMaterialIds: Set<string>;
    sampleTransactionIds: Set<string>;
    removeSamples: boolean;
    today: string;
  }
): MaterialImportPlan & { missingColumns: string[] } {
  const { mapping, missing } = mapColumns('materials', sheet.headers);
  const plan: MaterialImportPlan & { missingColumns: string[] } = {
    add: [], update: [], removeMaterialIds: [], removeTransactionIds: [], errors: [], warnings: [], totalRows: 0, missingColumns: missing,
  };
  if (missing.length) return plan;
  const project = ctx.project;
  const get = (row: Record<string, string>, key: string) => (mapping[key] ? row[mapping[key]] : '');

  const removal = ctx.removeSamples
    ? findRemovableSampleMaterials(ctx.materials, ctx.transactions, ctx.sampleMaterialIds, ctx.sampleTransactionIds, project.id)
    : { removable: [], transactionIds: [] as string[] };
  const removedIds = new Set(removal.removable.map((m) => m.id));

  // Existing materials of this site that stay, by name
  const existing = new Map<string, Material>();
  ctx.materials.filter((m) => m.projectId === project.id && !removedIds.has(m.id)).forEach((m) => existing.set(nameKey(m.name), m));
  const seenInFile = new Map<string, number>();
  const updatedById = new Map<string, Material>();

  for (const { rowNumber, values } of sheet.rows) {
    const name = clean(get(values, 'name'), 120);
    if (!name && Object.values(values).every((v) => !String(v || '').trim())) continue;
    plan.totalRows++;

    const rowErrors: string[] = [];
    if (!name) rowErrors.push('Material Name is empty');
    const unit = clean(get(values, 'unit'), 30);
    if (!unit) rowErrors.push('Unit is empty');

    const stock = num(get(values, 'stock'));
    const minStock = num(get(values, 'minStock'));
    const rate = num(get(values, 'rate'));
    const gstRaw = num(get(values, 'gstRate'));
    if (Number.isNaN(stock) || (stock ?? 0) < 0) rowErrors.push('Current Stock must be a number of 0 or more');
    if (minStock === null) rowErrors.push('Minimum Stock Level is empty');
    else if (Number.isNaN(minStock) || minStock < 0) rowErrors.push('Minimum Stock Level must be a number of 0 or more');
    if (Number.isNaN(rate) || (rate ?? 0) < 0) rowErrors.push('Unit Rate must be a number of 0 or more');
    if (Number.isNaN(gstRaw)) rowErrors.push('GST Rate must be a number');

    if (rowErrors.length) {
      plan.errors.push({ rowNumber, message: rowErrors.join('; ') });
      continue;
    }

    const key = nameKey(name);
    if (seenInFile.has(key)) {
      plan.warnings.push({ rowNumber, message: `Same material as row ${seenInFile.get(key)} - the later row is used` });
    }
    seenInFile.set(key, rowNumber);

    const codeRaw = clean(get(values, 'code'), 12).replace(/^#/, '');
    const categoryRaw = clean(get(values, 'category'), 30);
    const code = codeRaw ? formatMaterialCode(codeRaw) : resolveMaterialCode({ name, category: categoryRaw as any });
    const std = STANDARD_MATERIAL_GROUPS.find((g) => g.code === code);
    const category =
      (MATERIAL_CATEGORIES.find((c) => c.toLowerCase() === categoryRaw.toLowerCase()) as string) ||
      (categoryRaw ? categoryRaw : std?.category || 'Others');
    if (categoryRaw && !MATERIAL_CATEGORIES.some((c) => c.toLowerCase() === categoryRaw.toLowerCase())) {
      plan.warnings.push({ rowNumber, message: `Category "${categoryRaw}" is not a standard one - kept as a custom category` });
    }

    const billRaw = clean(get(values, 'billType'), 10).toUpperCase();
    const billType: BillType = billRaw === 'URD' ? 'URD' : 'GST';
    let gstRate = billType === 'URD' ? 0 : gstRaw ?? 18;
    if (billType === 'GST' && !GST_RATE_OPTIONS.includes(gstRate)) {
      const nearest = GST_RATE_OPTIONS.reduce((b, o) => (Math.abs(o - gstRate) < Math.abs(b - gstRate) ? o : b), 18);
      plan.warnings.push({ rowNumber, message: `GST Rate ${gstRate}% is not standard - ${nearest}% used` });
      gstRate = nearest;
    }

    const qty = round2(stock ?? 0);
    const unitCost = round2(rate ?? 0);
    const baseAmount = round2(qty * unitCost);
    const gstAmount = round2((baseAmount * gstRate) / 100);
    const fields: Partial<Material> = {
      name,
      category: category as Material['category'],
      unit,
      currentStock: qty,
      minThreshold: round2(minStock ?? 0),
      unitCost,
      totalPrice: round2(baseAmount + gstAmount),
      baseAmount,
      gstAmount,
      gstRate,
      billType,
      materialCode: code,
      materialGroup: resolveMaterialGroup(code, { category: category as any, materialGroup: std?.name }),
    };

    const existingMat = existing.get(key);
    const current = (existingMat && updatedById.get(existingMat.id)) || existingMat;
    if (current) {
      updatedById.set(current.id, { ...current, ...fields } as Material);
    } else {
      const addIdx = plan.add.findIndex((m) => nameKey(m.name) === key);
      const id = addIdx >= 0 ? plan.add[addIdx].id : `mat-${project.id}-${Date.now().toString(36)}-${randomId()}`;
      const material: Material = {
        id,
        projectId: project.id,
        ...(fields as Omit<Material, 'id' | 'projectId'>),
        billNumber: 'OPENING-STOCK',
        rateHistory:
          qty > 0 && unitCost > 0
            ? [{ id: `rh-open-${id}`, date: ctx.today, rate: unitCost, quantity: qty, totalPrice: round2(baseAmount + gstAmount), baseAmount, gstAmount, gstRate, billType, notes: 'Opening stock (bulk upload)' }]
            : [],
      };
      if (addIdx >= 0) plan.add[addIdx] = material;
      else plan.add.push(material);
    }
  }

  plan.update = [...updatedById.values()];
  plan.removeMaterialIds = [...removedIds];
  plan.removeTransactionIds = removal.transactionIds;
  if (plan.totalRows > BULK_MAX_ROWS) {
    plan.errors.unshift({ rowNumber: 0, message: `The file has ${plan.totalRows} rows; the limit is ${BULK_MAX_ROWS} per upload. Split it into smaller files.` });
  }
  return plan;
}

/* ------------------------------------------------------------------ */
/* Material list for the vendor template's dropdowns                   */
/* ------------------------------------------------------------------ */

export interface SupplyOption {
  /** Exactly what appears in the dropdown */
  label: string;
  code: string;
}

/** "All Civil Construction Materials (CIV)"; older 3-digit groups: "All Cement & Binding Materials (#001)" */
export const groupOptionLabel = (code: string, name: string) => (/^\d+$/.test(code) ? `All ${name} (#${code})` : `All ${name} (${code})`);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Reads the "Material Category" cell: category names ("Civil Construction Materials"), codes ("CIV") or the
 * dropdown labels ("All Civil Construction Materials (CIV)"), several separated by commas.
 * Full names are found first because one category name contains a comma.
 */
export function matchMaterialCategories(text: string): { codes: string[]; unmatched: string[] } {
  const codes = new Set<string>();
  let rest = String(text || '');
  for (const c of [...MASTER_CATEGORIES].sort((a, b) => b.name.length - a.name.length)) {
    const re = new RegExp(escapeRe(c.name), 'i');
    if (re.test(rest)) {
      codes.add(c.code);
      rest = rest.replace(re, ' ');
    }
  }
  const unmatched: string[] = [];
  for (const piece of rest.split(/[,;|\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const n = nameKey(piece).replace(/^all\b\s*/, '').trim();
    if (!n || /^(and|&)$/.test(n)) continue;
    const code = [...piece.matchAll(/\b([A-Za-z]{3})\b/g)].map((m) => m[1].toUpperCase()).find((c) => MASTER_CATEGORIES.some((x) => x.code === c));
    if (code) { codes.add(code); continue; }
    // Short forms, e.g. "Civil", "Plumbing", "HVAC", "Lift", "Kitchen"
    const hit =
      MASTER_CATEGORIES.find((c) => n.length >= 4 && nameKey(c.name).includes(n)) ||
      MASTER_CATEGORIES.find((c) => nameKey(c.name).split(/[^a-z]+/).some((w) => w.length >= 4 && n.split(/\s+/).includes(w)));
    if (hit) codes.add(hit.code);
    else unmatched.push(piece);
  }
  return { codes: [...codes].sort(), unmatched };
}

/**
 * Dropdown entries for "Materials Can Supply": one "All <category>" entry per main category, every material of the
 * client's material master ("OPC Cement (CIV-0005)"), and any other material added by hand on a site.
 */
export function buildSupplyOptions(materials: Pick<Material, 'name' | 'materialCode' | 'category' | 'materialGroup'>[]): SupplyOption[] {
  const groups = MASTER_CATEGORIES.map((c) => ({ label: groupOptionLabel(c.code, c.name), code: c.code }));
  const items = MATERIAL_MASTER.map((m) => ({ label: `${m.name} (${m.code})`, code: m.code }));
  const known = new Set(MATERIAL_MASTER.map((m) => m.code));
  const extra = new Map<string, SupplyOption>();
  for (const m of materials) {
    const code = resolveMaterialCode(m);
    if (known.has(code)) continue;
    const label = `${clean(m.name, 110)} (${/^\d+$/.test(code) ? `#${code}` : code})`;
    if (!extra.has(nameKey(label))) extra.set(nameKey(label), { label, code });
  }
  return [...groups, ...items, ...[...extra.values()].sort((a, b) => a.label.localeCompare(b.label))];
}

/* ------------------------------------------------------------------ */
/* Vendors                                                             */
/* ------------------------------------------------------------------ */

/** Edit distance (for spelling mistakes such as "Cemnt" or "TMT Stel") */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

const allowedTypos = (len: number) => (len >= 8 ? 2 : len >= 5 ? 1 : 0);

/**
 * Turns supply entries (dropdown labels or typed text like "Cement, TMT Steel; 011") into material codes.
 * Order: dropdown label / "(#001)" -> 3-digit code -> exact material or group name -> group keywords ->
 * material name containment -> spelling-tolerant match -> AI suggestions (aiMatches, computed on the server).
 */
export function matchSuppliedMaterials(text: string, materials: Material[], aiMatches: Record<string, string> = {}) {
  const items = String(text || '')
    .split(/[,;\n|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const codes = new Set<string>();
  const matched: { item: string; code: string; label: string; how: 'list' | 'exact' | 'fuzzy' | 'ai' }[] = [];
  const unmatched: string[] = [];
  // The client's material master first, then materials added by hand on the sites
  const catalogue = [
    ...MATERIAL_MASTER.map((m) => ({ n: nameKey(m.name), code: m.code, group: m.subCategory || m.category })),
    ...materials.map((m) => ({ n: nameKey(m.name), code: resolveMaterialCode(m), group: m.materialGroup || '' })),
  ];

  for (const item of items) {
    const n = nameKey(item);
    let code: string | undefined;
    let how: 'list' | 'exact' | 'fuzzy' | 'ai' = 'exact';
    // Dropdown labels / codes: "OPC Cement (CIV-0005)", "All Civil ... (CIV)", "CIV-0005", "(#001)", "001"
    const tagged =
      item.match(/\(\s*#?\s*([A-Za-z]{3}(?:-\d{4})?)\s*\)\s*$/) || item.match(/^([A-Za-z]{3}-\d{4})$/) || item.match(/\(#\s*(\d{1,3})\)\s*$/) || item.match(/^#\s*(\d{1,3})\b/);
    if (tagged) {
      const t = tagged[1].toUpperCase();
      if (/^\d+$/.test(t)) code = formatMaterialCode(t);
      else if (masterMaterial(t) || MASTER_CATEGORIES.some((c) => c.code === t)) code = t;
      if (code) how = 'list';
    }
    if (!code && /^\d{1,3}$/.test(item)) code = formatMaterialCode(item);
    if (!code) code = categoryByName(item.replace(/^all\s+/i, ''))?.code;
    if (!code) code = catalogue.find((c) => c.n === n)?.code;
    if (!code) code = catalogue.find((c) => c.n.includes(n) && n.length >= 4)?.code || catalogue.find((c) => n.includes(c.n) && c.n.length >= 4)?.code;
    if (!code) {
      // Spelling mistakes: compare each typed word with the material names (client's material master first)
      // and prefer the closest name ("Cemnt" -> "Cement", not "PCC (Plain Cement Concrete)")
      const words = n.split(/\s+/).filter((w) => w.length >= 4);
      let best: { code: string; size: number } | undefined;
      for (const w of words) {
        const tol = allowedTypos(w.length);
        if (!tol) continue;
        for (const c of catalogue) {
          const cws = c.n.split(/[^a-z0-9]+/).filter(Boolean);
          if (cws.some((cw) => cw.length >= 4 && editDistance(w, cw, tol) <= tol) && (!best || cws.length < best.size)) best = { code: c.code, size: cws.length };
        }
        if (best) break;
      }
      if (best) { code = best.code; how = 'fuzzy'; }
    }
    if (!code && aiMatches[n]) { code = formatMaterialCode(aiMatches[n]); how = 'ai'; }
    if (code) {
      codes.add(code);
      const label =
        masterMaterial(code)?.name ||
        categoryByCode(code)?.name ||
        STANDARD_MATERIAL_GROUPS.find((g) => g.code === code)?.name ||
        catalogue.find((c) => c.code === code)?.group ||
        `Code ${code}`;
      matched.push({ item, code, label, how });
    } else {
      unmatched.push(item);
    }
  }
  return { codes: [...codes].sort(), matched, unmatched };
}

const supplyText = (get: (key: string) => string) =>
  [get('materials'), ...Array.from({ length: VENDOR_SUPPLY_COLUMNS - 1 }, (_, i) => get(`materials${i + 2}`))]
    .map((s) => clean(s, 500))
    .filter(Boolean)
    .join(', ');

/** Typed supply entries that the rules cannot match (sent to the AI matcher). */
export function collectUnmatchedSupplyItems(sheet: ParsedSheet, materials: Material[]): string[] {
  const { mapping, missing } = mapColumns('vendors', sheet.headers);
  if (missing.length) return [];
  const out = new Set<string>();
  for (const { values } of sheet.rows) {
    const text = supplyText((key) => (mapping[key] ? values[mapping[key]] : ''));
    matchSuppliedMaterials(text, materials).unmatched.forEach((u) => out.add(u));
  }
  return [...out].slice(0, 200);
}

export interface VendorImportPlan {
  add: Vendor[];
  update: Vendor[];
  removeVendorIds: string[];
  errors: RowIssue[];
  warnings: RowIssue[];
  totalRows: number;
  /** Number of vendors that will supply each material code after the import */
  coverage: Record<string, number>;
}

export function buildVendorImportPlan(
  sheet: ParsedSheet,
  ctx: {
    vendors: Vendor[];
    materials: Material[];
    prs: ProjectRequirement[];
    quotes: VendorQuotation[];
    sampleVendorIds: Set<string>;
    removeSamples: boolean;
    aiMatches?: Record<string, string>;
  }
): VendorImportPlan & { missingColumns: string[] } {
  const { mapping, missing } = mapColumns('vendors', sheet.headers);
  const plan: VendorImportPlan & { missingColumns: string[] } = {
    add: [], update: [], removeVendorIds: [], errors: [], warnings: [], totalRows: 0, coverage: {}, missingColumns: missing,
  };
  if (missing.length) return plan;

  const removal = ctx.removeSamples
    ? findRemovableSampleVendors(ctx.vendors, ctx.prs, ctx.quotes, ctx.sampleVendorIds)
    : { removable: [] };
  const removedIds = new Set(removal.removable.map((v) => v.id));
  const remaining = ctx.vendors.filter((v) => !removedIds.has(v.id));
  const byEmail = new Map(remaining.filter((v) => v.email).map((v) => [v.email.toLowerCase(), v]));
  const byName = new Map(remaining.map((v) => [nameKey(v.name), v]));
  const updatedById = new Map<string, Vendor>();
  const addedByEmail = new Map<string, Vendor>();

  for (const { rowNumber, values } of sheet.rows) {
    const get = (key: string) => (mapping[key] ? values[mapping[key]] : '');
    const name = clean(get('name'), 120);
    const email = clean(get('email'), 120).toLowerCase();
    const materialsText = supplyText(get);
    const categoryText = clean(get('materialCategory'), 500);
    if (!name && !email && !materialsText && !categoryText && Object.values(values).every((v) => !String(v || '').trim())) continue;
    plan.totalRows++;

    const rowErrors: string[] = [];
    if (!name) rowErrors.push('Supplier / Company Name is empty');
    if (!email) rowErrors.push('Email ID is empty');
    else if (!EMAIL_RE.test(email)) rowErrors.push(`Email "${email}" is not valid`);
    // What the vendor supplies: whole categories ("Civil Construction Materials" -> CIV) and / or specific materials
    const cats = matchMaterialCategories(categoryText);
    if (cats.unmatched.length) rowErrors.push(`Material Category "${cats.unmatched.join(', ')}" is not one of the categories (pick from the dropdown)`);
    const supplied = matchSuppliedMaterials(materialsText, ctx.materials, ctx.aiMatches);
    if (!categoryText && !materialsText) rowErrors.push('Material Category is empty');
    else if (materialsText && !supplied.codes.length && !cats.codes.length) rowErrors.push(`"${materialsText}" could not be matched to any material - pick from the dropdown`);
    const lead = num(get('leadDays'));
    const rating = num(get('rating'));
    if (Number.isNaN(lead) || (lead ?? 0) < 0) rowErrors.push('Lead Time must be a number of days');
    if (Number.isNaN(rating) || (rating ?? 0) < 0 || (rating ?? 0) > 5) rowErrors.push('Rating must be between 0 and 5');

    // GSTIN, PAN, bank details and MSME: compulsory for a new vendor; for a registered vendor, cells left
    // empty keep the stored details and only the values given are checked
    const regVendor = addedByEmail.get(email) || byEmail.get(email) || byName.get(nameKey(name));
    const prevReg = regVendor ? updatedById.get(regVendor.id) || addedByEmail.get(email) || regVendor : undefined;
    const msmeRaw = clean(get('msme'), 20).toLowerCase();
    const msmeYes = /^(y|yes|true|registered|msme)$/.test(msmeRaw);
    const msmeNo = /^(n|no|false|not registered|non msme|nil|na|n\/a)$/.test(msmeRaw);
    if (msmeRaw && !msmeYes && !msmeNo) rowErrors.push(`MSME Registered must be Yes or No (found "${clean(get('msme'), 20)}")`);
    const catRaw = clean(get('msmeCategory'), 20);
    const category = MSME_CATEGORIES.find((c) => c.toLowerCase() === catRaw.toLowerCase());
    const given = {
      gstin: clean(get('gstin'), 20),
      pan: clean(get('pan'), 20),
      accountName: clean(get('accountName'), 120),
      accountNumber: clean(get('accountNumber'), 30).replace(/^'/, ''),
      ifsc: clean(get('ifsc'), 20),
      bankName: clean(get('bankName'), 120),
      branch: clean(get('branch'), 120),
    };
    const reg = normaliseVendorRegistration({
      gstin: given.gstin || prevReg?.gstin,
      pan: given.pan || prevReg?.pan,
      bank: {
        accountName: given.accountName || prevReg?.bank?.accountName,
        accountNumber: given.accountNumber || prevReg?.bank?.accountNumber,
        ifsc: given.ifsc || prevReg?.bank?.ifsc,
        bankName: given.bankName || prevReg?.bank?.bankName,
        branch: given.branch || prevReg?.bank?.branch,
      },
      msme: msmeYes || msmeNo
        ? { registered: msmeYes, ...(msmeYes ? { udyamNumber: clean(get('udyamNumber'), 30) || prevReg?.msme?.udyamNumber, category: category || prevReg?.msme?.category } : {}) }
        : prevReg?.msme,
    });
    const regErrors = validateVendorRegistration(reg);
    const givenKeys = new Set<string>([
      ...Object.entries(given).filter(([, v]) => v).map(([k]) => k),
      ...(msmeRaw ? ['msme', 'udyamNumber', 'msmeCategory'] : []),
    ]);
    // pan errors also cover a PAN that does not match a newly given GSTIN
    if (given.gstin) givenKeys.add('pan');
    const shown = Object.entries(regErrors).filter(([k]) => !prevReg || givenKeys.has(k));
    if (shown.length) rowErrors.push(shown.map(([, m]) => String(m).replace(/\.$/, '')).join('; '));

    if (rowErrors.length) {
      plan.errors.push({ rowNumber, message: rowErrors.join('; ') });
      continue;
    }
    if (supplied.unmatched.length) plan.warnings.push({ rowNumber, message: `Not matched (ignored): ${supplied.unmatched.join(', ')}` });
    const corrected = supplied.matched.filter((m) => m.how === 'fuzzy' || m.how === 'ai');
    if (corrected.length) {
      plan.warnings.push({ rowNumber, message: `Spelling corrected${corrected.some((c) => c.how === 'ai') ? ' (AI)' : ''}: ${corrected.map((c) => `"${c.item}" -> ${c.label} (#${c.code})`).join(', ')}` });
    }

    const gstin = reg.gstin;
    const regComplete = Object.keys(regErrors).length === 0;
    const statusRaw = clean(get('status'), 20);
    const status = VENDOR_STATUSES.find((s) => s.toLowerCase() === statusRaw.toLowerCase()) || 'Approved';
    const termsRaw = clean(get('terms'), 40);
    const terms = termsRaw ? (/^\d+$/.test(termsRaw) ? `${termsRaw} Days` : termsRaw) : '30 Days';

    const city = clean(get('city'), 60);
    const street = clean(get('address'), 200);
    const supplierId = clean(get('supplierId'), 30);
    const remarks = clean(get('remarks'), 300);
    const fields: Omit<Vendor, 'id'> = {
      name,
      email,
      contactPerson: clean(get('contact'), 80),
      phone: clean(get('phone'), 30),
      // Address used on POs and RFQs includes the city
      address: [street, city && !street.toLowerCase().includes(city.toLowerCase()) ? city : ''].filter(Boolean).join(', '),
      ...(city ? { city } : {}),
      ...(supplierId ? { supplierId } : {}),
      ...(remarks ? { remarks } : {}),
      gstin,
      rating: rating === null ? 4 : round2(rating),
      suppliedMaterialCodes: [...new Set([...cats.codes, ...supplied.codes])].sort(),
      standardCreditPeriod: terms,
      avgLeadDays: lead === null ? 3 : Math.round(lead),
      status,
      // Registration details: complete set, or (registered vendor) only what it already had
      ...(reg.pan ? { pan: reg.pan } : {}),
      ...(regComplete || reg.bank.accountNumber ? { bank: reg.bank } : {}),
      ...(reg.msme ? { msme: reg.msme } : {}),
    };

    // The same vendor on several rows: merge what they can supply
    const sameInFile = addedByEmail.get(email);
    const existingVendor = byEmail.get(email) || byName.get(nameKey(name));
    const current = sameInFile || (existingVendor && (updatedById.get(existingVendor.id) || existingVendor));
    if (sameInFile) {
      plan.warnings.push({ rowNumber, message: `Same email as an earlier row - materials combined` });
      const merged = { ...sameInFile, ...fields, suppliedMaterialCodes: [...new Set([...sameInFile.suppliedMaterialCodes, ...fields.suppliedMaterialCodes])].sort() };
      addedByEmail.set(email, merged);
      if (updatedById.has(merged.id)) updatedById.set(merged.id, merged);
    } else if (current) {
      const merged: Vendor = {
        ...current,
        ...fields,
        contactPerson: fields.contactPerson || current.contactPerson,
        phone: fields.phone || current.phone,
        address: fields.address || current.address,
        gstin: fields.gstin || current.gstin,
      };
      updatedById.set(current.id, merged);
      addedByEmail.set(email, merged);
    } else {
      const vendor: Vendor = { id: `ven-${Date.now().toString(36)}-${randomId()}`, ...fields };
      addedByEmail.set(email, vendor);
    }
  }

  const existingIds = new Set(ctx.vendors.map((v) => v.id));
  const finalByEmail = [...addedByEmail.values()];
  plan.update = finalByEmail.filter((v) => existingIds.has(v.id));
  plan.add = finalByEmail.filter((v) => !existingIds.has(v.id));
  plan.removeVendorIds = [...removedIds];
  if (plan.totalRows > BULK_MAX_ROWS) {
    plan.errors.unshift({ rowNumber: 0, message: `The file has ${plan.totalRows} rows; the limit is ${BULK_MAX_ROWS} per upload. Split it into smaller files.` });
  }

  // Supplier coverage per material code after the import
  const updatedIds = new Set(plan.update.map((v) => v.id));
  const finalVendors = [...remaining.filter((v) => !updatedIds.has(v.id)), ...plan.update, ...plan.add];
  for (const v of finalVendors) for (const c of v.suppliedMaterialCodes || []) plan.coverage[formatMaterialCode(c)] = (plan.coverage[formatMaterialCode(c)] || 0) + 1;
  return plan;
}

/* ------------------------------------------------------------------ */
/* Sample files (download and try)                                     */
/* ------------------------------------------------------------------ */

/** [name, code, category, unit, stock, minStock, rate, billType, gst] */
export const SAMPLE_MATERIAL_ROWS: (string | number)[][] = [
  ['OPC CEMENT 53 GRADE', '001', 'Structural', 'Bags', 420, 150, 385, 'GST', 28],
  ['PPC CEMENT', '001', 'Structural', 'Bags', 260, 100, 365, 'GST', 28],
  ['WHITE CEMENT', '001', 'Finishing', 'Bags', 40, 15, 880, 'GST', 28],
  ['NON SHRINK GROUT', '001', 'Structural', 'Bags', 55, 20, 650, 'GST', 18],
  ['TMT BAR FE550D 8MM', '002', 'Structural', 'Tons', 6.5, 3, 56500, 'GST', 18],
  ['TMT BAR FE550D 12MM', '002', 'Structural', 'Tons', 9, 4, 57200, 'GST', 18],
  ['TMT BAR FE550D 16MM', '002', 'Structural', 'Tons', 7, 4, 57000, 'GST', 18],
  ['MS ANGLE 50X50X5', '002', 'Structural', 'Tons', 1.2, 0.5, 61000, 'GST', 18],
  ['BINDING WIRE', '002', 'Structural', 'Kg', 180, 60, 78, 'GST', 18],
  ['CRUSH SAND', '003', 'Structural', 'Brass', 12, 6, 5400, 'URD', 0],
  ['PLASTER SAND', '003', 'Structural', 'Brass', 8, 4, 5600, 'URD', 0],
  ['AGGREGATE 20MM', '003', 'Structural', 'Brass', 15, 8, 4700, 'URD', 0],
  ['AGGREGATE 10MM', '003', 'Structural', 'Brass', 10, 6, 4800, 'URD', 0],
  ['AAC BLOCK 600X200X150', '004', 'Masonry', 'Pieces', 3200, 1500, 68, 'GST', 12],
  ['RED CLAY BRICK', '004', 'Masonry', 'Pieces', 8000, 3000, 9, 'URD', 0],
  ['BLOCK ADHESIVE', '004', 'Masonry', 'Bags', 70, 30, 420, 'GST', 18],
  ['SBR LATEX WATERPROOFING', '005', 'Finishing', 'Liters', 120, 50, 230, 'GST', 18],
  ['VITRIFIED TILE 600X600', '006', 'Finishing', 'Boxes', 260, 100, 690, 'GST', 18],
  ['TILE ADHESIVE C2', '006', 'Finishing', 'Bags', 90, 40, 480, 'GST', 18],
  ['GRANITE 18MM', '007', 'Finishing', 'Sq Ft', 900, 300, 185, 'GST', 18],
  ['FLUSH DOOR 32MM', '008', 'Finishing', 'Pieces', 36, 12, 4600, 'GST', 18],
  ['ALUMINIUM SLIDING WINDOW', '009', 'Finishing', 'Pieces', 28, 10, 3900, 'GST', 18],
  ['FR CABLE 2.5 SQMM', '010', 'Electrical', 'Meters', 2500, 800, 28, 'GST', 18],
  ['MODULAR SWITCH 6A', '010', 'Electrical', 'Pieces', 400, 150, 65, 'GST', 18],
  ['CPVC PIPE 1 INCH', '011', 'Plumbing', 'Meters', 600, 200, 96, 'GST', 18],
  ['UPVC FITTINGS SET', '011', 'Plumbing', 'Sets', 120, 40, 240, 'GST', 18],
  ['EXTERIOR EMULSION', '012', 'Finishing', 'Liters', 200, 80, 265, 'GST', 18],
  ['WALL PUTTY', '012', 'Finishing', 'Bags', 110, 40, 720, 'GST', 18],
  ['SAFETY HELMET', '013', 'Others', 'Pieces', 60, 25, 180, 'GST', 18],
  ['SAFETY SIGNAGE BOARD', '013', 'Others', 'Pieces', 25, 10, 750, 'GST', 18],
];

/** Sample vendors whose "Materials Can Supply" entries come from the dropdown list built from the materials. */
export function buildSampleVendorRows(options: SupplyOption[]): string[][] {
  const item = (code: string) => options.find((o) => o.code === code && !o.label.startsWith('All '))?.label || code;
  const category = (code: string) => MASTER_CATEGORIES.find((c) => c.code === code)?.name || code;
  // Example registration details (correct format, not real): PAN taken from the GSTIN, or made up when the row has none
  let n = 0;
  const v = (o: { name: string; contact: string; phone: string; categories: string[]; items?: string[]; gstin?: string; address: string; city: string; terms: string; remarks?: string }) => {
    const i = n++;
    const letter = (k: number) => String.fromCharCode(65 + (k % 26));
    const pan = o.gstin ? o.gstin.slice(2, 12) : `AAB${letter(i + 2)}${letter(i * 7 + 3)}${String(4101 + i * 37).slice(-4)}${letter(i * 3 + 11)}`;
    const msme = i % 3 !== 2;
    const values: Record<string, string> = {
      supplierId: `SUP-${String(i + 1).padStart(3, '0')}`,
      name: o.name,
      contact: o.contact,
      phone: o.phone,
      email: `replace-with-real-email-${i + 1}@example.com`,
      materialCategory: o.categories.map(category).join(', '),
      address: o.address,
      city: o.city,
      gstin: o.gstin || `27${pan}1Z${(i % 9) + 1}`,
      pan,
      accountName: o.name,
      accountNumber: `5010${String(23456789 + i * 1013).padStart(8, '0')}`,
      ifsc: ['HDFC0001234', 'ICIC0000456', 'SBIN0005678', 'UTIB0000789'][i % 4],
      bankName: ['HDFC Bank', 'ICICI Bank', 'State Bank of India', 'Axis Bank'][i % 4],
      branch: o.city,
      msme: msme ? 'Yes' : 'No',
      udyamNumber: msme ? `UDYAM-MH-26-${String(1234567 + i * 11).padStart(7, '0')}` : '',
      msmeCategory: msme ? ['Micro', 'Small', 'Medium'][i % 3] : '',
      terms: o.terms,
      remarks: o.remarks || '',
      leadDays: String(2 + (i % 5)),
      rating: '4',
      status: 'Approved',
    };
    (o.items || []).slice(0, VENDOR_SUPPLY_COLUMNS).forEach((it, k) => (values[k === 0 ? 'materials' : `materials${k + 1}`] = it));
    return VENDOR_COLUMNS.map((c) => values[c.key] ?? '');
  };
  return [
    v({ name: 'Shree Ganesh Cement & Building Materials', contact: 'Rakesh Jain', phone: '+91 98200 11111', categories: ['CIV'], gstin: '27AABCS1234A1Z5', address: 'Shop 4, Market Yard', city: 'Pune', terms: '30 Days', remarks: 'Cement, sand, aggregates, blocks' }),
    v({ name: 'Mahalaxmi Steel Suppliers', contact: 'Sunil Patil', phone: '+91 98200 33333', categories: ['FAB'], items: [item('CIV-0009'), item('CIV-0010')], gstin: '27AABCM5678B1Z2', address: 'Plot 12, Chakan MIDC', city: 'Pune', terms: '45 Days' }),
    v({ name: 'Om Sai Sand & Aggregates', contact: 'Ganpat More', phone: '+91 98200 55555', categories: [], items: [item('CIV-0007'), item('CIV-0008'), item('EXT-0353')], address: 'Wagholi', city: 'Pune', terms: 'Advance', remarks: 'Sand and aggregates only' }),
    v({ name: 'Astral Pipes & Sanitary Stockist', contact: 'Kiran Bhosale', phone: '+91 98201 50505', categories: ['PLB'], address: 'Nigdi', city: 'Pune', terms: '15 Days' }),
    v({ name: 'Polycab Electricals Distributor', contact: 'Deepak Agarwal', phone: '+91 98201 40404', categories: ['ELE', 'ELV'], gstin: '27AABCP7890E1Z4', address: 'Budhwar Peth', city: 'Pune', terms: '30 Days' }),
    v({ name: 'CoolAir HVAC & Fire Systems', contact: 'Meena Shah', phone: '+91 98200 22222', categories: ['MEC'], address: 'Wakad', city: 'Pune', terms: '30 Days' }),
    v({ name: 'Woodcraft Interiors', contact: 'Nitin Deshpande', phone: '+91 98201 20202', categories: ['INT', 'KIT'], address: 'Hadapsar', city: 'Pune', terms: '30 Days' }),
    v({ name: 'Kajaria Tile Gallery', contact: 'Rahul Mehta', phone: '+91 98200 99999', categories: [], items: [item('CIV-0072'), item('CIV-0083'), item('CIV-0084')], gstin: '27AABCK3456D1Z1', address: 'Baner', city: 'Pune', terms: '45 Days' }),
    v({ name: 'Metro Infra Road Materials', contact: 'Anil Kulkarni', phone: '+91 98200 44444', categories: ['EXT'], address: 'Bhosari', city: 'Pune', terms: 'Advance' }),
    v({ name: 'Elevate Lifts Pvt Ltd', contact: 'Sameer Khan', phone: '+91 98201 30303', categories: ['LFT'], address: 'Pimpri', city: 'Pune', terms: '30 Days', remarks: 'Supply, installation and AMC' }),
    v({ name: 'SafeSite Consumables', contact: 'Rohit Nair', phone: '+91 98201 70707', categories: ['CON'], address: 'Swargate', city: 'Pune', terms: 'Advance' }),
    // Typed by hand with spelling mistakes: shows the automatic spelling correction / AI matching
    v({ name: 'Balaji Building Materials', contact: 'Balaji Shinde', phone: '+91 98201 80808', categories: [], items: ['Cemnt, TMT stel bars, River sannd'], address: 'Moshi', city: 'Pune', terms: '30 Days' }),
  ];
}