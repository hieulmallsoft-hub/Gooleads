// Resolve public store icons for AdMob apps. The AdMob API does not return icons,
// so we read them from the store listing: Google Play's og:image or Apple's
// iTunes lookup API. Failures return null; icons are cosmetic.

const ICON_SIZE = 128;

export function playIconFromHtml(html: string): string | null {
  const match = /<meta\s+property="og:image"\s+content="(https:\/\/play-lh\.googleusercontent\.com\/[^"]+)"/i.exec(html);
  if (!match) return null;
  // Drop any size suffix (=w526-h296...) and request a square icon.
  return `${match[1].replace(/=[^/]*$/, '')}=w${ICON_SIZE}-h${ICON_SIZE}`;
}

export function appleIconFromLookup(payload: unknown): string | null {
  const result = (payload as { results?: Array<Record<string, unknown>> })?.results?.[0];
  const url = result?.artworkUrl512 ?? result?.artworkUrl100 ?? result?.artworkUrl60;
  return typeof url === 'string' && url.startsWith('https://') ? url : null;
}

export async function fetchStoreIcon(
  platform: string | null,
  appStoreId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const signal = AbortSignal.timeout(10_000);
  if (platform === 'IOS' || /^\d+$/.test(appStoreId)) {
    const id = appStoreId.replace(/^id/, '');
    const response = await fetchImpl(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}`, { signal });
    return response.ok ? appleIconFromLookup(await response.json()) : null;
  }
  const response = await fetchImpl(
    `https://play.google.com/store/apps/details?id=${encodeURIComponent(appStoreId)}&hl=en`,
    { signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ggads-admob-icons)' } },
  );
  return response.ok ? playIconFromHtml(await response.text()) : null;
}
