// Icon extraction from store listings (the AdMob API does not return icons).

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
