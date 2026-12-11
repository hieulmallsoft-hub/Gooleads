import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Campaign } from '../../types/googleAds';
import { CampaignGroupsPanel } from './CampaignGroupsPanel';

const campaign = (id: string, cost: number): Campaign => ({
  id,
  name: `Campaign ${id}`,
  impressions: 1000,
  clicks: 10,
  ctr: 0.01,
  cost,
  conversions: 1,
  conversionValue: 0,
  roas: 0,
});

function mockApi() {
  vi.spyOn(window, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    const body = url.includes('/admob/stores/campaigns')
      ? {
          customerId: '9920642691',
          stores: [
            { id: 'falcon', name: 'Falcon Security Lab', appCount: 2, campaignIds: ['1', '2'] },
            { id: 'empty', name: 'Old Store', appCount: 1, campaignIds: ['99'] },
          ],
        }
      : { groups: [] };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

describe('CampaignGroupsPanel store filter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('filters campaigns by store and clears the filter', async () => {
    mockApi();
    const onFilterChange = vi.fn();
    render(
      <CampaignGroupsPanel
        customerId="9920642691"
        campaigns={[campaign('1', 10), campaign('2', 5), campaign('3', 7)]}
        canEdit
        onFilterChange={onFilterChange}
      />,
    );

    const storeButton = await screen.findByRole('button', { name: /Falcon Security Lab/ });
    // A store with no campaign in the current list is hidden.
    expect(screen.queryByRole('button', { name: /Old Store/ })).toBeNull();

    await userEvent.click(storeButton);
    expect(onFilterChange).toHaveBeenLastCalledWith({
      id: 'store:falcon',
      name: 'Falcon Security Lab',
      campaignIds: ['1', '2'],
    });
    expect(screen.getByText('2 chiến dịch · 2 app')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: /Bỏ lọc store/ }));
    expect(onFilterChange).toHaveBeenLastCalledWith(null);
  });
});
