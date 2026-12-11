import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePublisherId } from './admob-api.service';
import { appleIconFromLookup, playIconFromHtml } from './admob-icon';
import { fetchStoreListing } from './store-listing';
import {
  chunkDateRange,
  deriveRatios,
  isIsoDate,
  parseNetworkReport,
  todayInTimeZone,
  toAdmobDate,
  UNKNOWN_COUNTRY,
} from './admob-report';

test('parses streamed AdMob network report rows, header and footer', () => {
  const report = parseNetworkReport([
    { header: { localizationSettings: { currencyCode: 'USD' } } },
    {
      row: {
        dimensionValues: {
          DATE: { value: '20261201' },
          APP: { value: 'ca-app-pub-1~2', displayLabel: 'Magnifier' },
          COUNTRY: { value: 'vn' },
        },
        metricValues: {
          AD_REQUESTS: { integerValue: '1000' },
          MATCHED_REQUESTS: { integerValue: '900' },
          IMPRESSIONS: { integerValue: '450' },
          CLICKS: { integerValue: '9' },
          ESTIMATED_EARNINGS: { microsValue: '2500000' },
        },
      },
    },
    { row: { dimensionValues: { DATE: { value: '20261202' }, APP: { value: 'ca-app-pub-1~2' } }, metricValues: {} } },
    { row: { dimensionValues: { APP: { value: 'missing-date' } } } },
    { footer: { matchingRowCount: '2' } },
  ]);

  assert.equal(report.currencyCode, 'USD');
  assert.equal(report.matchingRowCount, 2);
  assert.equal(report.rows.length, 2);
  assert.deepEqual(report.rows[0], {
    metricDate: '2026-12-01',
    appId: 'ca-app-pub-1~2',
    appLabel: 'Magnifier',
    countryCode: 'VN',
    adRequests: 1000,
    matchedRequests: 900,
    impressions: 450,
    clicks: 9,
    estimatedEarningsMicros: 2_500_000,
  });
  assert.equal(report.rows[1].countryCode, UNKNOWN_COUNTRY);
  assert.equal(report.rows[1].estimatedEarningsMicros, 0);
});

test('empty report payloads parse to no rows', () => {
  assert.deepEqual(parseNetworkReport(null).rows, []);
  assert.deepEqual(parseNetworkReport([{ header: {} }, { footer: {} }]).rows, []);
});

test('chunks inclusive date ranges without gaps or overlap', () => {
  assert.deepEqual(chunkDateRange('2026-01-01', '2026-01-16', 7), [
    { startDate: '2026-01-01', endDate: '2026-01-07' },
    { startDate: '2026-01-08', endDate: '2026-01-14' },
    { startDate: '2026-01-15', endDate: '2026-01-16' },
  ]);
  assert.deepEqual(chunkDateRange('2026-02-27', '2026-03-01', 7), [
    { startDate: '2026-02-27', endDate: '2026-03-01' },
  ]);
  assert.deepEqual(chunkDateRange('2026-01-02', '2026-01-01', 7), []);
});

test('validates and converts ISO dates', () => {
  assert.equal(isIsoDate('2026-02-28'), true);
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate('20260228'), false);
  assert.deepEqual(toAdmobDate('2026-12-09'), { year: 2026, month: 12, day: 9 });
});

test('today follows the account reporting time zone', () => {
  const now = new Date('2026-12-10T20:00:00Z');
  assert.equal(todayInTimeZone('Asia/Ho_Chi_Minh', now), '2026-12-11');
  assert.equal(todayInTimeZone('America/Los_Angeles', now), '2026-12-10');
  assert.equal(todayInTimeZone('Not/AZone', now), '2026-12-10');
});

test('derives eCPM, match rate, show rate and CTR from summed counts', () => {
  const ratios = deriveRatios({
    adRequests: 1000,
    matchedRequests: 800,
    impressions: 400,
    clicks: 8,
    estimatedEarningsMicros: 2_000_000,
  });
  assert.equal(ratios.estimatedEarnings, 2);
  assert.equal(ratios.ecpm, 5);
  assert.equal(ratios.matchRate, 0.8);
  assert.equal(ratios.showRate, 0.5);
  assert.equal(ratios.ctr, 0.02);
  assert.equal(deriveRatios({
    adRequests: 0, matchedRequests: 0, impressions: 0, clicks: 0, estimatedEarningsMicros: 0,
  }).ecpm, null);
});

test('normalizes publisher ids', () => {
  assert.equal(normalizePublisherId('accounts/pub-123'), 'pub-123');
  assert.equal(normalizePublisherId(' 123 '), 'pub-123');
});

test('extracts store icons from Google Play and Apple lookups', async () => {
  assert.equal(
    playIconFromHtml('<meta property="og:image" content="https://play-lh.googleusercontent.com/abc=w526-h296">'),
    'https://play-lh.googleusercontent.com/abc=w128-h128',
  );
  assert.equal(playIconFromHtml('<html></html>'), null);
  assert.equal(appleIconFromLookup({ results: [{ artworkUrl512: 'https://is1.mzstatic.com/a.png' }] }), 'https://is1.mzstatic.com/a.png');
  assert.equal(appleIconFromLookup({ results: [] }), null);

  const urls: string[] = [];
  const fakeFetch = (async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify({ results: [{ artworkUrl100: 'https://is1.mzstatic.com/b.png' }] }));
  }) as typeof fetch;
  assert.equal((await fetchStoreListing('123456', null, fakeFetch))?.iconUrl, 'https://is1.mzstatic.com/b.png');
  assert.match(urls[0], /itunes\.apple\.com\/lookup\?id=123456/);
});
