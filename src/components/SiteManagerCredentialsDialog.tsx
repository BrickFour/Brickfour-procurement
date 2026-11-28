import { useState } from 'react';
import { Briefcase, CheckCircle2, KeyRound, Loader2, Mail, MapPin, AlertTriangle, X, Calendar, User, Eye, EyeOff } from 'lucide-react';
import { sendSiteManagerCredentials, SiteAssignment } from '../lib/siteManagerCredentials';

export interface CredentialsDialogData {
  /** e.g. "Register project & site manager" */
  title: string;
  managerName: string;
  managerEmail: string;
  password: string;
  sites: SiteAssignment[];
  /** Button that saves (and then emails), e.g. "Register" */
  confirmLabel: string;
  /** Saves the project / site manager. The email is sent automatically afterwards. */
  onConfirm?: () => void;
}

/**
 * Confirm-then-register dialog for site manager logins: shows the project details and the login details,
 * saves on "Register" and then emails the login details to the site manager automatically.
 */
export default function SiteManagerCredentialsDialog({ data, onClose }: { data: CredentialsDialogData; onClose: () => void }) {
  const [step, setStep] = useState<'confirm' | 'sending' | 'done'>('confirm');
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(true);

  const send = async () => {
    setStep('sending');
    setError('');
    const err = await sendSiteManagerCredentials({ managerName: data.managerName, managerEmail: data.managerEmail, password: data.password, sites: data.sites });
    setError(err);
    setStep('done');
  };

  const register = async () => {
    data.onConfirm?.();
    await send();
  };

  const row = (Icon: typeof User, label: string, value: React.ReactNode, mono = false) => (
    <div className="flex items-start gap-3 py-2.5 border-b border-slate-100 last:border-0">
      <span className="w-8 h-8 rounded-lg bg-[#eaf0fb] text-[#23408e] flex items-center justify-center shrink-0">
        <Icon size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        <div className={`text-sm font-semibold text-slate-900 break-words ${mono ? 'font-mono' : ''}`}>{value}</div>
      </div>
    </div>
  );

  const fmt = (iso?: string) => {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs" onClick={(e) => e.target === e.currentTarget && step !== 'sending' && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="smc-title" className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 max-h-[calc(100dvh-1.5rem)] sm:max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200">
          <div className="flex items-start gap-3 min-w-0">
            <span className={`w-9 h-9 rounded-lg text-white flex items-center justify-center shrink-0 ${step === 'done' && !error ? 'bg-emerald-600' : step === 'done' ? 'bg-amber-500' : 'bg-[#23408e]'}`}>
              {step === 'done' && !error ? <CheckCircle2 size={18} /> : step === 'done' ? <AlertTriangle size={18} /> : <Briefcase size={18} />}
            </span>
            <div className="min-w-0">
              <h3 id="smc-title" className="text-base font-bold text-slate-900">
                {step === 'done' ? (error ? 'Saved, but the email was not sent' : 'Registered successfully') : data.title}
              </h3>
              <p className="text-xs text-slate-500">
                {step === 'confirm'
                  ? 'Please check the details. The login details are emailed to the site manager automatically.'
                  : step === 'sending'
                    ? `Saving and emailing the login details to ${data.managerEmail}…`
                    : error
                      ? 'Everything was saved. Only the email could not be delivered.'
                      : `Login details emailed to ${data.managerEmail}.`}
              </p>
            </div>
          </div>
          {step !== 'sending' && (
            <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0">
              <X size={18} />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 space-y-4">
          {data.sites.length > 0 && (
            <section>
              <h4 className="text-[11px] font-bold uppercase tracking-wide text-[#23408e] mb-1">{data.sites.length > 1 ? 'Assigned sites' : 'Project details'}</h4>
              <div className="rounded-xl border border-slate-200 px-3">
                {data.sites.map((s) => (
                  <div key={s.name}>
                    {row(Briefcase, 'Project / site', s.name)}
                    {s.location && row(MapPin, 'Location', s.location)}
                    {(s.startDate || s.status) && row(Calendar, 'Start date & status', [fmt(s.startDate), s.status && s.status.replace('_', ' ')].filter(Boolean).join(' • '))}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section>
            <h4 className="text-[11px] font-bold uppercase tracking-wide text-[#23408e] mb-1">Site manager login</h4>
            <div className="rounded-xl border border-slate-200 px-3">
              {row(User, 'Site manager', data.managerName)}
              {row(Mail, 'Login email', data.managerEmail)}
              {row(
                KeyRound,
                'Password',
                <span className="inline-flex items-center gap-2">
                  <span className="font-mono">{showPassword ? data.password : '•'.repeat(Math.min(12, data.password.length))}</span>
                  <button type="button" onClick={() => setShowPassword((s) => !s)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                    {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </span>
              )}
            </div>
          </section>

          {step === 'done' && error && (
            <p role="alert" className="text-sm rounded-lg px-3 py-2 bg-amber-50 border border-amber-200 text-amber-900">
              {error}
            </p>
          )}
          {step === 'done' && !error && (
            <p className="text-sm rounded-lg px-3 py-2 bg-emerald-50 border border-emerald-200 text-emerald-900">
              {data.managerName} can now sign in with these details. They also received them by email.
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-4 sm:px-6 py-3 border-t border-slate-200 bg-white">
          {step === 'confirm' && (
            <>
              <button type="button" onClick={onClose} className="w-full sm:w-auto px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer">
                Back
              </button>
              <button type="button" onClick={register} className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                <CheckCircle2 size={16} /> {data.confirmLabel}
              </button>
            </>
          )}
          {step === 'sending' && (
            <button type="button" disabled className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#23408e] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 opacity-80">
              <Loader2 size={16} className="animate-spin" /> Saving & sending…
            </button>
          )}
          {step === 'done' && (
            <>
              {error && (
                <button type="button" onClick={send} className="w-full sm:w-auto px-4 py-2.5 rounded-lg border border-[#23408e] text-[#23408e] bg-white hover:bg-[#f5f8fd] text-sm font-semibold cursor-pointer">
                  Try sending again
                </button>
              )}
              <button type="button" onClick={onClose} className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#23408e] hover:bg-[#1b3170] text-white text-sm font-semibold cursor-pointer">
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
