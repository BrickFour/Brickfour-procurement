import { apiError, userMessage } from './userError';

/**
 * Asks the server for a PDF (POST with a JSON body) and opens it in a new tab, ready to print.
 * The tab is opened straight away (so pop-up blockers allow it) and filled once the PDF is ready;
 * if the browser blocks it, the PDF is downloaded instead. Returns an error message, or '' on success.
 */
export async function openPdfFromApi(url: string, body: unknown, fileName: string, fallbackError: string): Promise<string> {
  const tab = window.open('', '_blank');
  try {
    if (tab) tab.document.title = fileName;
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw apiError(await res.json().catch(() => null), fallbackError);
    const blobUrl = URL.createObjectURL(await res.blob());
    if (tab && !tab.closed) {
      tab.location.href = blobUrl;
    } else {
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${fileName.replace(/[^\w-]+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    return '';
  } catch (err) {
    tab?.close();
    return userMessage(err, fallbackError);
  }
}
