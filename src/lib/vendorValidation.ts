/**
 * Compulsory registration details of a NEW vendor: GSTIN, PAN, bank details and MSME status.
 * Used by the "add a new vendor" form, the bulk vendor upload and the server (so a vendor cannot be
 * registered without them through a direct API request either). Vendors registered before this rule keep working.
 */
import type { Vendor, VendorBankDetails, VendorMsme } from '../types';

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const ACCOUNT_NUMBER_PATTERN = /^[0-9]{9,18}$/;
/** Udyam registration number, e.g. UDYAM-MH-26-0012345 */
export const UDYAM_PATTERN = /^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/;
export const MSME_CATEGORIES = ['Micro', 'Small', 'Medium'] as const;

export type VendorRegistrationErrors = Partial<
  Record<'gstin' | 'pan' | 'accountName' | 'accountNumber' | 'ifsc' | 'bankName' | 'msme' | 'udyamNumber' | 'msmeCategory', string>
>;

const up = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, '').toUpperCase() : '');
const txt = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

/** Cleans what was typed (upper case, no spaces in codes) */
export function normaliseVendorRegistration(v: { gstin?: unknown; pan?: unknown; bank?: Partial<VendorBankDetails> | null; msme?: Partial<VendorMsme> | null }) {
  const bank: VendorBankDetails = {
    accountName: txt(v.bank?.accountName).slice(0, 120),
    accountNumber: up(v.bank?.accountNumber).slice(0, 24),
    ifsc: up(v.bank?.ifsc).slice(0, 11),
    bankName: txt(v.bank?.bankName).slice(0, 120),
    ...(txt(v.bank?.branch) ? { branch: txt(v.bank?.branch).slice(0, 120) } : {}),
  };
  const registered = v.msme?.registered;
  const msme: VendorMsme | undefined =
    registered === true
      ? { registered: true, udyamNumber: up(v.msme?.udyamNumber).slice(0, 19), ...(v.msme?.category ? { category: v.msme.category } : {}) }
      : registered === false
        ? { registered: false }
        : undefined;
  return { gstin: up(v.gstin).slice(0, 15), pan: up(v.pan).slice(0, 10), bank, msme };
}

/** field -> message for every problem (empty object = complete) */
export function validateVendorRegistration(v: { gstin?: unknown; pan?: unknown; bank?: Partial<VendorBankDetails> | null; msme?: Partial<VendorMsme> | null }): VendorRegistrationErrors {
  const n = normaliseVendorRegistration(v);
  const e: VendorRegistrationErrors = {};
  if (!n.gstin) e.gstin = 'GSTIN number is required.';
  else if (!GSTIN_PATTERN.test(n.gstin)) e.gstin = 'Enter a valid 15-character GSTIN (e.g. 27AABCS1234A1Z5).';
  if (!n.pan) e.pan = 'PAN card number is required.';
  else if (!PAN_PATTERN.test(n.pan)) e.pan = 'Enter a valid PAN (e.g. AABCS1234A).';
  else if (!e.gstin && n.gstin.slice(2, 12) !== n.pan) e.pan = `PAN does not match the GSTIN (the GSTIN contains PAN ${n.gstin.slice(2, 12)}).`;
  if (!n.bank.accountName) e.accountName = 'Account holder name is required.';
  if (!n.bank.accountNumber) e.accountNumber = 'Bank account number is required.';
  else if (!ACCOUNT_NUMBER_PATTERN.test(n.bank.accountNumber)) e.accountNumber = 'Enter a valid account number (9-18 digits).';
  if (!n.bank.ifsc) e.ifsc = 'IFSC code is required.';
  else if (!IFSC_PATTERN.test(n.bank.ifsc)) e.ifsc = 'Enter a valid 11-character IFSC (e.g. HDFC0001234).';
  if (!n.bank.bankName) e.bankName = 'Bank name is required.';
  if (!n.msme) e.msme = 'Choose whether the vendor is MSME registered.';
  else if (n.msme.registered) {
    if (!n.msme.udyamNumber) e.udyamNumber = 'Udyam (MSME) registration number is required.';
    else if (!UDYAM_PATTERN.test(n.msme.udyamNumber)) e.udyamNumber = 'Enter a valid Udyam number (e.g. UDYAM-MH-26-0012345).';
    if (!n.msme.category || !(MSME_CATEGORIES as readonly string[]).includes(n.msme.category)) e.msmeCategory = 'Choose the MSME category (Micro, Small or Medium).';
  }
  return e;
}

export const isVendorRegistrationComplete = (v: Partial<Vendor>) => Object.keys(validateVendorRegistration(v)).length === 0;
