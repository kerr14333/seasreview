# The `seasreview` R package

Use these functions to create the JSON files that the Seasonal Review extension reads. For the project-file workflow, see [Workflow](workflow.md).

## Minimal run

From the repository root, this example runs against the bundled synthetic project.

```r
library(seasreview)

p <- sr_load("examples/synthetic/seasreview.R")
sr_series_ids(p)
sr_run(p, ids = c("mfg", "retail"), vintage = "2026-08", workers = 1)
sr_param_history(p, "mfg", "2026-08", n = 12, step = 1,
                 window = "expanding", workers = 1)
sr_stop_cluster()
```

The run requires R package dependencies and a working X-13 binary. If X-13 is missing, use `sr_ping()` to confirm what the package can see.

## Project functions

| function | signature | notes |
|---|---|---|
| `sr_project()` | `sr_project(specs = NULL, spc_dir = NULL, data = NULL, method = c("seats", "x11"), aggregates = list(), history = TRUE, out_dir = ".seasreview", groups = NULL, workers = NULL, filters = TRUE)` | returns an `sr_project`; `specs` or `spc_dir` is required |
| `sr_load()` | `sr_load(path = "seasreview.R", refresh = FALSE)` | evaluates the project file in its folder and caches by modification time |
| `sr_specs()` | `sr_specs(project, refresh = FALSE)` | returns resolved R and `.spc` specs with `source` and `spec_hash` attributes |
| `sr_series_ids()` | `sr_series_ids(project)` | returns names from `sr_specs()` |
| `sr_vintages()` | `sr_vintages(project)` | lists stored vintages, oldest first |
| `sr_spc_args()` | `sr_spc_args(file)` | imports a native `.spc`; referenced series and regressor files are read relative to the spec |
| `read_wide_csv()` | `read_wide_csv(path)` | reads a wide CSV into a named list of monthly or quarterly `ts` objects |

`read_wide_csv()` accepts `YYYY-MM-DD`, `YYYY-MM`, or `YYYY-Qn` dates in the first column. Other columns become series. Leading and trailing `NA` rows are trimmed per series.

The default history setting is:

```r
list(enabled = TRUE, months = 4, start = NULL)
```

`months` limits X-13 history analysis to the last N months of a monthly series. `months = 0`, `NA`, `Inf`, or another non-positive value uses X-13's full default span. An explicit `start`, such as `"2024.jan"`, overrides `months`. Bundles carry `history$months`; it is `null` for full-span history or an explicit start date.

## Run functions

| function | signature | writes |
|---|---|---|
| `sr_run()` | `sr_run(project, ids = NULL, vintage = NULL, history = NULL, finalize = TRUE, workers = NULL, filters = NULL)` | per-series bundles, rows, and X-13 HTML output |
| `sr_finalize()` | `sr_finalize(project, vintage)` | `index.json`, aggregate files, and `drift.json` |
| `sr_index()` | `sr_index(project, vintage)` | `<out_dir>/vintages/<vintage>/index.json` |
| `sr_aggregate()` | `sr_aggregate(project, vintage, ids = NULL)` | `<out_dir>/vintages/<vintage>/aggregates/<agg>.json` and the direct aggregate bundle |
| `sr_drift()` | `sr_drift(project)` | `<out_dir>/drift.json` |

`sr_run()` uses all series when `ids = NULL`. `vintage = NULL` works only when the first spec embeds `x`; projects that use `data(vintage)` need an explicit vintage label.

Set `finalize = FALSE` for chunked runs, then call `sr_finalize(project, vintage)`.

## Added `seas()` arguments

`sr_run()` preserves your spec arguments and supplies `x` from `data(vintage)` when project data has that id. It adds table saves before calling `seasonal::seas()`.

For SEATS:

```r
seats.save = c("s10", "s11", "s12", "s13", "s16", "s18", "wkf")
spectrum.save = c("sp0", "s1s", "s2s")
forecast.save = "fct"
out = TRUE
```

For X-11:

```r
x11.save = c("d8", "d9", "d10", "d11", "d12", "d13", "d16", "e18")
spectrum.save = c("sp0", "sp1", "sp2")
forecast.save = "fct"
out = TRUE
```

With history on:

```r
history.estimates = c("sadj", "sadjchng", "seasonal", "trend",
                      "arma", "td", "aic", "fcst")
history.save = c("sae", "sar", "che", "chr", "sfe", "sfr",
                 "tre", "trr", "amh", "tdh", "lkh", "fch")
```

When a monthly run has a positive `history$months` and no explicit `history.start`, the package sets `history.start` to N months before the end of the series. `history.fstep` defaults to `1` for windows shorter than 13 months and to `c(1, 12)` otherwise.

For SEATS filters, `sr_run()` can make a second call with history removed, finite-sample filter tables saved, and `seats.finite = "yes"` if you did not set it. The project default is `filters = TRUE`; passing `filters = NULL` uses that project setting.

## Runtime limits

`sr_patch_x13(timeout = getOption("seasreview.x13_timeout", 300))` patches the `seasonal` X-13 launcher. `sr_run()` calls it in the main process and on workers. Set `options(seasreview.x13_timeout = 0)` to leave `seasonal` untouched.

Timed-out series are retried once. Some X-13 history failures are retried with the unsupported history estimate removed, and then without history if needed. Those fallbacks are recorded as warnings.

`sr_default_workers()` returns all cores but one, capped at 12. `workers = 1` runs sequentially. Parallel runs use a cached PSOCK cluster; stop it with `sr_stop_cluster()`.

## Single-model helpers

| function | signature | notes |
|---|---|---|
| `sr_extract()` | `sr_extract(m, id, vintage, group = NA_character_, spec = NULL, method = NULL, warnings = character(), filters_model = NULL)` | turns a `seas` object into a bundle list; missing save tables leave sections `NULL` |
| `sr_push()` | `sr_push(m, id, project = sr_load(), vintage = NULL, finalize = TRUE)` | writes a console `seas` object into a vintage and finalizes by default |
| `sr_param_history()` | `sr_param_history(project, id, vintage, n = 60L, step = 1L, window = c("expanding", "rolling"), width = 120L, workers = NULL)` | writes frozen-model re-estimation results under `params/` |
| `residual_seasonality()` | `residual_seasonality(x)` | runs X-13/X-11 diagnostics on an already adjusted `ts` |
| `sr_ping()` | `sr_ping()` | prints one JSON line with package, `seasonal`, X-13, and R information |
| `sr_describe()` | `sr_describe(path = "seasreview.R")` | prints one JSON line with project facts for the extension |
| `ts_dates()` | `ts_dates(x)` | returns `YYYY-MM` labels for a `ts`; quarterly labels use the first month of the quarter |

`sr_param_history()` freezes the full-sample model with `seasonal::static()` and re-estimates it on expanding or rolling windows. Rolling windows drop outlier regressors dated outside the window.

`residual_seasonality()` trims leading and trailing missing values. It returns `list(error = "too few observations")` for fewer than three years of data, and `list(error = ...)` when X-13 fails.

## Files and schemas

A successful series run writes:

```text
<out_dir>/vintages/<vintage>/<id>.json
<out_dir>/vintages/<vintage>/<id>.out.html
<out_dir>/vintages/<vintage>/rows/<id>.json
```

Finalization adds:

```text
<out_dir>/vintages/<vintage>/index.json
<out_dir>/vintages/<vintage>/aggregates/<agg>.json
<out_dir>/vintages/<vintage>/aggregates/<agg>.direct.json
<out_dir>/drift.json
```

`sr_param_history()` writes:

```text
<out_dir>/vintages/<vintage>/params/<id>.json
```

JSON uses `null` for missing values and 8 significant digits for numbers.

| file | main fields |
|---|---|
| series bundle | `schema`, `id`, `vintage`, `run_at`, `status`, `error`, `group`, `method`, `transform`, `mode`, `spec_hash`, `spec_call`, `period`, `dates`, `n`, `series`, `si_source`, `spectrum`, `model`, `diagnostics`, `history`, `filters`, `udg`, `warnings` |
| `index.json` | one compact row per series, used by the tree and Summary table |
| aggregate file | `components`, `missing_components`, `nsa_sum`, `indirect`, `direct`, `direct_error`, `diff`, `contrib`, `component_sa`, `component_orig`, `residual_seasonality` |
| `drift.json` | `schema`, `generated_at`, `vintages`, and `series` rows with `changed` and `delta` values |
| params file | `schema`, `id`, `vintage`, `run_at`, `model`, `method`, `window`, `width`, `step`, `dates`, `starts`, `status`, `nobs`, `aicc`, `loglik`, `resid_sd`, `lbq_p`, `coef`, `errors` |

History bundles include `history$months`, `dates`, concurrent and final estimates, revisions for SA, SA change, seasonal factor, trend, and a `summary` with mean, mean absolute, and max revision measures. See [Panels](panels.md) for how the extension displays them.

Aggregate `contrib$revision_history` is final minus concurrent SA from the history spec. `contrib$revision_vintage` is current vintage minus previous vintage and includes `prev_vintage`.

## Package test command

```sh
Rscript -e 'testthat::test_local("r/seasreview")'
```
