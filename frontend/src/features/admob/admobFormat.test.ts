import { describe, expect, it } from 'vitest';
import {
  admobPresetRange,
  countryName,
  formatRate,
  percentChange,
  previousRange,
} from './admobFormat';

describe('admobFormat', () => {
  const now = new Date(2026, 11, 10, 9, 0, 0); // 10/12/2026 local time

  it('builds preset ranges that include today', () => {
    expect(admobPresetRange('last7', now)).toEqual({ startDate: '2026-12-04', endDate: '2026-12-10' });
    expect(admobPresetRange('thisMonth', now)).toEqual({ startDate: '2026-12-01', endDate: '2026-12-10' });
    expect(admobPresetRange('lastMonth', now)).toEqual({ startDate: '2026-11-01', endDate: '2026-11-30' });
  });

  it('compares against the same number of days immediately before', () => {
    expect(previousRange({ startDate: '2026-12-04', endDate: '2026-12-10' })).toEqual({
      startDate: '2026-11-27',
      endDate: '2026-12-03',
    });
  });

  it('computes period-over-period change only when the previous value is usable', () => {
    expect(percentChange(120, 100)).toBeCloseTo(0.2);
    expect(percentChange(80, 100)).toBeCloseTo(-0.2);
    expect(percentChange(10, 0)).toBe('new');
    expect(percentChange(0, 0)).toBeNull();
    expect(percentChange(1627, 0.01)).toBe('new');
    expect(percentChange(8.95, 1)).toBeCloseTo(7.95);
    expect(percentChange(null, 5)).toBeNull();
  });

  it('formats rates and unknown countries', () => {
    expect(formatRate(0.1234)).toBe('12.34%');
    expect(formatRate(null)).toBe('—');
    expect(countryName('ZZ')).toBe('Không xác định');
    expect(countryName('VN')).toContain('VN');
  });
});
