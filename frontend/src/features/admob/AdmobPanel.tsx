import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowDownRight, ArrowUpRight, Coins, RefreshCw, X } from 'lucide-react';
import { apiFetch, extractApiError, parseJsonSafe } from '../../api/client';
import {
  addDays,
  admobPresetRange,
  ADMOB_PRESETS,
  countryName,
  formatInteger,
  formatMoney,
  formatRate,
  percentChange,
  previousRange,
  type AdmobPreset,
} from './admobFormat';

export type AdmobAccount = {
  publisherId: string;
  displayName: string | null;
  currencyCode: string | null;
  reportingTimeZone: string | null;
  status: string;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
  lastSyncStartedAt: string | null;
  lastSyncedAt: string | null;
};

type AdmobStatus = {
  configured: boolean;
  missingConfig: string[];
  accounts: AdmobAccount[];
};

export type AdmobMetrics = {
  adRequests: number;
  matchedRequests: number;
  impressions: number;
  clicks: number;
  estimatedEarnings: number;
  ecpm: number | null;
  matchRate: number | null;
  showRate: number | null;
  ctr: number | null;
};

type AppRow = AdmobMetrics & {
  appId: string;
  appName: string | null;
  platform: string | null;
  appStoreId: string | null;
  iconUrl?: string | null;
};
type DateRow = AdmobMetrics & { date: string };
type CountryRow = AdmobMetrics & { countryCode: string };

type Report<Row> = {
  currencyCode: string | null;
  totals: AdmobMetrics;
  rows: Row[];
};

type ReportBundle = {
  apps: Report<AppRow>;
  days: Report<DateRow>;
  countries: Report<CountryRow>;
  previous: AdmobMetrics;
};

type AdmobPanelProps = {
  canSync: boolean;
};

const COUNTRY_LIMIT = 15;

async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(path, init);
  const body = await parseJsonSafe(response);
  if (!response.ok) throw new Error(extractApiError(body, `Lỗi ${response.status}`));
  return body as T;
}

function reportPath(
  publisherId: string,
  range: { startDate: string; endDate: string },
  groupBy: string,
  appId?: string,
) {
  const query = new URLSearchParams({ publisherId, ...range, groupBy });
  if (appId) query.set('appId', appId);
  return `/admob/report?${query}`;
}

export function AdmobPanel({ canSync }: AdmobPanelProps) {
  const [status, setStatus] = useState<AdmobStatus | null>(null);
  const [publisherId, setPublisherId] = useState('');
  const [preset, setPreset] = useState<AdmobPreset>('last30');
  const [selectedApp, setSelectedApp] = useState<AppRow | null>(null);
  const [data, setData] = useState<ReportBundle | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const account = status?.accounts.find((item) => item.publisherId === publisherId) ?? null;
  const range = useMemo(() => admobPresetRange(preset), [preset]);
  const syncRunning = syncing || account?.lastSyncStatus === 'RUNNING';
  // Connected but the first sync has not discovered any account yet.
  const waitingForAccounts = Boolean(status?.configured && status.accounts.length === 0);

  // Status: configuration and accounts.
  useEffect(() => {
    let cancelled = false;
    getJson<AdmobStatus>('/admob/status')
      .then((next) => {
        if (cancelled) return;
        setStatus(next);
        setPublisherId((current) =>
          next.accounts.some((item) => item.publisherId === current)
            ? current
            : next.accounts[0]?.publisherId ?? '',
        );
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // Poll while a sync runs (or the first sync is still discovering accounts),
  // then reload; give up after ~3 minutes so a failed sync does not poll forever.
  useEffect(() => {
    if (!syncRunning && !waitingForAccounts) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      void getJson<AdmobStatus>('/admob/status')
        .then((next) => {
          const current = next.accounts.find((item) => item.publisherId === publisherId)
            ?? next.accounts[0];
          const finished = current ? current.lastSyncStatus !== 'RUNNING' : attempts >= 45;
          if (finished) {
            window.clearInterval(timer);
            setSyncing(false);
            setReloadKey((key) => key + 1);
          } else {
            setStatus(next);
          }
        })
        .catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [syncRunning, waitingForAccounts, publisherId]);

  // Reports for the selected account, range and app.
  useEffect(() => {
    if (!publisherId) return;
    let cancelled = false;
    const appId = selectedApp?.appId;
    setLoading(true);
    setError('');
    Promise.all([
      getJson<Report<AppRow>>(reportPath(publisherId, range, 'app')),
      getJson<Report<DateRow>>(reportPath(publisherId, range, 'date', appId)),
      getJson<Report<CountryRow>>(reportPath(publisherId, range, 'country', appId)),
      getJson<Report<DateRow>>(reportPath(publisherId, previousRange(range), 'date', appId)),
    ])
      .then(([apps, days, countries, previous]) => {
        if (!cancelled) setData({ apps, days, countries, previous: previous.totals });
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
  }, [publisherId, range, selectedApp?.appId, reloadKey]);

  async function startSync() {
    setError('');
    setSyncing(true);
    try {
      await getJson('/admob/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Without publisherId the backend discovers accounts and syncs all of them.
        body: JSON.stringify(publisherId ? { publisherId } : {}),
      });
    } catch (reason) {
      setSyncing(false);
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const currency = data?.days.currencyCode ?? account?.currencyCode ?? null;
  const totals = data?.days.totals ?? null;

  return (
    <section className="changeImpactPage admobPage">
      <div className="impactHeader">
        <div>
          <span className="eyebrow"><Coins size={13} /> AdMob</span>
          <h1>Doanh thu AdMob</h1>
          <p>
            Doanh thu quảng cáo trong app theo ngày, app và quốc gia.
            {account?.reportingTimeZone ? ` Ngày tính theo múi giờ ${account.reportingTimeZone}.` : ''}
          </p>
        </div>
        {status?.configured ? (
          <div className="impactActions">
            {status.accounts.length > 1 ? (
              <label>
                Tài khoản
                <select
                  value={publisherId}
                  onChange={(event) => {
                    setPublisherId(event.target.value);
                    setSelectedApp(null);
                  }}
                >
                  {status.accounts.map((item) => (
                    <option key={item.publisherId} value={item.publisherId}>
                      {item.displayName ?? item.publisherId}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {status.accounts.length ? (
            <label>
              Khoảng thời gian
              <select value={preset} onChange={(event) => setPreset(event.target.value as AdmobPreset)}>
                {ADMOB_PRESETS.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </label>
            ) : null}
            {canSync ? (
              <button
                className="primaryButton"
                type="button"
                onClick={() => void startSync()}
                disabled={syncRunning}
              >
                <RefreshCw size={15} className={syncRunning ? 'spin' : ''} />
                {syncRunning ? 'Đang đồng bộ…' : 'Đồng bộ AdMob'}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? <div className="error"><AlertCircle size={18} /><span>{error}</span></div> : null}

      {status && !status.configured ? (
        <div className="impactEmpty admobSetup">
          <strong>AdMob chưa được kết nối</strong>
          <p>
            Quản trị viên cần thêm vào cấu hình backend: <code>{status.missingConfig.join(', ')}</code>.
            Xem hướng dẫn trong <code>backend/.env.example</code>.
          </p>
        </div>
      ) : null}

      {status?.configured && !status.accounts.length ? (
        <div className="impactEmpty admobSetup">
          <strong>Chưa có tài khoản AdMob</strong>
          <p>
            {syncRunning
              ? 'Đang lấy dữ liệu từ AdMob, trang sẽ tự cập nhật khi xong.'
              : canSync
                ? 'Backend tự đồng bộ khoảng 1 phút sau khi khởi động. Bấm "Đồng bộ AdMob" để lấy ngay.'
                : 'Backend tự đồng bộ khoảng 1 phút sau khi khởi động, trang sẽ tự cập nhật.'}
          </p>
        </div>
      ) : null}

      {account ? <SyncNote account={account} /> : null}

      {account ? (
        <>
          {selectedApp ? (
            <div className="admobFilterChip">
              <span>Đang xem app: <strong>{selectedApp.appName ?? selectedApp.appId}</strong></span>
              <button type="button" onClick={() => setSelectedApp(null)} aria-label="Bỏ lọc app">
                <X size={14} /> Bỏ lọc
              </button>
            </div>
          ) : null}

          <div className="impactSummary admobKpis" aria-busy={loading}>
            <KpiCard
              label="Doanh thu ước tính"
              value={totals ? formatMoney(totals.estimatedEarnings, currency) : '—'}
              current={totals?.estimatedEarnings}
              previous={data?.previous.estimatedEarnings}
            />
            <KpiCard
              label="Lượt hiển thị"
              value={totals ? formatInteger(totals.impressions) : '—'}
              current={totals?.impressions}
              previous={data?.previous.impressions}
            />
            <KpiCard
              label="eCPM"
              value={totals ? formatMoney(totals.ecpm, currency) : '—'}
              current={totals?.ecpm}
              previous={data?.previous.ecpm}
            />
            <KpiCard
              label="Tỷ lệ khớp"
              value={totals ? formatRate(totals.matchRate) : '—'}
              current={totals?.matchRate}
              previous={data?.previous.matchRate}
            />
          </div>

          <div className="tableWrap admobCard">
            <div className="admobCardHeader">
              <h2>Doanh thu theo ngày</h2>
              <span>{range.startDate} → {range.endDate}</span>
            </div>
            <EarningsChart rows={data?.days.rows ?? []} range={range} currency={currency} />
          </div>

          <div className="admobGrid">
            <div className="tableWrap admobCard">
              <div className="admobCardHeader">
                <h2>Theo app</h2>
                <span>Bấm vào một app để lọc</span>
              </div>
              <AppTable
                rows={data?.apps.rows ?? []}
                currency={currency}
                selectedAppId={selectedApp?.appId ?? null}
                onSelect={(row) => setSelectedApp((current) => (current?.appId === row.appId ? null : row))}
              />
            </div>
            <div className="tableWrap admobCard">
              <div className="admobCardHeader">
                <h2>Theo quốc gia</h2>
                <span>Top {COUNTRY_LIMIT} theo doanh thu</span>
              </div>
              <CountryTable
                rows={(data?.countries.rows ?? []).slice(0, COUNTRY_LIMIT)}
                total={data?.countries.totals.estimatedEarnings ?? 0}
                currency={currency}
              />
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

function SyncNote({ account }: { account: AdmobAccount }) {
  if (account.lastSyncStatus === 'FAILED') {
    return (
      <div className="error">
        <AlertCircle size={18} />
        <span>Lần đồng bộ gần nhất bị lỗi: {account.lastSyncError ?? 'không rõ nguyên nhân'}</span>
      </div>
    );
  }
  if (account.lastSyncStatus === 'RUNNING') {
    return <div className="admobSyncNote">Đang lấy dữ liệu từ AdMob, số liệu sẽ tự cập nhật khi xong.</div>;
  }
  return (
    <div className="admobSyncNote">
      {account.lastSyncedAt
        ? `Cập nhật lần cuối: ${new Date(account.lastSyncedAt).toLocaleString('vi-VN')}. Doanh thu của 1–3 ngày gần nhất có thể còn thay đổi.`
        : 'Chưa đồng bộ lần nào.'}
    </div>
  );
}

function KpiCard({
  label,
  value,
  current,
  previous,
}: {
  label: string;
  value: string;
  current: number | null | undefined;
  previous: number | null | undefined;
}) {
  const change = percentChange(current, previous);
  return (
    <div className="impactSummaryCard admobKpi">
      <span>{label}</span>
      <strong>{value}</strong>
      <em className={change === null ? 'neutral' : change >= 0 ? 'positive' : 'negative'}>
        {change === null ? (
          'Chưa có kỳ trước để so sánh'
        ) : (
          <>
            {change >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
            {`${change >= 0 ? '+' : ''}${(change * 100).toFixed(1)}% so với kỳ trước`}
          </>
        )}
      </em>
    </div>
  );
}

const CHART_HEIGHT = 220;
const CHART_PAD = { top: 12, right: 12, bottom: 26, left: 64 };

function niceMax(value: number) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= value) ?? 10;
  return step * magnitude;
}

function EarningsChart({
  rows,
  range,
  currency,
}: {
  rows: DateRow[];
  range: { startDate: string; endDate: string };
  currency: string | null;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 960;

  // One bar per day of the range, including days with no data.
  const days = useMemo(() => {
    const byDate = new Map(rows.map((row) => [row.date, row]));
    const result: Array<{ date: string; row: DateRow | null }> = [];
    for (let date = range.startDate; date <= range.endDate; date = addDays(date, 1)) {
      result.push({ date, row: byDate.get(date) ?? null });
    }
    return result;
  }, [rows, range]);

  const max = niceMax(Math.max(0, ...days.map((day) => day.row?.estimatedEarnings ?? 0)));
  const plotWidth = width - CHART_PAD.left - CHART_PAD.right;
  const plotHeight = CHART_HEIGHT - CHART_PAD.top - CHART_PAD.bottom;
  const slot = plotWidth / Math.max(days.length, 1);
  const barWidth = Math.max(2, slot - 2); // 2px gap between bars
  const ticks = [0, 0.5, 1].map((ratio) => ratio * max);
  const labelEvery = Math.ceil(days.length / 8);
  const hovered = hover === null ? null : days[hover];

  if (!rows.length) {
    return <div className="admobEmptyChart">Chưa có dữ liệu trong khoảng thời gian này.</div>;
  }

  return (
    <div className="admobChart">
      <svg
        viewBox={`0 0 ${width} ${CHART_HEIGHT}`}
        role="img"
        aria-label={`Biểu đồ doanh thu AdMob theo ngày từ ${range.startDate} đến ${range.endDate}`}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((tick) => {
          const y = CHART_PAD.top + plotHeight - (tick / max) * plotHeight;
          return (
            <g key={tick}>
              <line className="admobGridLine" x1={CHART_PAD.left} x2={width - CHART_PAD.right} y1={y} y2={y} />
              <text className="admobAxis" x={CHART_PAD.left - 8} y={y + 4} textAnchor="end">
                {formatMoney(tick, currency)}
              </text>
            </g>
          );
        })}
        {days.map((day, index) => {
          const value = day.row?.estimatedEarnings ?? 0;
          const height = (value / max) * plotHeight;
          const x = CHART_PAD.left + index * slot + (slot - barWidth) / 2;
          const y = CHART_PAD.top + plotHeight - height;
          const radius = Math.min(4, barWidth / 2, height);
          return (
            <g key={day.date}>
              {height > 0 ? (
                <path
                  className={`admobBar ${hover === index ? 'active' : ''}`}
                  d={`M${x},${y + height} V${y + radius} Q${x},${y} ${x + radius},${y} H${x + barWidth - radius} Q${x + barWidth},${y} ${x + barWidth},${y + radius} V${y + height} Z`}
                />
              ) : null}
              {/* Hit target spans the full slot height, larger than the bar. */}
              <rect
                x={CHART_PAD.left + index * slot}
                y={CHART_PAD.top}
                width={slot}
                height={plotHeight}
                fill="transparent"
                onMouseEnter={() => setHover(index)}
              />
              {index % labelEvery === 0 ? (
                <text className="admobAxis" x={x + barWidth / 2} y={CHART_HEIGHT - 8} textAnchor="middle">
                  {day.date.slice(5).split('-').reverse().join('/')}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {hovered ? (
        <div
          className="admobTooltip"
          style={{ left: `${((CHART_PAD.left + (hover! + 0.5) * slot) / width) * 100}%` }}
        >
          <strong>{hovered.date.split('-').reverse().join('/')}</strong>
          <span>Doanh thu: {formatMoney(hovered.row?.estimatedEarnings ?? 0, currency)}</span>
          <span>Hiển thị: {formatInteger(hovered.row?.impressions ?? 0)}</span>
          <span>eCPM: {formatMoney(hovered.row?.ecpm ?? null, currency)}</span>
        </div>
      ) : null}
    </div>
  );
}

function AppTable({
  rows,
  currency,
  selectedAppId,
  onSelect,
}: {
  rows: AppRow[];
  currency: string | null;
  selectedAppId: string | null;
  onSelect: (row: AppRow) => void;
}) {
  if (!rows.length) return <div className="admobEmptyChart">Chưa có dữ liệu app.</div>;
  return (
    <div className="admobTableScroll">
      <table>
        <thead>
          <tr>
            <th>App</th>
            <th className="num">Doanh thu</th>
            <th className="num">Hiển thị</th>
            <th className="num">eCPM</th>
            <th className="num">Tỷ lệ khớp</th>
            <th className="num">Tỷ lệ hiển thị</th>
            <th className="num">CTR</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.appId}
              className={`admobRow ${selectedAppId === row.appId ? 'selected' : ''}`}
              onClick={() => onSelect(row)}
            >
              <td>
                <div className="admobAppCell">
                  <AppIcon name={row.appName ?? row.appId} iconUrl={row.iconUrl ?? null} />
                  <div>
                    <button type="button" className="admobAppName" onClick={(event) => { event.stopPropagation(); onSelect(row); }}>
                      {row.appName ?? row.appId}
                    </button>
                    <small>{[row.platform, row.appStoreId].filter(Boolean).join(' · ') || row.appId}</small>
                  </div>
                </div>
              </td>
              <td className="num strong">{formatMoney(row.estimatedEarnings, currency)}</td>
              <td className="num">{formatInteger(row.impressions)}</td>
              <td className="num">{formatMoney(row.ecpm, currency)}</td>
              <td className="num">{formatRate(row.matchRate)}</td>
              <td className="num">{formatRate(row.showRate)}</td>
              <td className="num">{formatRate(row.ctr)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Store icon, or the app's initial when there is no icon or it fails to load. */
function AppIcon({ name, iconUrl }: { name: string; iconUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!iconUrl || failed) {
    return <span className="admobAppIcon placeholder" aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '?'}</span>;
  }
  return (
    <img
      className="admobAppIcon"
      src={iconUrl}
      alt=""
      width={36}
      height={36}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

function CountryTable({
  rows,
  total,
  currency,
}: {
  rows: CountryRow[];
  total: number;
  currency: string | null;
}) {
  if (!rows.length) return <div className="admobEmptyChart">Chưa có dữ liệu quốc gia.</div>;
  return (
    <div className="admobTableScroll">
      <table>
        <thead>
          <tr>
            <th>Quốc gia</th>
            <th className="num">Doanh thu</th>
            <th>Tỷ trọng</th>
            <th className="num">eCPM</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const share = total > 0 ? row.estimatedEarnings / total : 0;
            return (
              <tr key={row.countryCode}>
                <td>{countryName(row.countryCode)}</td>
                <td className="num strong">{formatMoney(row.estimatedEarnings, currency)}</td>
                <td>
                  <div className="admobShare" title={formatRate(share)}>
                    <div style={{ width: `${Math.max(share * 100, 1)}%` }} />
                    <span>{formatRate(share)}</span>
                  </div>
                </td>
                <td className="num">{formatMoney(row.ecpm, currency)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
