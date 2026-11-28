import { useEffect, useMemo, useRef, useState } from 'react';
import type { NearbySupplier, ProjectRequirement, Vendor, VendorBankDetails, VendorMatch, VendorMsme } from '../types';
import { Sparkles, MapPin, Plus, Loader2, Phone, Globe, X, Check, Search } from 'lucide-react';
import { MSME_CATEGORIES, normaliseVendorRegistration, validateVendorRegistration, VendorRegistrationErrors } from '../lib/vendorValidation';

/** Values typed in the "add a new vendor" form */
type VendorForm = Omit<Partial<Vendor>, 'bank' | 'msme'> & { bank?: Partial<VendorBankDetails>; msme?: Partial<VendorMsme> };
type FormErrors = VendorRegistrationErrors & { name?: string; email?: string };

const field =
  'w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#23408e]/30 focus:border-[#23408e]';
const CONF: Record<VendorMatch['confidence'], { label: string; cls: string }> = {
  high: { label: 'Best match', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  medium: { label: 'Likely', cls: 'bg-[#eaf0fb] text-[#23408e] border-[#c9d6f2]' },
  low: { label: 'Possible', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export interface SupplyNeed {
  item: string;
  category?: string;
  specifications?: string;
  materialCode?: string;
  department?: string;
  /** Delivery location to search around (empty = the office) */
  location?: string;
}

/**
 * Suppliers near the office / site (AI web search) and "Other - add a new vendor".
 * The search runs on its own only when `autoSearch` is set (no registered vendor can supply the item);
 * otherwise the admin starts it with the "Search nearby vendors" button.
 */
export function NearbyVendorSearch({
  need,
  nearLabel,
  vendors,
  autoSearch,
  onAddVendor,
  onAdded,
}: {
  need: SupplyNeed;
  nearLabel: string;
  vendors: Vendor[];
  autoSearch: boolean;
  onAddVendor: (vendor: Vendor) => void;
  onAdded: (vendorId: string) => void;
}) {
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle');
  const [nearby, setNearby] = useState<NearbySupplier[]>([]);
  const [location, setLocation] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [form, setForm] = useState<VendorForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});
  const autoDone = useRef(false);

  const search = async () => {
    setState('loading');
    setNote(null);
    try {
      const res = await fetch('/api/vendors/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...need, nearbyOnly: true }),
      });
      const json = await res.json().catch(() => null);
      if (!json?.success) throw new Error();
      // Hide suppliers that have been registered in the meantime
      const known = new Set(vendors.map((v) => v.name.trim().toLowerCase()));
      setNearby((json.nearby || []).filter((s: NearbySupplier) => !known.has(s.name.trim().toLowerCase())));
      setLocation(json.location || '');
      if (!json.nearbyAvailable) setNote('The nearby search took too long or is not available right now. Please try again, or add a vendor yourself.');
      else if (!(json.nearby || []).length) setNote('No suppliers were found nearby. Add a vendor yourself below.');
    } catch {
      setNote('The nearby search could not be run (connection problem). Please try again.');
    } finally {
      setState('done');
    }
  };

  useEffect(() => {
    if (autoSearch && !autoDone.current && need.item) {
      autoDone.current = true;
      search();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSearch, need.item]);

  const saveVendor = () => {
    if (!form) return;
    const name = (form.name || '').trim();
    const email = (form.email || '').trim().toLowerCase();
    const errors: FormErrors = { ...validateVendorRegistration(form) };
    if (!name) errors.name = 'Vendor name is required.';
    else if (vendors.some((v) => v.name.trim().toLowerCase() === name.toLowerCase())) errors.name = 'A vendor with this name is already registered.';
    if (email && !isEmail(email)) errors.email = 'Enter a valid email address, or leave it empty.';
    const reg = normaliseVendorRegistration(form);
    if (!errors.gstin && vendors.some((v) => (v.gstin || '').toUpperCase() === reg.gstin)) errors.gstin = 'A vendor with this GSTIN is already registered.';
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      return setFormError(`Please complete the ${Object.keys(errors).length === 1 ? 'highlighted field' : `${Object.keys(errors).length} highlighted fields`}.`);
    }
    const vendor: Vendor = {
      id: `ven-${Date.now()}`,
      name,
      contactPerson: (form.contactPerson || '').trim(),
      email,
      phone: (form.phone || '').trim(),
      address: (form.address || '').trim(),
      gstin: reg.gstin,
      pan: reg.pan,
      bank: reg.bank,
      msme: reg.msme,
      rating: 0,
      suppliedMaterialCodes: need.materialCode && need.materialCode !== '000' ? [need.materialCode] : [],
      suppliedItems: [need.item, need.category].filter((s): s is string => Boolean(s)),
      standardCreditPeriod: '30 Days',
      avgLeadDays: 3,
      status: 'Under Review',
      ...(form.website ? { website: form.website } : {}),
      ...(form.source ? { source: form.source } : {}),
    };
    onAddVendor(vendor);
    onAdded(vendor.id);
    setNearby((prev) => prev.filter((s) => s.name.trim().toLowerCase() !== name.toLowerCase()));
    setForm(null);
    setFormError(null);
    setFieldErrors({});
  };

  /** Labelled input; `err` shows the field in red with its message */
  const input = (id: string, label: string, value: string, onChange: (v: string) => void, opts: { err?: string; required?: boolean; placeholder?: string; span?: boolean; mono?: boolean; maxLength?: number } = {}) => (
    <div className={opts.span ? 'sm:col-span-2' : ''}>
      <label htmlFor={id} className="block text-xs font-semibold text-slate-700 mb-0.5">
        {label}
        {opts.required && <span className="text-rose-600"> *</span>}
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={opts.placeholder}
        maxLength={opts.maxLength}
        aria-invalid={opts.err ? true : undefined}
        aria-describedby={opts.err ? `${id}-err` : undefined}
        className={`${field} ${opts.mono ? 'font-mono uppercase' : ''} ${opts.err ? 'border-rose-500' : ''}`}
      />
      {opts.err && <p id={`${id}-err`} className="mt-0.5 text-[11px] text-rose-700">{opts.err}</p>}
    </div>
  );
  const setBank = (k: keyof VendorBankDetails, v: string) => form && setForm({ ...form, bank: { ...(form.bank || {}), [k]: v } });
  const setMsme = (patch: Partial<VendorMsme>) => form && setForm({ ...form, msme: { ...(form.msme || {}), ...patch } });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={search}
          disabled={state === 'loading'}
          className="px-3 py-2 rounded-lg border border-emerald-300 text-emerald-800 hover:bg-emerald-50 text-sm font-semibold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60"
        >
          {state === 'loading' ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
          {state === 'loading' ? 'Searching nearby vendors…' : state === 'done' ? 'Search nearby vendors again' : 'Search nearby vendors'}
        </button>
        {!form && (
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setFieldErrors({});
              setForm({});
            }}
            className="px-3 py-2 rounded-lg border border-dashed border-slate-300 text-sm font-semibold text-[#23408e] hover:bg-[#f5f8fd] cursor-pointer inline-flex items-center gap-1.5"
          >
            <Plus size={15} /> Other - add a new vendor
          </button>
        )}
      </div>

      {state === 'loading' && autoSearch && nearby.length === 0 && (
        <p className="text-xs text-slate-500">No registered vendor supplies this item, so suppliers near {nearLabel} are being searched (this can take up to 40 seconds)…</p>
      )}

      {nearby.length > 0 && (
        <div className="rounded-lg border border-slate-200 overflow-hidden">
          <div className="px-3 py-2 bg-emerald-50 border-b border-emerald-100 text-xs font-semibold text-emerald-900 flex items-start gap-1.5">
            <MapPin size={13} className="mt-0.5 shrink-0" />
            <span>Suppliers near {nearLabel}{location ? ` (${location.length > 70 ? `${location.slice(0, 70)}…` : location})` : ''}</span>
          </div>
          <div className="divide-y divide-slate-100">
            {nearby.map((s) => (
              <div key={s.name} className="px-3 py-2 text-sm flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-slate-900">
                    {s.name}
                    {s.distanceKm !== undefined && <span className="ml-1.5 text-xs font-normal text-slate-500">~{s.distanceKm} km</span>}
                  </div>
                  {s.reason && <div className="text-xs text-slate-600">{s.reason}</div>}
                  <div className="text-xs text-slate-500">{s.address}</div>
                  <div className="text-xs text-slate-500 flex flex-wrap gap-x-3">
                    {s.phone && <span className="inline-flex items-center gap-1"><Phone size={10} /> {s.phone}</span>}
                    {s.website && (
                      <a href={s.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#23408e] hover:underline">
                        <Globe size={10} /> Website
                      </a>
                    )}
                    {s.email && <span>{s.email}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setFieldErrors({});
                    setForm({ name: s.name, address: s.address, phone: s.phone || '', email: s.email || '', website: s.website, source: 'Nearby supplier search (AI)' });
                  }}
                  className="shrink-0 px-2.5 py-1 rounded-md border border-emerald-300 text-emerald-800 hover:bg-emerald-50 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                >
                  <Plus size={12} /> Add as vendor
                </button>
              </div>
            ))}
          </div>
          <p className="px-3 py-1.5 text-[11px] text-slate-500 border-t border-slate-100">Found by AI web search. Please confirm the details with the supplier before ordering.</p>
        </div>
      )}

      {note && <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{note}</p>}

      {form && (
        <div className="rounded-lg border border-[#c9d6f2] bg-[#f5f8fd] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900">New vendor</span>
            <button type="button" onClick={() => setForm(null)} aria-label="Cancel new vendor" className="text-slate-400 hover:text-slate-700 cursor-pointer"><X size={15} /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {input('nv-name', 'Vendor / firm name', form.name || '', (v) => setForm({ ...form, name: v }), { err: fieldErrors.name, required: true, span: true, maxLength: 120 })}
            {input('nv-email', 'Email (to receive the RFQ)', form.email || '', (v) => setForm({ ...form, email: v }), { err: fieldErrors.email, maxLength: 120 })}
            {input('nv-phone', 'Phone', form.phone || '', (v) => setForm({ ...form, phone: v }), { maxLength: 30 })}
            {input('nv-contact', 'Contact person', form.contactPerson || '', (v) => setForm({ ...form, contactPerson: v }), { maxLength: 80 })}
            {input('nv-address', 'Address', form.address || '', (v) => setForm({ ...form, address: v }), { maxLength: 200 })}
          </div>

          <p className="pt-1 text-[11px] font-bold uppercase tracking-wide text-[#23408e]">Tax registration</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {input('nv-gstin', 'GSTIN number', form.gstin || '', (v) => setForm({ ...form, gstin: v.toUpperCase() }), { err: fieldErrors.gstin, required: true, mono: true, placeholder: '27AABCS1234A1Z5', maxLength: 15 })}
            {input('nv-pan', 'PAN card number', form.pan || '', (v) => setForm({ ...form, pan: v.toUpperCase() }), { err: fieldErrors.pan, required: true, mono: true, placeholder: 'AABCS1234A', maxLength: 10 })}
          </div>

          <p className="pt-1 text-[11px] font-bold uppercase tracking-wide text-[#23408e]">Banking details</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {input('nv-acc-name', 'Account holder name', form.bank?.accountName || '', (v) => setBank('accountName', v), { err: fieldErrors.accountName, required: true, maxLength: 120 })}
            {input('nv-acc-no', 'Account number', form.bank?.accountNumber || '', (v) => setBank('accountNumber', v.replace(/[^\d]/g, '')), { err: fieldErrors.accountNumber, required: true, mono: true, maxLength: 18 })}
            {input('nv-ifsc', 'IFSC code', form.bank?.ifsc || '', (v) => setBank('ifsc', v.toUpperCase()), { err: fieldErrors.ifsc, required: true, mono: true, placeholder: 'HDFC0001234', maxLength: 11 })}
            {input('nv-bank', 'Bank name', form.bank?.bankName || '', (v) => setBank('bankName', v), { err: fieldErrors.bankName, required: true, maxLength: 120 })}
            {input('nv-branch', 'Branch', form.bank?.branch || '', (v) => setBank('branch', v), { span: true, maxLength: 120 })}
          </div>

          <p className="pt-1 text-[11px] font-bold uppercase tracking-wide text-[#23408e]">MSME</p>
          <fieldset aria-describedby={fieldErrors.msme ? 'nv-msme-err' : undefined}>
            <legend className="block text-xs font-semibold text-slate-700 mb-1">
              MSME registered?<span className="text-rose-600"> *</span>
            </legend>
            <div className="flex gap-2">
              {[true, false].map((val) => (
                <label
                  key={String(val)}
                  className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg border text-sm cursor-pointer text-center ${
                    form.msme?.registered === val ? 'bg-[#23408e] border-[#23408e] text-white font-semibold' : `bg-white text-slate-700 ${fieldErrors.msme ? 'border-rose-500' : 'border-slate-300'}`
                  }`}
                >
                  <input type="radio" name="nv-msme" className="sr-only" checked={form.msme?.registered === val} onChange={() => setMsme({ registered: val })} />
                  {val ? 'Yes, MSME registered' : 'No'}
                </label>
              ))}
            </div>
            {fieldErrors.msme && <p id="nv-msme-err" className="mt-0.5 text-[11px] text-rose-700">{fieldErrors.msme}</p>}
          </fieldset>
          {form.msme?.registered && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {input('nv-udyam', 'Udyam registration number', form.msme?.udyamNumber || '', (v) => setMsme({ udyamNumber: v.toUpperCase() }), { err: fieldErrors.udyamNumber, required: true, mono: true, placeholder: 'UDYAM-MH-26-0012345', maxLength: 19 })}
              <div>
                <label htmlFor="nv-msme-cat" className="block text-xs font-semibold text-slate-700 mb-0.5">
                  MSME category<span className="text-rose-600"> *</span>
                </label>
                <select
                  id="nv-msme-cat"
                  value={form.msme?.category || ''}
                  onChange={(e) => setMsme({ category: (e.target.value || undefined) as VendorMsme['category'] })}
                  aria-invalid={fieldErrors.msmeCategory ? true : undefined}
                  className={`${field} ${fieldErrors.msmeCategory ? 'border-rose-500' : ''}`}
                >
                  <option value="">Choose…</option>
                  {MSME_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                {fieldErrors.msmeCategory && <p className="mt-0.5 text-[11px] text-rose-700">{fieldErrors.msmeCategory}</p>}
              </div>
            </div>
          )}

          {!form.email && <p className="text-[11px] text-amber-700">Without an email the RFQ cannot be emailed; you can share their quote link yourself.</p>}
          {formError && <p role="alert" className="text-xs text-rose-700">{formError}</p>}
          <button type="button" onClick={saveVendor} className="px-3 py-1.5 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
            <Check size={13} /> Save vendor and select
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Approval dialog: choose the vendors who get the RFQ.
 * Registered vendors the AI thinks can supply the item come first; nearby suppliers are searched
 * automatically only when none of them can, otherwise on request.
 */
export default function VendorPicker({
  pr,
  vendors,
  picked,
  onChange,
  onAddVendor,
}: {
  pr: ProjectRequirement;
  vendors: Vendor[];
  picked: string[];
  onChange: (ids: string[]) => void;
  onAddVendor: (vendor: Vendor) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [matches, setMatches] = useState<VendorMatch[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const need: SupplyNeed = useMemo(
    () => ({
      item: pr.materialName,
      category: pr.category,
      specifications: [pr.specifications, pr.purpose].filter(Boolean).join('. '),
      materialCode: pr.materialCode,
      department: pr.department || '',
      // Department purchases are delivered to the office (server default); site orders to the site
      location: pr.department ? '' : pr.deliveryAddress,
    }),
    [pr]
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch('/api/vendors/suggest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...need, nearby: false }) })
      .then((r) => r.json().catch(() => null))
      .then((json) => {
        if (!alive) return;
        if (!json?.success) {
          setNote('AI suggestions are not available right now. Pick vendors from the list or add a new one.');
          return;
        }
        setMatches(json.matches || []);
        if (!json.aiAvailable) setNote('AI suggestions are not available right now; showing vendors registered for this material only.');
        // Nothing chosen yet: pre-select the best matches
        if (!picked.length) {
          const best = (json.matches || []).filter((m: VendorMatch) => m.confidence !== 'low').map((m: VendorMatch) => m.vendorId);
          if (best.length) onChange(best);
        }
      })
      .catch(() => alive && setNote('AI suggestions could not be loaded (connection problem).'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pr.id]);

  const matchById = useMemo(() => new Map(matches.map((m) => [m.vendorId, m])), [matches]);
  const suggested = matches.map((m) => vendors.find((v) => v.id === m.vendorId)).filter((v): v is Vendor => Boolean(v));
  // Picked vendors (including ones added in this dialog) always stay visible
  const others = vendors.filter((v) => !matchById.has(v.id) && (showAll || picked.includes(v.id)));
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);

  const row = (v: Vendor) => {
    const m = matchById.get(v.id);
    return (
      <label key={v.id} className="flex items-start gap-2.5 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50">
        <input type="checkbox" checked={picked.includes(v.id)} onChange={() => toggle(v.id)} className="accent-[#23408e] mt-1" />
        <span className="flex-1 min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-900 font-medium">{v.name}</span>
            {m && <span className={`px-1.5 py-0.5 rounded-full border text-[10px] font-semibold ${CONF[m.confidence].cls}`}>{CONF[m.confidence].label}</span>}
          </span>
          {m && <span className="block text-xs text-slate-500">{m.reason}</span>}
          <span className={`block text-xs ${v.email ? 'text-slate-500' : 'text-amber-700'}`}>{v.email || 'No email - share the quote link with them yourself'}</span>
        </span>
      </label>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-slate-700">Send the RFQ to *</span>
        <span className="text-xs text-slate-500">{picked.length} selected</span>
      </div>

      <div className="rounded-lg border border-slate-200 overflow-hidden">
        <div className="px-3 py-2 bg-violet-50 border-b border-violet-100 text-xs font-semibold text-violet-900 inline-flex w-full items-center gap-1.5">
          <Sparkles size={13} /> Registered vendors who can supply {pr.materialName.toLowerCase()}
          {loading && <Loader2 size={13} className="animate-spin ml-auto" />}
        </div>
        <div className="divide-y divide-slate-100">
          {!loading && suggested.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">None of the registered vendors supply this item.</p>}
          {suggested.map(row)}
          {others.map(row)}
        </div>
        <button type="button" onClick={() => setShowAll((s) => !s)} className="w-full px-3 py-1.5 text-xs font-semibold text-[#23408e] hover:bg-slate-50 border-t border-slate-100 cursor-pointer text-left">
          {showAll ? 'Hide other vendors' : `Show all ${vendors.length} registered vendors`}
        </button>
      </div>

      {note && <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{note}</p>}

      {!loading && (
        <NearbyVendorSearch
          need={need}
          nearLabel={pr.department ? 'the office' : 'the site'}
          vendors={vendors}
          autoSearch={suggested.length === 0}
          onAddVendor={onAddVendor}
          onAdded={(id) => onChange([...picked, id])}
        />
      )}
    </div>
  );
}
