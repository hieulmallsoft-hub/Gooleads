import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdmobPanel } from './AdmobPanel';

const metrics = (earnings: number, impressions: number) => ({
  adRequests: impressions * 2,
  matchedRequests: impressions * 1.5,
  impressions,
  clicks: impressions / 100,
  estimatedEarnings: earnings,
  ecpm: impressions ? (earnings / impressions) * 1000 : null,
  matchRate: 0.75,
  showRate: 0.66,
  ctr: 0.01,
});

const account = {
  publisherId: 'pub-123',
  displayName: 'pub-123',
  currencyCode: 'USD',
  reportingTimeZone: 'Asia/Ho_Chi_Minh',
  status: 'ACTIVE',
  lastSyncStatus: 'COMPLETED',
  lastSyncError: null,
  lastSyncStartedAt: '2026-12-10T01:00:00Z',
  lastSyncedAt: '2026-12-10T01:05:00Z',
};

function mockApi(status: unknown) {
  vi.spyOn(window, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost');
    let body: unknown = {};
    if (url.pathname === '/admob/status') body = status;
    if (url.pathname === '/admob/report') {
      const groupBy = url.searchParams.get('groupBy');
      const rows = groupBy === 'app'
        ? [
            { appId: 'ca-app-pub-1~1', appName: 'Magnifier', platform: 'ANDROID', appStoreId: 'com.demo.magnifier', ...metrics(80, 20000) },
            { appId: 'ca-app-pub-1~2', appName: 'Voice Notes', platform: 'IOS', appStoreId: null, ...metrics(20, 8000) },
          ]
        : groupBy === 'country'
          ? [{ countryCode: 'US', ...metrics(60, 9000) }, { countryCode: 'ZZ', ...metrics(40, 19000) }]
          : [{ date: url.searchParams.get('endDate'), ...metrics(100, 28000) }];
      body = { currencyCode: 'USD', totals: metrics(100, 28000), rows };
    }
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

describe('AdmobPanel', () => {
  afterEach(() => vi.restoreAllMocks());

  it('explains what is missing when AdMob is not configured', async () => {
    mockApi({ configured: false, missingConfig: ['ADMOB_CLIENT_ID', 'ADMOB_REFRESH_TOKEN'], accounts: [] });
    render(<AdmobPanel canSync />);
    expect(await screen.findByText('AdMob chưa được kết nối')).toBeInTheDocument();
    expect(screen.getByText('ADMOB_CLIENT_ID, ADMOB_REFRESH_TOKEN')).toBeInTheDocument();
  });

  it('shows KPIs, apps and countries, and filters by app', async () => {
    mockApi({ configured: true, missingConfig: [], accounts: [account] });
    render(<AdmobPanel canSync={false} />);

    expect(await screen.findByRole('button', { name: 'Magnifier' })).toBeInTheDocument();
    expect(screen.getByText('Doanh thu ước tính')).toBeInTheDocument();
    expect(screen.getByText('Không xác định')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Biểu đồ doanh thu AdMob/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Đồng bộ AdMob/ })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Magnifier' }));
    const chip = await screen.findByText(/Đang xem app/);
    expect(within(chip).getByText('Magnifier')).toBeInTheDocument();
  });
});
