# Workflow

## The project file

A project is a folder with `seasreview.R` at its root. It returns `sr_project(...)`; every path in it is relative to that folder.

```r
seasreview::sr_project(
  specs   = "specs.R",          # R file returning a named list of seas() argument lists
  spc_dir = "specs",            # and/or a folder of native X-13 .spc files (file name = id)
  data    = function(vintage) seasreview::read_wide_csv(sprintf("data/%s.csv", vintage)),
  method  = "seats",            # default when a spec names neither x11 nor seats
  aggregates = list(
    total = c("mfg", "constr", "retail"),                                  # simple sum
    other = list(components = c("a", "b"), spec = list(x11 = ""))          # with its own direct spec
  ),
  groups  = c(mfg = "goods", constr = "goods", retail = "services"),       # tree grouping (optional)
  history = TRUE,               # X-13 history spec for the last 4 months; or list(enabled=, months=, start=)
  filters = TRUE,               # SEATS filter tables (a second, filters-only X-13 call per series)
  workers = NULL,               # parallel workers; NULL = all cores but one (max 12), 1 = sequential
  out_dir = ".seasreview"
)
```

## Specs

**R specs** (`specs.R`): the last expression is a named list; each element is the argument list of one `seas()` call. Anything `seas()` accepts is allowed.

```r
list(
  retail = list(transform.function = "log", regression.variables = c("td", "easter[8]")),
  mfg    = list(transform.function = "log", regression.aictest = c("td"), x11 = ""),   # X-11 for this one
  fixed  = list(arima.model = "(0 1 1)(0 1 1)", regression.variables = c("td", "ao2020.Apr"),
                regression.aictest = NULL, outlier = NULL)                             # fully fixed model
)
```

**Native `.spc` files**: put them in `spc_dir`. They are translated with `seasonal::import.spc()`. A `series{ file = ... }` or `regression{ file = ... }` path is read relative to the spec, so the referenced data files must sit beside it. Lines that `seasonal` cannot translate (`print`, `savelog`, a `composite{}` block) make the series `spec_unsupported`; drop them or rewrite the spec in R.

A spec may embed its series (`x = <ts>`). When `data(vintage)` also provides that id, the data function wins, so one spec serves every vintage.

## Data and vintages

`data(vintage)` returns a named list of `ts` objects, one per series id, for the vintage you are running. `read_wide_csv()` reads a wide CSV: first column `date` as `YYYY-MM` (or `YYYY-Qn`), one column per series. The monthly routine is:

1. Drop the new month's NSA data in as `data/2026-09.csv`.
2. **Seasonal Review: Run Vintage**, label `2026-09`, choose the revisions window (history spec for the last N months, default 4; `seasreview.historyMonths`).
3. Open the Summary, tick *changed only*, work through the series that moved.

A vintage label is any short token; `YYYY-MM` sorts correctly and is what the extension suggests. Re-running an existing label overwrites it.

Anything you do to the inputs before adjustment (prior adjustments for strikes, rebasing, splicing) belongs in `data()` or in the script that writes the CSVs; the extension treats whatever `data(vintage)` returns as the NSA series. The [CES example](ces-example.md) shows this with BLS's prior-adjustment file.

## The revisions window

Revisions analysis is about the months a monthly review revises, so the X-13 `history` spec is run for the **last N months** of each series, N = 4 by default. That gives, per series, the concurrent estimate of each of those months against the estimate with all data, the coefficient paths over the same months, and one-step forecast errors. It also keeps the history run cheap (about the cost of a plain run, instead of several times more for X-13's full default span).

- Project-wide: `history = list(enabled = TRUE, months = 4)` in `sr_project()`; `months = 0` (or `Inf`) uses X-13's full span; an explicit `start = "2024.jan"` overrides `months`; a spec's own `history.start` wins over both.
- Per run: the *Run Vintage* prompt offers the last N months (from the `seasreview.historyMonths` setting), a custom window, the full span, or history off.
- In the panels: the Revisions tab and the Aggregate contributions view window their vintage-to-vintage comparisons to the same N months (selector on the tab), with mean, mean absolute and maximum revision over the window.

## Running

- **Run Vintage** runs every series; **Run Selected Series** a subset; the series panel's *re-run* button one series. Each console call handles a chunk of series (setting `seasreview.chunkSize`, raised to four per worker when parallel); between chunks the console is yours, and *Cancel* stops after the current chunk.
- Progress lines `[seasreview] i/n id status` print in the console and drive the progress notification. Statuses: `ok`, `error` (X-13 or R failed; the message is in the bundle and the Summary), `spec_unsupported`.
- After the last chunk the extension finalizes: `index.json`, aggregates (each with a direct run) and `drift.json`.
- `seasreview::sr_push(m, "id")` in the console exports a `seas` object you fitted by hand into the current vintage.

## Where things go

```
.seasreview/
  drift.json                        every series × vintage: model, outliers, diagnostics, what changed
  vintages/<vintage>/
    index.json                      one row per series (the Summary and tree read only this)
    <id>.json                       full bundle (series, spectrum, filters, model, diagnostics, history)
    <id>.out.html                   X-13's own output
    rows/<id>.json                  the index row
    params/<id>.json                parameter history, when computed from the Parameters tab
    aggregates/<agg>.json           contributions, direct vs indirect, residual seasonality
    aggregates/<agg>.direct.json    the direct run as a normal bundle
```

Add `.seasreview/` to `.gitignore`; everything in it is regenerable.
