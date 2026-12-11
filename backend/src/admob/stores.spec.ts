import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeHtml, parseAppleListing, parsePlayListing, platformForStoreId } from './store-listing';
import { convertCurrency, profitTotals, sumTotals } from './stores-math';

test('reads developer, title and icon from a Google Play page', () => {
  const html = `
    <meta property="og:title" content="Indoor Thermometer &amp; UV Index - Apps on Google Play">
    <meta property="og:image" content="https://play-lh.googleusercontent.com/icon123=w526-h296">
    <div><a href="/store/apps/developer?id=EasiApp+Co.,+Ltd." class="x"><span>EasiApp Co., Ltd.</span></a></div>`;
  assert.deepEqual(parsePlayListing(html), {
    title: 'Indoor Thermometer & UV Index',
    developerId: 'EasiApp Co., Ltd.',
    developerName: 'EasiApp Co., Ltd.',
    iconUrl: 'https://play-lh.googleusercontent.com/icon123=w128-h128',
  });
  const numeric = parsePlayListing('<a href="/store/apps/dev?id=8123456789">Studio X</a>');
  assert.equal(numeric.developerId, '8123456789');
  assert.equal(numeric.developerName, 'Studio X');
  assert.equal(parsePlayListing('<html></html>').developerId, null);
});

test('reads developer from the Apple lookup and detects platforms', () => {
  assert.deepEqual(
    parseAppleListing({ results: [{ trackName: 'Notes', artistId: 42, artistName: 'Acme', artworkUrl512: 'https://is1.mzstatic.com/x.png' }] }),
    { title: 'Notes', developerId: 'apple:42', developerName: 'Acme', iconUrl: 'https://is1.mzstatic.com/x.png' },
  );
  assert.equal(platformForStoreId('1234567890'), 'IOS');
  assert.equal(platformForStoreId('com.demo.app'), 'ANDROID');
  assert.equal(platformForStoreId('com.demo.app', 'IOS'), 'IOS');
  assert.equal(decodeHtml('A &amp; B &#39;C&#39; &#x26;'), "A & B 'C' &");
});

test('converts currencies only with a configured rate', () => {
  const env = { EXCHANGE_RATE_USD_VND: '25000' };
  assert.equal(convertCurrency(10, 'USD', 'USD', env), 10);
  assert.equal(convertCurrency(2, 'USD', 'VND', env), 50000);
  assert.equal(convertCurrency(50000, 'VND', 'USD', env), 2);
  assert.equal(convertCurrency(1, 'EUR', 'USD', env), null);
  assert.equal(convertCurrency(5, null, 'USD', env), 5);
});

test('computes profit, ROAS and CPI', () => {
  assert.deepEqual(profitTotals(150, 100, 40), { earnings: 150, spend: 100, installs: 40, profit: 50, roas: 1.5, cpi: 2.5 });
  assert.equal(profitTotals(10, 0, 0).roas, null);
  assert.equal(profitTotals(10, 0, 0).cpi, null);
  assert.deepEqual(
    sumTotals([{ earnings: 10, spend: 4, installs: 2 }, { earnings: 5, spend: 6, installs: 3 }]),
    { earnings: 15, spend: 10, installs: 5, profit: 5, roas: 1.5, cpi: 2 },
  );
});
