# Workflow

Each month you touch the same four things in a Seasonal Review project: the project file, specs, data, and the run itself.

## Set up the project file

A project is a folder with `seasreview.R` at its root, returning `sr_project(...)`. Every path inside it is relative to that folder.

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

## Write specs

You can write specs in R, in native X-13 `.spc` files, or mix both in the same project.

**R specs** (`specs.R`) end with a named list; each element is the argument list for one `seas()` call, and anything `seas()` accepts is fair game:

```r
list(
  retail = list(transform.function = "log", regression.variables = c("td", "easter[8]")),
  mfg    = list(transform.function = "log", regression.aictest = c("td"), x11 = ""),   # X-11 for this one
  fixed  = list(arima.model = "(0 1 1)(0 1 1)", regression.variables = c("td", "ao2020.Apr"),
                regression.aictest = NULL, outlier = NULL)                             # fully fixed model
)
```

**Native `.spc` files** go in `spc_dir` and are translated with `seasonal::import.spc()`. Any `series{ file = ... }` or `regression{ file = ... }` path in the spec is read relative to the spec file, so keep the referenced data alongside it. A few things `seasonal` can't translate, such as `print`, `savelog`, or a `composite{}` block, will make a series come back as `spec_unsupported`; drop those lines or rewrite the spec in R.

A spec can also embed its own series with `x = <ts>`. If `data(vintage)` supplies that same id, the data function wins, so one embedded spec can still serve every vintage.

## Bring in data and vintages

`data(vintage)` is a function you write that returns a named list of `ts` objects, one per series id, for whichever vintage is being run. `read_wide_csv()` handles the common case: a wide CSV with a `date` column (`YYYY-MM` or `YYYY-Qn`) and one column per series.

The monthly routine looks like this:

1. Drop the new month's NSA data in as `data/2026-09.csv`.
2. Run **Seasonal Review: Run Vintage**, label it `2026-09`, and choose a revisions window (the history spec covers the last N months, 4 by default; see `seasreview.historyMonths` below).
3. Open the Summary table, tick *changed only*, and work through the series that moved.

A vintage label can be any short token; `YYYY-MM` sorts correctly and is what the extension suggests by default. Re-running an existing label just overwrites it.

Any adjustment you make to the inputs before seasonal adjustment, such as prior adjustments for strikes, rebasing, or splicing, belongs in `data()` or in whatever script writes the CSVs. The extension treats whatever `data(vintage)` returns as the NSA series. The [CES example](ces-example.md) shows this pattern with BLS's own prior-adjustment file.

## Choose a revisions window

A monthly review mostly cares about how the last few months revise, so the X-13 `history` spec runs over the **last N months** of each series (4 by default), not its full default span. For each of those months you get the concurrent estimate compared against the estimate with all data, the coefficient paths over the same months, and one-step forecast errors. Keeping the window short also keeps the history run cheap, close to the cost of a plain run instead of several times more.

Project-wide, `sr_project()` takes `history = list(enabled = TRUE, months = 4)`. Use `months = 0` (or `Inf`) for X-13's full span; an explicit `start = "2024.jan"` overrides `months`, and a spec's own `history.start` overrides both of those. Per run, the *Run Vintage* prompt offers the last N months (from the `seasreview.historyMonths` setting), a custom window, the full span, or history off. The panels follow whatever window the run used: the Revisions tab and the Aggregate contributions view window their vintage-to-vintage comparisons to the same N months, with a selector on the tab and mean, mean-absolute, and maximum revision figures.

## Run a vintage

**Run Vintage** runs every series, **Run Selected Series** runs a subset, and the series panel's *re-run* button runs just one. Each console call handles a chunk of series at a time (`seasreview.chunkSize`, raised to four per worker when running in parallel); the console is yours between chunks, and *Cancel* stops after the current one finishes.

Progress lines like `[seasreview] i/n id status` print in the console and drive the progress notification. Status is one of `ok`, `error` (X-13 or R failed; the message shows up in the bundle and the Summary), or `spec_unsupported`.

Once the last chunk finishes, the extension finalizes the run: `index.json`, aggregates (each with its own direct run), and `drift.json`.

> **Note:** to bring in a model you fitted by hand outside the normal run, `seasreview::sr_push(m, "id")` exports a `seas` object into the current vintage.

## Find your output

Everything lands under `<project>/.seasreview/`, which you should add to `.gitignore` since all of it is regenerable:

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
