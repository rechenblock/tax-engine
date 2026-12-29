/** Small things with the browser. */

export function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: name.endsWith('.json') ? 'application/json' : 'text/csv' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}

/** What is chosen stays in the address, so that a link or a reload shows the same. Nothing a person loads goes there. */
export function readAddress(): { case?: string; example?: string; lang?: string; year?: string } {
  return Object.fromEntries(new URLSearchParams(location.search));
}

export function writeAddress(values: Record<string, string | undefined>): void {
  const query = new URLSearchParams(Object.entries(values).flatMap(([k, v]) => (v ? [[k, v]] : []))).toString();
  history.replaceState(null, '', query ? `?${query}` : location.pathname);
}
