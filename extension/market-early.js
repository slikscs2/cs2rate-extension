// Steam removes its initial listing data while hydrating the market page.
(() => {
  function capture() {
    const text = document.getElementById('valve-ssr-data')?.textContent;
    if (!text) return;
    try {
      const { loaderData } = JSON.parse(text);
      for (const entry of loaderData ?? []) {
        const listing = typeof entry === 'string' ? JSON.parse(entry) : entry;
        if (Number(listing?.appid) !== 730 || !Array.isArray(listing.buckets)) continue;
        const variants = new Map(listing.buckets
          .filter(row => typeof row?.bucket_id === 'string' && row.bucket_id.length > 0 && row.bucket_id.length <= 220)
          .map(row => [row.bucket_id, row.localized_name || row.bucket_id]));
        if (!variants.size) continue;
        globalThis.stcMarketListing = {
          variants, selected: listing.initialSelectedBucketID, fallback: listing.initialFallbackBucketID,
        };
        observer.disconnect();
        return;
      }
    } catch { /* The HTML parser may still be filling this element. */ }
  }
  const observer = new MutationObserver(capture);
  observer.observe(document, { childList: true, subtree: true, characterData: true });
  document.addEventListener('DOMContentLoaded', () => {
    capture();
    observer.disconnect();
  }, { once: true });
  capture();
})();
