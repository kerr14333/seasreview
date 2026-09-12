# Seasonal Review

A [Positron](https://positron.posit.co/) extension, with a companion R package, for reviewing hundreds of seasonally adjusted series produced with the R [`seasonal`](https://cran.r-project.org/package=seasonal) package (X-13ARIMA-SEATS).

You keep writing your specs the way you do now. The extension runs them in **your** Positron R console, stores every result as a vintage, and gives you panels to look at what came out: plots, diagnostics, the raw X-13 output, how things revised as data came in, how the model's parameters drift, and whether an aggregate built from components still carries seasonality.

## In one picture

```
your Positron R console                     extension host                webviews
────────────────────────                    ──────────────                ────────
seasreview::sr_run(project, ids, vintage)   executeCode() in chunks       Summary table
  ├ seas() per series (parallel workers)    reads .seasreview/**          Series panel (9 tabs)
  ├ history spec, SEATS filters             tree of vintages/series       Aggregate panel (4 tabs)
  └ writes JSON bundles ─────────────────►  file watcher refreshes panels
```

Nothing large ever travels through the console: R writes files, the extension reads them. Runs are chunked so the console stays usable, and inside each chunk the series run on a worker cluster.

## What you get per series

- **Overview**: original, seasonally adjusted, trend, forecasts with bands.
- **Seasonal / SI**: the seasonal component over time and the SI ratios by calendar month.
- **Spectrum**: original, adjusted and irregular spectra with seasonal and trading-day frequencies marked and X-13's peak verdicts.
- **Filters** (SEATS): concurrent versus symmetric Wiener-Kolmogorov filters, their squared gains and the concurrent filter's time shift.
- **Diagnostics**: QS tests, Ljung-Box, normality, X-11 M/Q statistics and F-tests.
- **Model**: ARIMA, every coefficient with its standard error, outliers, the exact `seas()` call.
- **Parameters**: how the coefficients move when the model is held fixed and the data window moves, with a change-point marker; X-13's coefficient, likelihood and out-of-sample forecast-error histories; full-sample estimates by vintage.
- **Revisions**: concurrent versus final estimates from X-13's history spec; the series overlaid across stored vintages; model and diagnostic drift.
- **X-13 output**: the HTML X-13 wrote, unchanged.

And per aggregate: direct versus indirect adjustment, each component's contribution to the aggregate's monthly change, seasonal amount and revisions, and residual-seasonality tests on the indirect total.

## Quick start

1. **Install the extension.** Download the `.vsix` attached to the latest [GitHub Release](https://github.com/kerr14333/seasreview/releases) and, in Positron, open the Extensions view → `…` menu → **Install from VSIX…**. Positron 2026.07 or newer is required; the extension does not work in plain VS Code.
2. **Install the R package.** Open a folder that contains a `seasreview.R` project file (the repository's [synthetic example](synthetic-example.md) is a good first one). The extension checks your R session and offers to install the bundled `seasreview` package, installing any missing CRAN dependencies first. Verify with the command **Seasonal Review: Ping R**.
3. **Run a vintage.** Activity bar → **Seasonal Review** → ▶ **Run Vintage**, pick a label such as `2026-08`, then open the Summary table and click through the series and aggregates.

The [Installation](INSTALL.md) page has the full details, including the by-hand and from-source routes and a troubleshooting table.

## Where to go next

| page | what it covers |
|---|---|
| [Installation](INSTALL.md) | prerequisites, the `.vsix`, the R package, first project, troubleshooting, updating |
| [Workflow](workflow.md) | project file, specs, data per vintage, running, the monthly routine |
| [Panels](panels.md) | every panel and tab, what each plot and table means, the review flags |
| [R package](r-package.md) | the `seasreview` functions, the JSON files they write, using them without the extension |
| [Synthetic example](synthetic-example.md) | ten made-up series with known seasonality and planted outliers, and one aggregate |
| [CES example](ces-example.md) | BLS Current Employment Statistics rebuilt from the public spec files, and how close the indirect total gets to the published one |

## Status

Built and tested on Windows with R 4.4, `seasonal` 1.10, Positron 2026.07. The [CES example](ces-example.md) runs 260 series in about two minutes on twelve workers. Source: [github.com/kerr14333/seasreview](https://github.com/kerr14333/seasreview).
