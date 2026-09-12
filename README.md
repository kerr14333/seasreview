# Seasonal Review — Positron extension for X-13ARIMA-SEATS output

Review hundreds of seasonally adjusted series produced with the R `seasonal`
package from inside Positron: plots (NSA/SA/trend, seasonal factors and SI
ratios, spectra), diagnostic and model tables, the raw X-13 output, revisions
(X-13 `history` spec plus drift across stored monthly vintages) and aggregate
analysis (direct vs indirect adjustment, per-component contributions).

Two parts:

| part | where | job |
|---|---|---|
| R package `seasreview` | `r/seasreview` | runs `seas()` per series in **your Positron R console**, writes JSON bundles under `.seasreview/` |
| Positron extension | `src/`, `webview/` | tree of vintages/series, Summary table, Series and Aggregate panels (React + Plotly) |

Big data never crosses the console: R writes files, the extension reads them.
Runs are chunked (default 10 series per console call, more when parallel) so
the console stays usable and a run can be cancelled between chunks. Inside
each chunk the series run on a **parallel worker cluster** (all cores but one
by default; `workers` in `sr_project()` / `sr_run()`, or the
`seasreview.workers` setting).

## Setup

Step-by-step install (prerequisites, `.vsix`, R package, first project,
troubleshooting): **https://kerr14333.github.io/seasreview/** (source in `docs/`). Short version:

1. Build the extension: `npm install && npm run build`, then either press F5
   (launches Positron on `example/`) or `npm run package` and install the
   `.vsix` in Positron (Extensions → … → Install from VSIX).
2. Install the R package into your R library, either from the command palette
   ("Seasonal Review: Install R Package", which runs `install.packages()` in
   the console) or in R:

   ```r
   install.packages("r/seasreview", repos = NULL, type = "source")
   ```

3. Put a `seasreview.R` in your workspace (see `example/seasreview.R`):

   ```r
   seasreview::sr_project(
     specs   = "specs.R",      # named list of seas() argument lists
     spc_dir = "specs",        # and/or a folder of native .spc files
     data    = function(vintage) seasreview::read_wide_csv(sprintf("data/%s.csv", vintage)),
     method  = "seats",        # default when a spec names neither x11 nor seats
     aggregates = list(total = c("mfg", "constr", "retail")),
     history = TRUE
   )
   ```

   `specs.R` returns a named list; each element is the argument list of one
   `seas()` call. `x` may be omitted, in which case `data(vintage)` supplies
   the series by id. A spec containing `x11 = ""` runs X-11.

4. "Seasonal Review: Run Vintage" → pick a vintage label (normally the last
   data month, e.g. `2026-08`) and whether to run the history spec. Progress is
   shown in a notification; the console prints one line per series.

## Using it

- **Tree** (activity bar → Seasonal Review): vintages, aggregates, groups,
  series. Icon = worst flag; `Δ` marks series whose model/outliers/spec changed
  since the previous vintage.
- **Summary**: sortable table of every series with ARIMA, outliers, AICc,
  M7/Q (X-11), QS p-value, spectral peaks, mean |revision|, drift vs previous
  vintage, flags. Filter, flagged-only, changed-only.
- **Series**: Overview (NSA/SA/trend + forecast), Seasonal/SI (factor over time
  and SI by month), Spectrum (original/SA/irregular with seasonal and TD
  frequencies), Filters (SEATS only: concurrent vs symmetric Wiener-Kolmogorov
  weights, squared gains, time shift of the concurrent filter, WK end filters;
  from a separate `seats.finite = "yes"` call because X-13 recomputes those
  filters for every history span otherwise), Diagnostics (QS, Ljung-Box,
  normality, M/Q, X-11 filters),
  Model (coefficients, regressors, outliers, the `seas()` call), Parameters
  (frozen-model re-estimation on expanding/rolling windows with ±2 s.e., a
  change-point marker, X-13 coefficient/AICc/forecast-error histories,
  estimates by vintage), Revisions
  (concurrent vs final from the history spec; SA/seasonal/trend overlaid across
  vintages; model drift table), X-13 output (the HTML X-13 wrote).
- **Aggregate**: direct vs indirect SA and their gap; stacked contributions of
  each component to the aggregate's month-on-month change, seasonal amount,
  and revision (history- or vintage-based); residual-seasonality tests on the
  indirect total (QS, spectral peaks, X-11 F-tests, periodogram); direct
  run's X-13 output.
- `seasreview::sr_push(m, "id")` exports a `seas` object you fitted by hand in
  the console into the current vintage so it shows up next to the batch.

## Files written

```
.seasreview/
  drift.json                       every series × vintage: model, outliers, diagnostics, what changed
  vintages/<vintage>/
    index.json                     one summary row per series (what Summary/tree read)
    <id>.json                      full bundle: series, spectrum, model, diagnostics, history, udg
    <id>.out.html                  raw X-13 output
    rows/<id>.json                 the index row (index.json is rebuilt from these)
    params/<id>.json               parameter history (Parameters tab)
    aggregates/<agg>.json          contributions, direct vs indirect, residual seasonality
    aggregates/<agg>.direct.json   the direct run as a normal bundle
```

## CES example (real BLS specs)

`example-ces/` reproduces BLS's own first-preliminary seasonal adjustment of
the Current Employment Statistics all-employees series from the public inputs
at <https://www.bls.gov/web/empsit/cesseasadj.htm>:

```sh
cd example-ces
BLS_CONTACT_EMAIL=you@example.com Rscript fetch_ces.R 3   # 3 vintages
```

BLS refuses anonymous downloads, hence the e-mail (it goes into the
User-Agent). The script downloads the spec zips and the CES employment flat
files, writes sanitised `.spc` files plus their data under `specs/`, one wide
CSV per vintage under `data/` (later vintages truncated month by month; data
revisions are not replayed), and `meta.R` with the composites (BLS "CO"
series, used as aggregates) and supersector groups. `specs_seats.R` adds a
`_seats` twin of every spec so X-11 (as BLS runs it) and SEATS can be compared
series by series, including the Filters tab.

A `total_nonfarm` aggregate sums the basic series the way BLS does: nested
series that BLS publishes separately (Motor vehicles and parts, Commercial
banking, Temporary help services) are excluded, and the two "construction of
buildings" composites whose component specs are not published are run
directly from their composite specs. With that, the NSA sum matches the
published CEU0000000001 to rounding, and the indirect SA differs from the
published CES0000000001 by about 20 thousand on average (0.01%), with
month-to-month changes within about 20 thousand of the published ones.
Remaining differences come from BLS's prior adjustments (strikes), manual
outliers and specialty-trade raking, and from published history that was
adjusted with earlier, longer data spans.

## Runtime notes

- `sr_run()` replaces `seasonal`'s X-13 launcher with one that gives the
  binary an empty stdin and a time limit (`options(seasreview.x13_timeout = 300)`
  seconds, `0` disables). With several workers running X-13 concurrently on
  Windows we saw processes block forever; a timed-out series is retried once,
  then recorded as `status = "error"`. The patch is applied on the master and
  on every worker.
- The history spec roughly triples a series' run time; the SEATS filters call
  adds ~3 s per series. Both are per-project switches (`history`, `filters`).

## Development

- `npm run watch` rebuilds `dist/` on change; `npm run typecheck`; `npm test`
  (vitest on the pure helpers).
- R: `Rscript -e 'testthat::test_local("r/seasreview")'` (needs `seasonal`,
  `x13binary`, `jsonlite`, `digest`, `withr`, `testthat`).
- `example/make_data.R` regenerates the demo data (two vintages) and the
  demo `.spc`.
- Setting `SEASREVIEW_SELFTEST=<log file>` before launching Positron makes the
  extension ping R, describe the project and run a three-series vintage named
  `selftest`, appending JSON lines to the log.

## Flags

| flag | meaning |
|---|---|
| `qs_sa` / `qs_irr` | QS test p < 0.01 on the adjusted / irregular series |
| `peak_seas` / `peak_td` | X-13 found a seasonal / trading-day spectral peak in SA or irregular |
| `m7`, `q` | X-11 M7 or Q above 1 |
| `nonnormal` | residual normality test p < 0.01 |
| `many_outliers` | five or more outlier regressors |
| `warnings` | `seas()` raised warnings (hover the count in the series header) |
| `error`, `spec_unsupported` | run failed / `.spc` could not be imported |
