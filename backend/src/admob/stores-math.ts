// Pure helpers for the per-store profit view.

/**
 * Convert between currencies. Same currency needs no rate; otherwise
 * EXCHANGE_RATE_<FROM>_<TO> (or the inverse pair) must be set, e.g.
 * EXCHANGE_RATE_USD_VND=25400. Returns null when no rate is configured.
 */
export function convertCurrency(
  amount: number,
  from: string | null,
  to: string,
  env: Record<string, string | undefined> = process.env,
): number | null {
  const source = (from || to).toUpperCase();
  const target = to.toUpperCase();
  if (source === target) return amount;
  const direct = Number(env[`EXCHANGE_RATE_${source}_${target}`]);
  if (Number.isFinite(direct) && direct > 0) return amount * direct;
  const inverse = Number(env[`EXCHANGE_RATE_${target}_${source}`]);
  if (Number.isFinite(inverse) && inverse > 0) return amount / inverse;
  return null;
}

export type ProfitTotals = {
  earnings: number;
  spend: number;
  installs: number;
  profit: number;
  roas: number | null;
  cpi: number | null;
};

export function profitTotals(earnings: number, spend: number, installs: number): ProfitTotals {
  return {
    earnings,
    spend,
    installs,
    profit: earnings - spend,
    roas: spend > 0 ? earnings / spend : null,
    cpi: installs > 0 ? spend / installs : null,
  };
}

export function sumTotals(items: Array<{ earnings: number; spend: number; installs: number }>): ProfitTotals {
  return profitTotals(
    items.reduce((sum, item) => sum + item.earnings, 0),
    items.reduce((sum, item) => sum + item.spend, 0),
    items.reduce((sum, item) => sum + item.installs, 0),
  );
}
