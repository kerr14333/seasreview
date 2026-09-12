# Seasonal Review

This page gets you oriented and running your first vintage. Seasonal Review is a [Positron](https://positron.posit.co/) extension with a companion R package for reviewing hundreds of seasonally adjusted series at once, built on the R [`seasonal`](https://cran.r-project.org/package=seasonal) package (X-13ARIMA-SEATS).

## How it works

You keep writing your specs the way you already do. The extension runs them in your own Positron R console, stores every result as a "vintage," and gives you panels for looking at what came out: plots, diagnostics, the raw X-13 output, how estimates revised as data came in, how the model's parameters drift, and whether an aggregate built from components still carries seasonality.

Nothing large travels through the console itself. R writes result files; the extension reads them:

```
your Positron R console                     extension host                webviews
────────────────────────                    ──────────────                ────────
seasreview::sr_run(project, ids, vintage)   executeCode() in chunks       Summary table
  ├ seas() per series (parallel workers)    reads .seasreview/**          Series panel (9 tabs)
  ├ history spec, SEATS filters             tree of vintages/series       Aggregate panel (4 tabs)
  └ writes JSON bundles ─────────────────►  file watcher refreshes panels
```

Runs are split into chunks so the console stays usable while a batch runs, and inside each chunk the series run on a worker cluster.

## What you get per series

| Tab | What it shows |
|---|---|
| Overview | Original, seasonally adjusted, and trend series, plus forecasts with bands |
| Seasonal / SI | The seasonal component over time, and SI ratios by calendar month |
| Spectrum | Original, adjusted, and irregular spectra, with seasonal and trading-day frequencies marked and X-13's peak verdicts |
| Filters (SEATS) | Concurrent vs. symmetric Wiener-Kolmogorov filters, their squared gains, and the concurrent filter's time shift |
| Diagnostics | QS tests, Ljung-Box, normality, X-11 M/Q statistics, F-tests |
| Model | ARIMA coefficients with standard errors, outliers, and the exact `seas()` call |
| Parameters | How coefficients move as the model is held fixed and the data window advances, with a change-point marker, plus X-13's coefficient, likelihood, and forecast-error histories |
| Revisions | Concurrent vs. final estimates from X-13's history spec, the series overlaid across stored vintages, and model/diagnostic drift |
| X-13 output | The HTML X-13 wrote, unchanged |

Aggregates get their own panel: direct vs. indirect adjustment, each component's contribution to the aggregate's monthly change and seasonal amount, revisions, and residual-seasonality tests on the indirect total.

## Try it

1. **Install the extension.** Download the `.vsix` attached to the latest [GitHub Release](https://github.com/kerr14333/seasreview/releases), then in Positron open the Extensions view, click the `…` menu, and choose **Install from VSIX…**. You'll need Positron 2026.07 or newer; the extension doesn't work in plain VS Code.
2. **Install the R package.** Open a folder that contains a `seasreview.R` project file (the repository's [synthetic example](synthetic-example.md) is a good one to start with). The extension checks your R session and offers to install the bundled `seasreview` package, along with any missing CRAN dependencies. Verify it worked with **Seasonal Review: Ping R**.
3. **Run a vintage.** In the Activity Bar, open **Seasonal Review**, click **Run Vintage**, pick a label such as `2026-08`, then open the Summary table and click through the series and aggregates.

See [Installation](INSTALL.md) for the full details, including the by-hand and from-source routes and a troubleshooting table.

## Where to go next

| Page | What's there |
|---|---|
| [Installation](INSTALL.md) | Prerequisites, the `.vsix`, the R package, your first project, troubleshooting |
| [Workflow](workflow.md) | The project file, specs, data per vintage, running, the monthly routine |
| [Panels](panels.md) | Every panel and tab, what each plot and table means, the review flags |
| [R package](r-package.md) | The `seasreview` functions, the JSON files they write, using them without the extension |
| [Synthetic example](synthetic-example.md) | Ten made-up series with known seasonality and planted outliers, plus one aggregate |
| [CES example](ces-example.md) | BLS Current Employment Statistics rebuilt from the public spec files, and how close the indirect total gets to the published one |

## Status

Built and tested on Windows with R 4.4, `seasonal` 1.10, and Positron 2026.07. The [CES example](ces-example.md) runs 260 series in about two minutes on twelve workers. Source is on GitHub at [kerr14333/seasreview](https://github.com/kerr14333/seasreview).
