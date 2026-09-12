<img src="media/icon.png" alt="Seasonal Review logo: a capybara in a bowtie" width="96" align="right">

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

1. Install the extension from the `.vsix` attached to the latest
   [GitHub release](https://github.com/kerr14333/seasreview/releases):
   Positron → Extensions → … → Install from VSIX. (From source:
   `npm install && npm run build`, then F5 opens Positron on
   `examples/synthetic/`; `npm run package` builds the `.vsix`.)
2. Open a folder with a `seasreview.R` in it. The extension offers to install
   the bundled R package into your R library, CRAN dependencies included
   (`seasonal`, `x13binary`, `jsonlite`, `digest`, `withr`); the same thing is
   "Seasonal Review: Install R Package" in the command palette, or in R:

   ```r
   install.packages("r/seasreview", repos = NULL, type = "source")
   ```

3. Put a `seasreview.R` in your workspace (see `examples/synthetic/seasreview.R`):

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
   data month, e.g. `2026-08`) and the revisions window: the X-13 history spec
   runs for the last N months (default 4, setting `seasreview.historyMonths`),
   for the full span, or not at all. Progress is shown in a notification; the
   console prints one line per series.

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

## Examples

The extension and the R package know nothing about any particular dataset;
`examples/` only shows how to set a project up.

- `examples/synthetic/` — ten made-up monthly series, each with a different
  kind of seasonality and planted outliers (see its README), two vintages, one
  aggregate; runs in under a minute. F5 opens it.
- `examples/ces/` — BLS Current Employment Statistics rebuilt from the public
  first-preliminary spec files (128 X-11 series plus SEATS twins, BLS
  composites and a total-nonfarm aggregate, BLS prior adjustments applied to
  the inputs). See https://kerr14333.github.io/seasreview/ces-example.html
  for how it is assembled and how close the indirect total gets to the
  published one.

## Runtime notes

- `sr_run()` replaces `seasonal`'s X-13 launcher with one that gives the
  binary an empty stdin and a time limit (`options(seasreview.x13_timeout = 300)`
  seconds, `0` disables). With several workers running X-13 concurrently on
  Windows we saw processes block forever; a timed-out series is retried once,
  then recorded as `status = "error"`. The patch is applied on the master and
  on every worker.
- The history spec over X-13's full span roughly triples a series' run time;
  over the default 4-month window it costs about as much as a plain run. The
  SEATS filters call adds ~3 s per series. Both are per-project switches
  (`history`, `filters`).

## Development

- `npm run watch` rebuilds `dist/` on change; `npm run typecheck`; `npm test`
  (vitest on the pure helpers).
- R: `Rscript -e 'testthat::test_local("r/seasreview")'` (needs `seasonal`,
  `x13binary`, `jsonlite`, `digest`, `withr`, `testthat`).
- `examples/synthetic/make_data.R` regenerates the demo data (two vintages)
  and the demo `.spc`.
- Releases: `git tag v0.1.1 && git push origin v0.1.1` makes GitHub Actions
  build the `.vsix` and the R source tarball and attach them to a release
  (`.github/workflows/release.yml`); `ci.yml` runs typecheck, tests and the R
  tests on every push.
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
