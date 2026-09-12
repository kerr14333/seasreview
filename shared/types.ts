// JSON written by the seasreview R package (r/seasreview/R/extract.R etc.)
// and the messages exchanged between the extension host and the webview.

export type Num = number | null;
export type Status = 'ok' | 'error' | 'spec_unsupported';
export type Method = 'seats' | 'x11';

export interface Forecast {
  dates: string[];
  fct: Num[];
  lo: Num[];
  hi: Num[];
}

export interface SeriesTables {
  orig: Num[];
  sa: Num[];
  trend: Num[];
  seasonal: Num[];
  irregular: Num[];
  si: Num[];
  sa_amount: Num[];
  fct?: Forecast | null;
}

export interface Spectrum {
  freq: number[];
  orig: Num[] | null;
  sa: Num[] | null;
  irr: Num[] | null;
  peaks: { seas: string[]; td: string[]; tukey_seas: string[]; tukey_td: string[] };
}

export interface Coef {
  name: string;
  est: Num;
  se: Num;
  t: Num;
  p: Num;
}

export interface Outlier extends Coef {
  type: string;
  date: string;
}

export interface Model {
  arima: string | null;
  aic: Num;
  aicc: Num;
  bic: Num;
  loglik: Num;
  nobs: Num;
  nreg: Num;
  coef: Coef[];
  regressors: Coef[];
  outliers: Outlier[];
  outlier_labels: string[];
}

export interface Diagnostics {
  qs: Record<string, [Num, Num]> | null;
  lbq: Record<string, Num[]>;
  normality: { skewness: Num; kurtosis: Num; test: Num };
  m: Record<string, Num> | null;
  q: Num | null;
  q2: Num | null;
  m_fail: string | null;
  x11: {
    seasonalma: string;
    trendma: string;
    finaltrendma: string;
    sfmsr: string;
    f_seasonal: Num;
    f_moving: Num;
    kw: Num;
    idseasonal: string;
  } | null;
  spc: Record<string, Record<string, Num | Num[] | string | string[]> | null>;
  samode: string;
  finmode: string;
  flags: string[];
}

export interface HistoryParams {
  arma: Record<string, Num[]> | null;
  td: Record<string, Num[]> | null;
  loglik: Num[] | null;
  aicc: Num[] | null;
  fcst: Record<string, { lead: number; forecast: Num[] | null; error: Num[] | null }> | null;
}

export interface History {
  /** Window the history spec was run for (last N months); null = X-13's full span. */
  months?: number | null;
  params?: HistoryParams | null;
  dates: string[];
  rev_units: 'pct' | 'level';
  sa_conc: Num[];
  sa_final: Num[];
  sa_rev: Num[];
  sa_rev_level: Num[];
  chng_conc: Num[];
  chng_final: Num[];
  chng_rev: Num[];
  sf_conc: Num[];
  sf_final: Num[];
  sf_rev: Num[];
  trend_conc: Num[];
  trend_final: Num[];
  trend_rev: Num[];
  summary: {
    n: number;
    mean_abs_rev: Num;
    mean_rev: Num;
    max_abs_rev: Num;
    mean_abs_chng_rev: Num;
    mean_abs_rev_level: Num;
  };
}

export interface Filters {
  source: string;
  period: number;
  conc: { lags: number[]; sa: Num[]; trend: Num[]; eff_length: { sa: number | null; trend: number | null } } | null;
  sym: { lags: number[]; sa: Num[]; trend: Num[]; centre: number } | null;
  gain: { freq: number[]; sa_conc: Num[]; sa_sym: Num[]; trend_conc: Num[]; trend_sym: Num[] } | null;
  shift: { freq: number[]; sa_conc: Num[]; trend_conc: Num[] } | null;
  wk_end: { lags: number[]; trend: Num[] | null; sa: Num[] | null; seasonal: Num[] | null; irregular: Num[] | null } | null;
}

export interface Bundle {
  schema: number;
  id: string;
  vintage: string;
  run_at: string;
  status: Status;
  error: string | null;
  group: string | null;
  method: Method;
  transform: string;
  mode: 'mult' | 'add';
  spec_hash: string;
  spec_call: string;
  period: number;
  dates: string[];
  n: number;
  series: SeriesTables;
  si_source: 'd8' | 'derived';
  spectrum: Spectrum | null;
  model: Model;
  diagnostics: Diagnostics;
  history: History | null;
  filters?: Filters | null;
  udg: Record<string, unknown>;
  warnings: string[];
}

export interface IndexRow {
  id: string;
  group: string | null;
  status: Status;
  error: string | null;
  method?: Method;
  transform?: string;
  mode?: string;
  start?: string;
  end?: string;
  n?: number;
  arima?: string | null;
  aicc?: Num;
  n_outliers?: number;
  outliers?: string[];
  n_reg?: number;
  m7?: Num;
  q?: Num;
  q2?: Num;
  qs_sa?: Num;
  qs_sa_p?: Num;
  peaks_seas?: string;
  peaks_td?: string;
  normality_p?: Num;
  has_history?: boolean;
  hist_mean_abs_rev?: Num;
  hist_max_abs_rev?: Num;
  spec_hash?: string;
  flags: string[];
  warnings?: string[];
}

export interface VintageIndex {
  schema: number;
  vintage: string;
  run_at: string;
  n: number;
  rows: IndexRow[];
}

export interface DriftRow extends Partial<IndexRow> {
  id?: string;
  vintage: string;
  changed?: {
    status?: boolean;
    method?: boolean;
    transform?: boolean;
    mode?: boolean;
    arima?: boolean;
    outliers?: boolean;
    spec_hash?: boolean;
    n_reg?: boolean;
    outliers_added?: string[];
    outliers_removed?: string[];
    any?: boolean;
  } | null;
  delta?: Record<string, Num> | null;
}

export interface Drift {
  schema: number;
  generated_at: string;
  vintages: string[];
  series: Record<string, DriftRow[]>;
}

/** Output of sr_param_history(): the frozen model re-estimated on windows. */
export interface ParamHistory {
  schema: number;
  id: string;
  vintage: string;
  run_at: string;
  model: string;
  method: Method;
  window: 'expanding' | 'rolling';
  width?: number | null;
  step: number;
  dates: string[];
  starts: string[];
  status: string[];
  nobs: Num[];
  aicc: Num[];
  loglik: Num[];
  resid_sd: Num[];
  lbq_p: Num[];
  coef: Record<string, { est: Num[]; se: Num[] }>;
  errors: string[];
}

/** One coefficient's full-sample estimate in one vintage. */
export interface VintageCoef {
  vintage: string;
  arima: string | null;
  end: string;
  coef: Record<string, { est: Num; se: Num }>;
}

export interface ResidualSeasonality {
  error?: string;
  n?: number;
  qs?: { series: [Num, Num] | null; series_evadj: [Num, Num] | null; residuals: [Num, Num] | null };
  peaks_seas?: string[];
  peaks_td?: string[];
  f_stable?: Num[] | null;
  f_moving?: Num[] | null;
  kruskal_wallis?: Num[] | null;
  idseasonal?: string;
  m7?: Num;
  spectrum?: { freq: number[]; db: Num[] } | null;
  arima?: string;
  flag?: boolean;
}

export interface RevisionContrib {
  prev_vintage?: string;
  dates: string[];
  components: Record<string, Num[]>;
  indirect: Num[];
  direct: Num[] | null;
}

export interface Aggregate {
  schema: number;
  id: string;
  vintage: string;
  run_at: string;
  status: 'ok' | 'error';
  error?: string;
  components: string[];
  missing_components: string[];
  period: number;
  dates: string[];
  nsa_sum: Num[];
  indirect: { sa: Num[]; seasonal_amount: Num[]; implied_factor: Num[] };
  direct: {
    sa: Num[];
    trend: Num[];
    seasonal_amount: Num[];
    method: Method;
    arima: string | null;
    flags: string[];
  } | null;
  direct_error: string | null;
  diff: Num[];
  contrib: {
    mom: Record<string, Num[]>;
    mom_pct: Record<string, Num[]>;
    mom_total: Num[];
    seasonal: Record<string, Num[]>;
    seasonal_total: Num[];
    revision_history: RevisionContrib | null;
    revision_vintage: RevisionContrib | null;
  };
  component_sa: Record<string, Num[]>;
  component_orig: Record<string, Num[]>;
  residual_seasonality?: { indirect: ResidualSeasonality; direct: ResidualSeasonality | null; nsa: ResidualSeasonality } | null;
}

// ---- messages: extension host -> webview -------------------------------------

export interface VintageSeriesItem {
  vintage: string;
  dates: string[];
  sa: Num[];
  seasonal: Num[];
  trend: Num[];
  arima: string | null;
}

export type SeriesTab = 'overview' | 'seasonal' | 'spectrum' | 'filters' | 'diagnostics' | 'model' | 'parameters' | 'revisions' | 'output';

export interface SummaryPayload {
  view: 'summary';
  vintage: string;
  vintages: string[];
  index: VintageIndex;
  prevVintage: string | null;
  drift: Record<string, DriftRow> | null; // this vintage's drift row per id
  aggregates: string[];
}

export interface SeriesPayload {
  view: 'series';
  vintage: string;
  vintages: string[];
  bundle: Bundle;
  driftRows: DriftRow[];
  params: ParamHistory | null;
  vintageCoefs: VintageCoef[];
  paramsRunning?: boolean;
  tab?: SeriesTab;
}

export interface AggregatePayload {
  view: 'aggregate';
  vintage: string;
  vintages: string[];
  aggregate: Aggregate;
  direct: Bundle | null;
}

export type ViewPayload = SummaryPayload | SeriesPayload | AggregatePayload;

export type HostMessage =
  | { type: 'init'; payload: ViewPayload }
  | { type: 'vintageSeries'; id: string; items: VintageSeriesItem[] }
  | { type: 'output'; html: string; key: string };

// ---- messages: webview -> extension host -------------------------------------

export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'openSeries'; vintage: string; id: string; tab?: SeriesTab }
  | { type: 'openAggregate'; vintage: string; id: string }
  | { type: 'openSummary'; vintage: string }
  | { type: 'loadVintage'; vintage: string }
  | { type: 'loadVintageSeries'; id: string }
  | { type: 'loadOutput'; vintage: string; id: string; sub?: string; key: string }
  | { type: 'runSeries'; id: string; vintage: string }
  | { type: 'openSpec'; id: string }
  | { type: 'runParams'; id: string; vintage: string; n: number; step: number; window: 'expanding' | 'rolling'; width: number }
  | { type: 'rendered'; view: string; plots: number; errors: string[] };

export const FLAG_LABELS: Record<string, string> = {
  error: 'run failed',
  spec_unsupported: 'spec not importable',
  qs_sa: 'QS: residual seasonality in SA (p<0.01)',
  qs_irr: 'QS: residual seasonality in irregular (p<0.01)',
  peak_seas: 'spectral seasonal peak in SA/irregular',
  peak_td: 'spectral trading-day peak in SA/irregular',
  m7: 'M7 > 1 (identifiable seasonality doubtful)',
  q: 'Q > 1',
  nonnormal: 'residuals non-normal (p<0.01)',
  many_outliers: '5+ outliers',
  warnings: 'seasonal() warnings',
};
