/** Marks that an entry module's bootstrap executed (packaged smoke probe). */
export function markRendererReady(entry: string): void {
  document.documentElement.dataset.daRenderer = entry;
}
