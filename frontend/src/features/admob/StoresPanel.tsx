import { Fragment, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight, Store } from 'lucide-react';
import { apiFetch, extractApiError, parseJsonSafe } from '../../api/client';
import { AppIcon } from './AppIcon';
import {
  admobPresetRange,
  ADMOB_PRESETS,
  formatInteger,
  formatMoney,
  type AdmobPreset,
} from './admobFormat';

type Totals = {
  earnings: number;
  spend: number;
  installs: number;
  profit: number;
  roas: number | null;
  cpi: number | null;
};

type StoreCampaign = {
  customerId: string;
  accountName: string | null;
  campaignId: string;
  name: string;
  status: string;
  spend: number | null;
  spendOriginal: number;
  spendCurrency: string | null;
  installs: number;
  clicks: number;
  impressions: number;
};

type StoreApp = Totals & {
  appStoreId: string;
  title: string | null;
  platform: string | null;
  iconUrl: string | null;
  hasAdmob: boolean;
  admobImpressions: number;
  campaigns: StoreCampaign[];
};

type StoreGroup = {
  id: string;
  name: string;
  apps: StoreApp[];
  totals: Totals;
};

export type StoresResponse = {
  startDate: string;
  endDate: string;
  currency: string;
  missingExchangeRates: string[];
  adsDataFrom: string | null;
  totals: Totals;
  stores: StoreGroup[];
};

const STATUS_LABELS: Record<string, string> = {
  ENABLED: 'Đang chạy',
  PAUSED: 'Tạm dừng',
  REMOVED: 'Đã xóa',
};

function formatRoas(value: number | null) {
  return value === null ? '—' : `${(value * 100).toFixed(0)}%`;
}

function formatDate(value: string) {
  return value.split('-').reverse().join('/');
}

function Profit({ value, currency }: { value: number; currency: string }) {
  // Sign and words carry the meaning; color only reinforces it.
  return (
    <span className={`storeProfit ${value >= 0 ? 'positive' : 'negative'}`}>
      {value >= 0 ? '+' : '−'}{formatMoney(Math.abs(value), currency)}
    </span>
  );
}

export function StoresPanel() {
  const [preset, setPreset] = useState<AdmobPreset>('last30');
  const [data, setData] = useState<StoresResponse | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [expandedApp, setExpandedApp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const range = useMemo(() => admobPresetRange(preset), [preset]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const query = new URLSearchParams(range);
    apiFetch(`/admob/stores?${query}`)
      .then(async (response) => {
        const body = await parseJsonSafe(response);
        if (!response.ok) throw new Error(extractApiError(body, `Lỗi ${response.status}`));
        return body as StoresResponse;
      })
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setSelectedStoreId((current) =>
          next.stores.some((store) => store.id === current) ? current : next.stores[0]?.id ?? '',
        );
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [range]);

  const currency = data?.currency ?? 'USD';
  const store = data?.stores.find((item) => item.id === selectedStoreId) ?? null;
  const adsPartial = Boolean(data?.adsDataFrom && data.adsDataFrom > range.startDate);

  return (
    <section className="changeImpactPage admobPage">
      <div className="impactHeader">
        <div>
          <span className="eyebrow"><Store size={13} /> Store</span>
          <h1>Lợi nhuận theo store</h1>
          <p>Chi phí Google Ads và doanh thu AdMob của từng app, gom theo tài khoản nhà phát triển.</p>
        </div>
        <div className="impactActions">
          <label>
            Khoảng thời gian
            <select value={preset} onChange={(event) => setPreset(event.target.value as AdmobPreset)}>
              {ADMOB_PRESETS.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {error ? <div className="error"><AlertCircle size={18} /><span>{error}</span></div> : null}
      {data?.missingExchangeRates.length ? (
        <div className="error">
          <AlertCircle size={18} />
          <span>
            Chưa có tỷ giá để quy đổi {data.missingExchangeRates.map((pair) => pair.replace('_', ' → ')).join(', ')}.
            Chi phí ở đơn vị tiền này chưa được tính vào lãi/lỗ. Quản trị viên cần thêm{' '}
            <code>{data.missingExchangeRates.map((pair) => `EXCHANGE_RATE_${pair}`).join(', ')}</code> vào cấu hình backend.
          </span>
        </div>
      ) : null}
      {adsPartial ? (
        <div className="admobSyncNote">
          Dữ liệu Google Ads trong hệ thống bắt đầu từ {formatDate(data!.adsDataFrom!)}, nên chi phí trước ngày đó chưa được tính.
        </div>
      ) : null}

      {data && !data.stores.length && !loading ? (
        <div className="impactEmpty admobSetup">
          <strong>Chưa có dữ liệu store</strong>
          <p>Cần có dữ liệu AdMob hoặc chiến dịch App trên Google Ads. Store của từng app được lấy từ Google Play trong lần đồng bộ AdMob.</p>
        </div>
      ) : null}

      {data?.stores.length ? (
        <div className="storeCards" role="tablist" aria-label="Chọn store" aria-busy={loading}>
          {data.stores.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={item.id === selectedStoreId}
              className={`impactSummaryCard storeCard ${item.id === selectedStoreId ? 'selected' : ''}`}
              onClick={() => {
                setSelectedStoreId(item.id);
                setExpandedApp('');
              }}
            >
              <span className="storeCardName">{item.name}</span>
              <small>{item.apps.length} app</small>
              <Profit value={item.totals.profit} currency={currency} />
              <dl>
                <div><dt>Doanh thu AdMob</dt><dd>{formatMoney(item.totals.earnings, currency)}</dd></div>
                <div><dt>Chi phí Ads</dt><dd>{formatMoney(item.totals.spend, currency)}</dd></div>
                <div><dt>ROAS</dt><dd>{formatRoas(item.totals.roas)}</dd></div>
              </dl>
            </button>
          ))}
        </div>
      ) : null}

      {store ? (
        <div className="tableWrap admobCard">
          <div className="admobCardHeader">
            <h2>{store.name}</h2>
            <span>Bấm vào một app để xem từng chiến dịch</span>
          </div>
          <div className="admobTableScroll storeTable">
            <table>
              <thead>
                <tr>
                  <th>App</th>
                  <th className="num">Doanh thu AdMob</th>
                  <th className="num">Chi phí Ads</th>
                  <th className="num">Lãi / lỗ</th>
                  <th className="num">ROAS</th>
                  <th className="num">Cài đặt</th>
                  <th className="num">CPI</th>
                </tr>
              </thead>
              <tbody>
                {store.apps.map((app) => {
                  const open = expandedApp === app.appStoreId;
                  return (
                    <Fragment key={app.appStoreId}>
                      <tr
                        className={`admobRow ${open ? 'selected' : ''}`}
                        onClick={() => setExpandedApp(open ? '' : app.appStoreId)}
                      >
                        <td>
                          <div className="admobAppCell">
                            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            <AppIcon name={app.title ?? app.appStoreId} iconUrl={app.iconUrl} />
                            <div>
                              <button
                                type="button"
                                className="admobAppName"
                                aria-expanded={open}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setExpandedApp(open ? '' : app.appStoreId);
                                }}
                              >
                                {app.title ?? app.appStoreId}
                              </button>
                              <small>
                                {app.appStoreId} · {app.campaigns.length ? `${app.campaigns.length} chiến dịch` : 'chưa chạy quảng cáo'}
                                {app.hasAdmob ? '' : ' · chưa có AdMob'}
                              </small>
                            </div>
                          </div>
                        </td>
                        <td className="num strong">{app.hasAdmob ? formatMoney(app.earnings, currency) : '—'}</td>
                        <td className="num">{app.campaigns.length ? formatMoney(app.spend, currency) : '—'}</td>
                        <td className="num"><Profit value={app.profit} currency={currency} /></td>
                        <td className="num">{formatRoas(app.roas)}</td>
                        <td className="num">{app.campaigns.length ? formatInteger(app.installs) : '—'}</td>
                        <td className="num">{formatMoney(app.cpi, currency)}</td>
                      </tr>
                      {open ? (
                        <tr className="storeCampaignRow">
                          <td colSpan={7}>
                            {app.campaigns.length ? (
                              <table className="storeCampaigns">
                                <thead>
                                  <tr>
                                    <th>Chiến dịch</th>
                                    <th>Trạng thái</th>
                                    <th className="num">Chi phí</th>
                                    <th className="num">Cài đặt</th>
                                    <th className="num">CPI</th>
                                    <th className="num">Lượt nhấp</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {app.campaigns.map((campaign) => (
                                    <tr key={`${campaign.customerId}:${campaign.campaignId}`}>
                                      <td>
                                        {campaign.name}
                                        <small>{campaign.accountName ?? campaign.customerId}</small>
                                      </td>
                                      <td>{STATUS_LABELS[campaign.status] ?? campaign.status}</td>
                                      <td className="num">
                                        {campaign.spend === null
                                          ? formatMoney(campaign.spendOriginal, campaign.spendCurrency)
                                          : formatMoney(campaign.spend, currency)}
                                      </td>
                                      <td className="num">{formatInteger(campaign.installs)}</td>
                                      <td className="num">
                                        {campaign.spend !== null && campaign.installs > 0
                                          ? formatMoney(campaign.spend / campaign.installs, currency)
                                          : '—'}
                                      </td>
                                      <td className="num">{formatInteger(campaign.clicks)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : (
                              <div className="admobEmptyChart">App này chưa có chiến dịch Google Ads nào trong các tài khoản bạn được xem.</div>
                            )}
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>Tổng {store.name}</td>
                  <td className="num strong">{formatMoney(store.totals.earnings, currency)}</td>
                  <td className="num strong">{formatMoney(store.totals.spend, currency)}</td>
                  <td className="num"><Profit value={store.totals.profit} currency={currency} /></td>
                  <td className="num">{formatRoas(store.totals.roas)}</td>
                  <td className="num">{formatInteger(store.totals.installs)}</td>
                  <td className="num">{formatMoney(store.totals.cpi, currency)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : null}

      {data?.stores.length ? (
        <p className="admobSyncNote storeNote">
          Doanh thu AdMob gồm cả người dùng tự nhiên, không chỉ người cài từ quảng cáo. "Cài đặt" là số chuyển đổi
          của chiến dịch App trên Google Ads.
        </p>
      ) : null}
    </section>
  );
}
