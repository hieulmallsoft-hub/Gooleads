// Public store listings: title, icon and developer account for an app, read from
// the Google Play page or Apple's iTunes lookup API. The developer account is the
// "store" the UI groups apps by.
import { appleIconFromLookup, playIconFromHtml } from './admob-icon';

export type StoreListing = {
  platform: 'ANDROID' | 'IOS';
  title: string | null;
  developerId: string | null;
  developerName: string | null;
  iconUrl: string | null;
};

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };

export function decodeHtml(value: string) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] === '#') {
      const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
    }
    return ENTITIES[code.toLowerCase()] ?? entity;
  });
}

/** App Store IDs are numeric; Android package names are dotted identifiers. */
export function platformForStoreId(appStoreId: string, platform?: string | null): 'ANDROID' | 'IOS' {
  if (platform === 'IOS' || platform === 'ANDROID') return platform;
  return /^(id)?\d+$/.test(appStoreId) ? 'IOS' : 'ANDROID';
}

export function parsePlayListing(html: string): Omit<StoreListing, 'platform'> {
  const developer = /href="\/store\/apps\/(?:dev|developer)\?id=([^"&]+)"[^>]*>(?:\s*<[^>]+>)*\s*([^<]+)/.exec(html);
  const title = /<meta\s+property="og:title"\s+content="([^"]+)"/i.exec(html);
  return {
    title: title ? decodeHtml(title[1]).replace(/\s+-\s+Apps on Google Play$/i, '').trim() || null : null,
    developerId: developer ? decodeURIComponent(developer[1].replace(/\+/g, ' ')) : null,
    developerName: developer ? decodeHtml(developer[2]).trim() || null : null,
    iconUrl: playIconFromHtml(html),
  };
}

export function parseAppleListing(payload: unknown): Omit<StoreListing, 'platform'> {
  const result = (payload as { results?: Array<Record<string, unknown>> })?.results?.[0];
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  return {
    title: text(result?.trackName),
    developerId: result?.artistId !== undefined ? `apple:${String(result.artistId)}` : null,
    developerName: text(result?.artistName),
    iconUrl: appleIconFromLookup(payload),
  };
}

export async function fetchStoreListing(
  appStoreId: string,
  platformHint?: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<StoreListing | null> {
  const platform = platformForStoreId(appStoreId, platformHint);
  const signal = AbortSignal.timeout(10_000);
  if (platform === 'IOS') {
    const id = appStoreId.replace(/^id/, '');
    const response = await fetchImpl(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}`, { signal });
    return response.ok ? { platform, ...parseAppleListing(await response.json()) } : null;
  }
  const response = await fetchImpl(
    `https://play.google.com/store/apps/details?id=${encodeURIComponent(appStoreId)}&hl=en`,
    { signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ggads-store-listing)' } },
  );
  return response.ok ? { platform, ...parsePlayListing(await response.text()) } : null;
}
