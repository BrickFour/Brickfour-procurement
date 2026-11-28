/**
 * The client's material master (493 materials in 11 main categories, codes like "CIV-0005").
 * Every new project starts with this list in Procurements (stock 0, no rate yet); site teams then
 * record stock and purchases against it. Vendors are linked to a whole category ("CIV") or to
 * individual materials ("CIV-0005").
 */
import type { Material } from '../types';
import { MATERIAL_CATEGORY_ROWS, MATERIAL_MASTER_ROWS } from './materialCatalog.data.js';

export interface MaterialCategoryInfo {
  code: string; // "CIV"
  name: string; // "Civil Construction Materials"
  count: number;
}

export interface MasterMaterial {
  code: string; // "CIV-0005"
  category: string; // main category
  subCategory: string;
  name: string;
  spec: string;
  unit: string;
  hsn: string;
  brand: string;
  remarks: string;
}

export const MATERIAL_CATEGORIES: MaterialCategoryInfo[] = MATERIAL_CATEGORY_ROWS.map(([code, name, count]) => ({ code, name, count }));

export const MATERIAL_MASTER: MasterMaterial[] = MATERIAL_MASTER_ROWS.map(([code, category, subCategory, name, spec, unit, hsn, brand, remarks]) => ({
  code, category, subCategory, name, spec, unit, hsn, brand, remarks,
}));

const byCode = new Map(MATERIAL_MASTER.map((m) => [m.code, m]));
export const masterMaterial = (code?: string) => (code ? byCode.get(code.trim().toUpperCase()) : undefined);

/** "CIV-0005" -> "CIV"; "CIV" -> "CIV"; "001" -> "" */
export const categoryCodeOf = (code?: string) => {
  const m = String(code || '').trim().toUpperCase().match(/^([A-Z]{3})(?:-\d{4})?$/);
  return m && MATERIAL_CATEGORIES.some((c) => c.code === m[1]) ? m[1] : '';
};
export const categoryByCode = (code?: string) => MATERIAL_CATEGORIES.find((c) => c.code === categoryCodeOf(code));
export const categoryByName = (name?: string) => {
  const n = String(name || '').trim().toLowerCase();
  return MATERIAL_CATEGORIES.find((c) => c.name.toLowerCase() === n || c.code.toLowerCase() === n);
};

/**
 * Does a vendor registered for these codes supply this material?
 * A category code ("CIV") covers every material in it; otherwise the codes must be equal
 * (older 3-digit codes are compared with leading zeros, e.g. "1" = "001").
 */
export function vendorSuppliesCode(vendorCodes: string[] | undefined, materialCode: string): boolean {
  const code = String(materialCode || '').trim().toUpperCase();
  if (!code) return false;
  const cat = categoryCodeOf(code);
  const norm = (c: string) => (/^\d{1,3}$/.test(c) ? c.padStart(3, '0') : c.toUpperCase());
  return (vendorCodes || []).some((raw) => {
    const c = norm(String(raw || '').trim());
    return c === norm(code) || (!!cat && c === cat);
  });
}

/** Readable name of a material or category code */
export function codeLabel(code: string): string {
  const item = masterMaterial(code);
  if (item) return `${item.name} (${item.code})`;
  const cat = MATERIAL_CATEGORIES.find((c) => c.code === String(code).toUpperCase());
  return cat ? `All ${cat.name} (${cat.code})` : `Code ${code}`;
}

/* ---------------- Units ----------------
 * The client's sheet has a Unit column that is still empty. Until it is filled in, the usual purchase
 * unit is suggested from the material name (site teams can still choose another unit when ordering). */
const UNIT_RULES: [RegExp, string][] = [
  // Counted items first, so "Chemical anchors" or "Dewatering pump and pipes" are not litres / metres
  [/\b(anchors|anchor bolts|pumps?|clamps|props|valves|fittings|tanks?|chambers|covers|distribution boards|control panels|alarm panels|patch panels|warning boards|extension boards|brushes|equipment|solvent cement)\b/, 'Nos'],
  [/\b(cement boards)\b/, 'Sq.Ft'],
  [/\b(compound wall)\b/, 'Rmt'],
  [/\b(ready mix concrete|rmc|pcc|plain cement concrete)\b/, 'Cu.M'],
  [/\b(cement|ready-mix plaster|gypsum plaster|wall putty|pop powder|^pop$|tile adhesive|tile grout|epoxy grout|marble adhesive|block jointing mortar|crack filler|screed material|stone dust)\b/, 'Bags'],
  [/\b(sand|aggregate|murrum|murum|soil|rubble|soling stone|gabion stones|gravel|gsb material|wmm material|backfilling|excavat|hard rock|filter media|compost)\b/, 'Brass'],
  [/\b(tmt|reinforcement steel|ms plates|ms angles|ms channels|ms beams|chequered plates|tmt steel)\b/, 'MT'],
  [/\b(binding wire|nails|welding electrodes|welding wire|welding rods|gi binding wire)\b/, 'Kg'],
  [/\b(paint|primer|emulsion|distemper|thinner|polish|oil|chemical|compound|coating|admixture|bitumen|solvent cement|fertilizers|epoxy$|^epoxy\b)/, 'Ltr'],
  [/\b(tiles|granite|marble|kota stone|natural stone|flooring|plywood|boards|laminates|veneer|acrylic sheets|gypsum board|toughened glass|laminated glass|membrane|geotextile|mesh|pavers|interlocking blocks|sheets|panels|louvers|tarpaulin|safety nets|grass|insulation wool|rockwool|glass wool|floor protection)\b/, 'Sq.Ft'],
  [/\b(pipes|cables|wires|conduits|ducts|cable trays|cable trunking|kerb stones|railings|water stoppers|fencing|barbed wire|strip lights|jointing tape|teflon tape|fibre mesh|ceiling channels|ceiling sections|framework|aluminium sections|battens|guide rails|lift cables|cat6|optical fibre|hoses)\b/, 'Rmt'],
];

export function suggestUnit(item: Pick<MasterMaterial, 'name' | 'unit'>): string {
  if (item.unit) return item.unit;
  const n = item.name.toLowerCase();
  for (const [re, unit] of UNIT_RULES) if (re.test(n)) return unit;
  return 'Nos';
}

/** Name shown in Procurements: material name plus its specification / size when the sheet has one */
const displayName = (m: MasterMaterial) => (m.spec ? `${m.name} - ${m.spec}` : m.name);

/** The material list a new project starts with (ids are stable, so adding it twice changes nothing) */
export function buildProjectMaterials(projectId: string): Material[] {
  return MATERIAL_MASTER.map((m) => ({
    id: `mat-${projectId}-${m.code}`,
    projectId,
    name: displayName(m),
    category: m.category,
    unit: suggestUnit(m),
    currentStock: 0,
    minThreshold: 0,
    unitCost: 0,
    materialCode: m.code,
    materialGroup: m.subCategory || m.category,
    ...(m.hsn ? { hsnCode: m.hsn } : {}),
    ...(m.brand ? { preferredBrand: m.brand } : {}),
    ...(m.spec ? { specification: m.spec } : {}),
  }));
}

/**
 * Low stock only when a minimum level has been set (a new material with stock 0 and no minimum is not an alert).
 */
export const isLowStock = (m: Pick<Material, 'currentStock' | 'minThreshold'>) => m.minThreshold > 0 && m.currentStock <= m.minThreshold;
export const isReorderSoon = (m: Pick<Material, 'currentStock' | 'minThreshold'>) =>
  m.minThreshold > 0 && m.currentStock > m.minThreshold && m.currentStock <= m.minThreshold * 2;
