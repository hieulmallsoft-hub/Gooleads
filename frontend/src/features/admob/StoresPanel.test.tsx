import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoresPanel, type StoresResponse } from './StoresPanel';

const totals = (earnings: number, spend: number, installs: number) => ({
  earnings,
  spend,
  installs,
  profit: earnings - spend,
  roas: spend ? earnings / spend : null,
  cpi: installs ? spend / installs : null,
});

const response: StoresResponse = {
  startDate: '2026-11-12',
  endDate: '2026-12-11',
  currency: 'USD',
  missingExchangeRates: [],
  adsDataFrom: '2026-11-20',
  totals: totals(2100, 900, 300),
  stores: [
    {
      id: 'EasiApp Co., Ltd.',
      name: 'EasiApp Co., Ltd.',
      totals: totals(2100, 900, 300),
      apps: [
        {
          appStoreId: 'com.thermometer.uvindex',
          title: 'Indoor Thermometer',
          platform: 'ANDROID',
          iconUrl: null,
          hasAdmob: true,
          admobImpressions: 88000,
          ...totals(1600, 900, 300),
          campaigns: [
            {
              customerId: '1234567890',
              accountName: 'Ads VN',
              campaignId: '1',
              name: 'UAC Thermometer US',
              status: 'ENABLED',
              spend: 900,
              spendOriginal: 900,
              spendCurrency: 'USD',
              installs: 300,
              clicks: 1200,
              impressions: 50000,
            },
          ],
        },
        {
          appStoreId: 'com.ai.recover.deleted.photos',
          title: 'Photo Recovery',
          platform: 'ANDROID',
          iconUrl: null,
          hasAdmob: true,
          admobImpressions: 700,
          ...totals(500, 0, 0),
          campaigns: [],
        },
      ],
    },
  ],
};

describe('StoresPanel', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows store profit, apps and expands an app into its campaigns', async () => {
    vi.spyOn(window, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    render(<StoresPanel />);

    const card = await screen.findByRole('tab', { name: /EasiApp Co., Ltd./ });
    expect(card).toHaveAttribute('aria-selected', 'true');
    expect(within(card).getByText(/\+1\.200/)).toBeInTheDocument(); // profit 2100 - 900
    expect(screen.getByText(/bắt đầu từ 20\/11\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/chưa chạy quảng cáo/)).toBeInTheDocument();

    expect(screen.queryByText('UAC Thermometer US')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Indoor Thermometer' }));
    expect(screen.getByText('UAC Thermometer US')).toBeInTheDocument();
    expect(screen.getByText('Đang chạy')).toBeInTheDocument();
  });

  it('explains missing exchange rates', async () => {
    vi.spyOn(window, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ...response, missingExchangeRates: ['VND_USD'] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    render(<StoresPanel />);
    expect(await screen.findByText('EXCHANGE_RATE_VND_USD')).toBeInTheDocument();
  });
});
