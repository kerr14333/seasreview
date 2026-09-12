# The `seasreview` R package

Everything the extension shows is produced by plain R functions you can also call yourself, in a script or on a server.

```r
library(seasreview)
p <- sr_load("seasreview.R")            # evaluate the project file (cached on mtime)
sr_series_ids(p)                        # ids from specs.R and/or the .spc folder
sr_run(p, vintage = "2026-08")          # run everything, write .seasreview/vintages/2026-08/
sr_run(p, ids = c("mfg", "retail"), vintage = "2026-08", history = FALSE, workers = 4)
sr_param_history(p, "mfg", "2026-08", n = 60, step = 1, window = "rolling", width = 120)
sr_push(seas(AirPassengers), "air", project = p, vintage = "2026-08")   # export a console model
sr_stop_cluster()                       # release the worker cluster
```

| function | does |
|---|---|
| `sr_project()` | defines a project (see [Workflow](workflow.md)) |
| `sr_load(path)` | evaluates a project file with the working directory set to its folder |
| `sr_specs(p)`, `sr_series_ids(p)` | the resolved `seas()` argument lists; `.spc` files are translated with `import.spc()` |
| `sr_run(p, ids, vintage, history, finalize, workers, filters)` | runs `seas()` per series and writes bundles; `finalize = FALSE` for chunked runs, then `sr_finalize()` |
| `sr_finalize(p, vintage)` | `sr_index()` + `sr_aggregate()` + `sr_drift()` |
| `sr_aggregate(p, vintage)` | direct vs indirect, contributions, residual seasonality, per aggregate |
| `sr_drift(p)` | every series × vintage with what changed |
| `sr_param_history(p, id, vintage, n, step, window, width)` | frozen-model re-estimation on windows → `params/<id>.json` |
| `sr_extract(m, id, vintage)` | a `seas` object → bundle list |
| `sr_push(m, id, project, vintage)` | write a console model into a vintage |
| `residual_seasonality(x)` | the residual-seasonality tests for any `ts` |
| `sr_spc_args(file)` | a `.spc` file → `seas()` argument list |
| `read_wide_csv(path)` | wide CSV → named list of `ts` |
| `sr_ping()`, `sr_describe(path)` | one-line JSON for the extension |
| `sr_patch_x13()`, `sr_stop_cluster()`, `sr_default_workers()` | runtime plumbing |

## What `sr_run()` adds to your spec

Your arguments are kept; these are merged in so the extractor never has to re-run X-13:

- table saves for the method (`seats.save` s10 s11 s12 s13 s16 s18 wkf, or `x11.save` d8 d9 d10 d11 d12 d13 d16 e18), `spectrum.save` (sp0 and the SA/irregular spectra), `forecast.save = "fct"`, `out = TRUE`;
- with history on: `history.estimates = sadj sadjchng seasonal trend arma td aic fcst`, the matching saves, `history.start` = end − `months` (default 4; `months = 0` = X-13's full span), `history.fstep = 1` for windows under 13 months, else `c(1, 12)`;
- with filters on (SEATS): a **second** call with `seats.finite = "yes"` and the filter tables only.

The X-13 launcher is replaced (`sr_patch_x13()`) by one that gives the binary an empty stdin and a time limit (`options(seasreview.x13_timeout = 300)`), because concurrent X-13 processes were seen to block forever on Windows. A timed-out series is retried once, then recorded as an error.

## Parallelism

`workers` (project, `sr_run()`, or `getOption("seasreview.workers")`; default all cores but one, at most 12) starts a PSOCK cluster that is kept in the package for later calls and released by `sr_stop_cluster()`. Tasks are handed out one at a time, so one slow series never blocks the rest. Workers need the package installed; during development set `options(seasreview.dev_path = "path/to/r/seasreview")` and they `load_all()` it instead.

## Bundle schema (`vintages/<vintage>/<id>.json`)

Column-oriented, `null` for NA, 8 significant digits.

```
id, vintage, run_at, status, error, group, method, transform, mode, spec_hash, spec_call, period, n
dates[]                                  labels "YYYY-MM"; every series array aligns to it
series: orig, sa, trend, seasonal, irregular, si, sa_amount, fct{dates, fct, lo, hi}
si_source                                "d8" (X-11) or "derived" (seasonal × irregular, SEATS)
spectrum: freq, orig, sa, irr, peaks{seas, td, tukey_seas, tukey_td}
filters: conc{lags, sa, trend, eff_length}, sym{lags, sa, trend, centre},
         gain{freq, sa_conc, sa_sym, trend_conc, trend_sym}, shift{freq, sa_conc, trend_conc},
         wk_end{lags, trend, sa, seasonal, irregular}
model: arima, aic, aicc, bic, loglik, nobs, nreg, coef[{name, est, se, t, p}], regressors[], outliers[{type, date, ...}]
diagnostics: qs{name: [stat, p]}, lbq, normality, m{m1..m11}, q, q2, x11{...}, spc{ori, sa, irr, rsd}, flags[]
history: months, dates, rev_units, sa_conc, sa_final, sa_rev, sa_rev_level, chng_*, sf_*, trend_*, summary{...},
         params{arma{name: []}, td{day: []}, loglik, aicc, fcst{lead1{forecast, error}, lead12{...}}}
udg{...}                                 everything X-13 reported, verbatim
warnings[]
```

`index.json` holds one compact row per series (what the tree and Summary read); `aggregates/<agg>.json` holds `nsa_sum`, `indirect`, `direct`, `diff`, `contrib{mom, mom_pct, seasonal, revision_history, revision_vintage}`, `component_sa`, `component_orig`, `residual_seasonality{indirect, direct, nsa}`; `params/<id>.json` holds `dates`, `starts`, `nobs`, `aicc`, `loglik`, `resid_sd`, `lbq_p`, `coef{name: {est[], se[]}}`.

## Tests

`Rscript -e 'testthat::test_local("r/seasreview")'`: runs, X-11 and SEATS extraction, history and filters, parallel-vs-sequential equivalence, aggregates (exact decompositions, mixed additive/multiplicative), two-vintage drift and revisions, parameter histories (expanding and rolling), residual seasonality.
