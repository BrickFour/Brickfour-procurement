import type { ProjectRequirement } from '../types';
import { openPdfFromApi } from './openPdf';

/** Opens the Purchase Requisition form (client's PR format, PDF) for a request in a new tab, ready to print. */
export function openPrForm(pr: ProjectRequirement): Promise<string> {
  return openPdfFromApi('/api/requirements/pr-form', { prId: pr.id, pr }, `${pr.id}-Purchase-Requisition`, 'The PR form could not be prepared. Please try again.');
}
