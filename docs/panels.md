# Panels

## Tree (activity bar → Seasonal Review)

Vintages newest first, then aggregates and groups, then series. The icon is the worst flag: red for a failed run, orange for QS residual seasonality / spectral seasonal peak / M7 > 1, yellow for other flags, green for none. `Δ` in the description marks a series whose model, outliers, transform or spec changed since the previous vintage. Right-click for X-13 output, re-run, delete vintage.

## Summary table

One row per series for the chosen vintage: status, method, transform, ARIMA, outlier count (hover for the list), AICc, M7 and Q (X-11), QS p-value on the adjusted series, spectral peaks (seasonal / trading day), mean absolute revision from the history spec, drift versus the previous vintage (which fields changed, ΔAICc), and the flags. Click a header to sort, a row to open the series. Filter by id, group or ARIMA; *flagged only*; *changed only*.

| flag | meaning |
|---|---|
| `qs_sa` / `qs_irr` | QS test p < 0.01 on the adjusted / irregular series |
| `peak_seas` / `peak_td` | X-13 found a seasonal / trading-day spectral peak in the SA or irregular |
| `m7`, `q` | X-11 M7 or Q above 1 |
| `nonnormal` | residual normality test p < 0.01 |
| `many_outliers` | five or more outlier regressors |
| `warnings` | `seas()` raised warnings |
| `error`, `spec_unsupported` | run failed / `.spc` could not be imported |

## Series panel

Header: id, vintage selector, method, transform, ARIMA, span, flags, *summary* link, *re-run* button.

**Overview** — original (NSA), seasonally adjusted, trend, forecasts with 95% band; log toggle; last 3/5/10 years; the irregular and the seasonal amount in levels (NSA − SA) below.

**Seasonal / SI** — the seasonal factor (or effect) over time with SI points; then the classic month plot: for each calendar month, SI values as dots and the seasonal factor as a line with its mean, years running left to right within each month. A line that does not follow its dots, or crosses its mean, is where the filter struggles.

**Spectrum** — spectra of the (differenced) original, the adjusted series and the irregular in decibels, with seasonal frequencies (k/12) dotted and trading-day frequencies (0.348, 0.432) dashed. Chips give X-13's peak verdicts; the table lists its peak statistics; a peak in the SA or irregular at a marked frequency means residual seasonality or calendar effects.

**Filters** (SEATS series) — the Wiener-Kolmogorov filter weights of the concurrent (one-sided, end of sample) and symmetric (final, central) estimators for the adjustment and the trend; their squared gains over frequency (1 passes, 0 removes; the gap between the curves is what gets revised as the symmetric filter takes over); the time shift of the concurrent filter (phase delay in months); the infinite-sample WK end filters; and a table of gain at each seasonal frequency. These come from a separate X-13 call with `seats.finite = "yes"` because that option makes the history spec very slow; the estimates themselves are unchanged. X-13 does not table X-11 filter weights.

**Diagnostics** — QS tests for every series X-13 checks (original, adjusted, irregular, residuals, with and without extreme-value adjustment); Ljung-Box, skewness, kurtosis, normality; for X-11 the M1–M11 and Q statistics with one-line meanings, the seasonal and trend filters chosen, the I/S ratio and the F-tests for stable and moving seasonality.

**Model** — ARIMA, likelihood measures, ARMA coefficients, regressors (trading day, holidays, user), outliers with dates, and the `seas()` call that was run.

**Parameters** — three blocks, all under a *change point* box that draws a marker on every chart:

- *Full re-estimation of the frozen model*: the model is frozen at its full-sample form (`seasonal::static()`: ARIMA orders, regressors including detected outliers, transformation) and re-estimated in R on windows ending at each of the last *n* periods (every *step*), either expanding from the first observation or rolling with a fixed width. Every coefficient is plotted with ±2 s.e. against its full-sample value; residual s.d. and Ljung-Box p per window show whether the fit degrades; the table gives latest, first, min, max and, with a change point, the mean before versus after in units of the standard error. Rolling windows keep the two sides from sharing data. Runs on the worker cluster, about half a second per window.
- *X-13 history spec*: what X-13 itself produces on expanding spans when history is on: ARMA and trading-day coefficient paths, AICc, and the out-of-sample forecast errors at 1 and 12 steps ahead. A run of same-signed forecast errors after a date, or errors growing while coefficients drift, is the signature of a model that stopped fitting.
- *Full-sample estimates by vintage*: each coefficient as estimated in every stored vintage, ±2 s.e., with a warning when the ARIMA orders differ between vintages.

**Revisions** — from the history spec: concurrent versus final estimates and their revision for the adjusted series, its month-on-month change, the seasonal factor and the trend, with summary statistics. Across stored vintages, windowed to the last N months (default the history window, 4): the latest minus each earlier vintage, or the vintages overlaid, with mean / mean absolute / max revision per vintage over the window, plus the drift table (model, outliers added/removed, AICc, M7, Q, QS p, mean revision, spec hash) with changed cells highlighted.

**X-13 output** — the HTML output X-13 wrote, in a sandboxed frame.

## Aggregate panel

Header lists the components (click to open) and the direct run's flags.

**Contributions** — stacked bars of each component's contribution to the aggregate's month-on-month change (level or percentage points), seasonal amount (NSA − SA), or revision (history-based: final minus concurrent; vintage-based: this vintage minus the previous), with the indirect aggregate as a line and the direct as markers; top-N components plus *others*; a table of the last 13 periods (for the revision measures: the last N months, default 4, with a window selector). Every decomposition is exact in level units, so multiplicative and additive components mix.

**Direct vs indirect** — NSA sum, indirect SA (sum of component SA) and direct SA (one `seas()` run on the sum), their difference over time and its mean absolute value.

**Residual seasonality** — X-13 run on the indirect SA, the direct SA and (for reference) the NSA sum as if each were an input series: QS on the series, on its extreme-value-adjusted version and on the regARIMA residuals; spectral seasonal peaks; the X-11 F-tests for stable and moving seasonality; Kruskal-Wallis; X-11's *identifiable seasonality* verdict; M7; and the periodograms overlaid with seasonal frequencies marked. Chips summarise: *no residual seasonality* or *seasonality detected*.

**Direct X-13 output** — the direct run's HTML output.
