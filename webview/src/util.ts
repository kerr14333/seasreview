import type { Num } from '../../shared/types';

export function fmt(x: Num | undefined, digits = 3): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '';
  if (!Number.isFinite(x)) return String(x);
  const a = Math.abs(x);
  if (a !== 0 && (a >= 1e6 || a < 1e-3)) return x.toExponential(2);
  if (Number.isInteger(x) && a < 1e6) return String(x);
  return x.toFixed(digits);
}

export function fmtP(p: Num | undefined): string {
  if (p === null || p === undefined) return '';
  if (p < 0.001) return '<0.001';
  return p.toFixed(3);
}

export function pct(x: Num | undefined, digits = 2): string {
  return x === null || x === undefined ? '' : `${x.toFixed(digits)}%`;
}

/** Last `n` entries of an array. */
export function tail<T>(xs: T[], n: number): T[] {
  return xs.slice(Math.max(0, xs.length - n));
}

export function mean(xs: Num[]): number | null {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export function maxAbs(xs: Num[]): number | null {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x)).map(Math.abs);
  return v.length ? Math.max(...v) : null;
}

/** Month number 1-12 from a "YYYY-MM" label. */
export function monthOf(label: string): number {
  return Number(label.slice(5, 7));
}

export function yearOf(label: string): number {
  return Number(label.slice(0, 4));
}

export const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function periodLabel(month: number, period: number): string {
  if (period === 12) return MONTH_ABBR[month - 1] ?? String(month);
  if (period === 4) return `Q${(month - 1) / 3 + 1}`;
  return String(month);
}

/** Dates on and after `from` (inclusive), as index range [start, end). */
export function rangeFrom(dates: string[], from: string): [number, number] {
  const i = dates.findIndex((d) => d >= from);
  return [i < 0 ? dates.length : i, dates.length];
}

/** x-axis range covering the last `months` months of `dates` (YYYY-MM), with half a month of padding. */
export function lastMonths(dates: string[], months: number): [string, string] | undefined {
  if (!dates.length || months <= 0) return undefined;
  const end = dates[dates.length - 1];
  const k = yearOf(end) * 12 + Number(end.slice(5, 7)) - 1 - months;   // month index of the first excluded month
  const start = `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-15`;
  return [start, `${end}-15`];
}

export function lastYears(dates: string[], years: number): [string, string] | undefined {
  if (!dates.length) return undefined;
  const end = dates[dates.length - 1];
  const start = `${yearOf(end) - years}-${end.slice(5, 7)}`;
  return [start, end];
}
