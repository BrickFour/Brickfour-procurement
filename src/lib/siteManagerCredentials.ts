import { sendEmailNotification } from '../services/emailService';
import { safeText } from './userError';

export interface SiteAssignment {
  name: string;
  location?: string;
  startDate?: string;
  status?: string;
}

/** Password for a new site manager login, e.g. "Site@4827Kq" (easy to type, not guessable) */
export function generateSitePassword(): string {
  const digits = new Uint32Array(2);
  crypto.getRandomValues(digits);
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return `Site@${String(1000 + (digits[0] % 9000))}${letters[digits[1] % letters.length]}${letters[(digits[1] >>> 8) % letters.length].toLowerCase()}`;
}

export const isValidLoginEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());

const appUrl = () => {
  const configured = String((import.meta as any).env?.VITE_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(configured) ? configured : window.location.origin;
};

const fmtDate = (iso?: string) => {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso || '';
};

/**
 * Emails a site manager their login details and assigned site(s), straight to their own address.
 * Returns '' when sent, otherwise a plain message saying why it was not.
 */
export async function sendSiteManagerCredentials(opts: {
  managerName: string;
  managerEmail: string;
  password: string;
  sites: SiteAssignment[];
}): Promise<string> {
  const sites = opts.sites.filter((s) => s.name);
  const siteText = sites.map((s) => s.name).join(', ');
  const res = await sendEmailNotification({
    to: opts.managerEmail.trim(),
    subject: sites.length ? `PRAVAH login details - Site Manager, ${siteText}` : 'PRAVAH login details - Site Manager',
    body: '',
    type: 'Site manager credentials',
    email: {
      heading: 'Your PRAVAH site manager login',
      preheader: sites.length ? `You have been assigned as Site Manager for ${siteText}.` : 'Your site manager account is ready.',
      greeting: `Dear ${opts.managerName.trim()},`,
      paragraphs: [
        sites.length
          ? `You have been assigned as Site Manager for ${siteText}. Use the login details below to sign in to PRAVAH, where you can manage material stock, log daily consumption and raise material requests for your site.`
          : 'Your site manager account on PRAVAH is ready. Use the login details below to sign in. The purchase team will assign your site.',
        'For security, please do not share these details with anyone.',
      ],
      details: [
        { label: 'Login email', value: opts.managerEmail.trim() },
        { label: 'Password', value: opts.password },
        ...sites.flatMap((s) => [
          { label: 'Assigned site', value: s.name },
          ...(s.location ? [{ label: 'Site location', value: s.location }] : []),
          ...(s.startDate ? [{ label: 'Start date', value: fmtDate(s.startDate) }] : []),
        ]),
      ],
      cta: { label: 'Sign in to PRAVAH', url: appUrl() },
      closing: ['Regards,', 'Purchase Team, PRAVAH'],
    },
  }).catch(() => null);
  if (res?.success) return '';
  return safeText(res?.error, `The email to ${opts.managerEmail} could not be sent. Please check the address and try again.`);
}
