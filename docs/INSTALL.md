# Installation

This page gets Seasonal Review installed and your R package up to date. There are two pieces: a **Positron extension** that renders the review panels, and an R package, `seasreview`, that runs X-13 in your R console and writes the result files. The R package ships inside the extension, which offers to install it for you, so for most people the whole install is one `.vsix` file and one click.

## Prerequisites

| What | Version | Notes |
|---|---|---|
| Positron | 2026.07 or newer | The extension uses `positron.runtime.executeCode` and won't run in plain VS Code (there you can only view stored results) |
| R | 4.4.1 used for development | Any R 4.1 or newer should work |
| R packages | `seasonal` >= 1.9, `x13binary`, `jsonlite`, `digest`, `withr` | Installed automatically in the next step; `x13binary` brings the X-13ARIMA-SEATS binary |
| Node.js | 24 | Only needed to build the extension from source, not to install the `.vsix` |
| Optional | `testthat`, `roxygen2`, `pkgload` | For R package tests and docs |

## 1. Install the extension

1. Download `seasreview-<version>.vsix` from the latest [GitHub Release](https://github.com/kerr14333/seasreview/releases).
2. In Positron, open the Extensions view, click the `…` menu in the top right, and choose **Install from VSIX…**. Pick the file and reload when asked.

## 2. Install the R package

Open a folder that contains a `seasreview.R` project file. The [synthetic example](synthetic-example.md) shipped in the repository is a good one to start with. The extension checks your R session and offers to install the bundled `seasreview` package, along with any missing CRAN dependencies (`seasonal`, `x13binary`, `jsonlite`, `digest`, `withr`).

You can trigger the same install at any time from the command palette with **Seasonal Review: Install R Package**, which runs `install.packages()` on the copy of the package bundled inside the extension, in your R console. When a newer extension bundles a newer package than the one you have installed, it offers the update.

Verify the install with **Seasonal Review: Ping R** from the palette, or directly in the console:

```r
seasreview::sr_ping()
# {"ok":true,"version":"0.1.0","seasonal":"1.10.0","x13":true,...}
```

`x13` needs to come back `true`. If it doesn't, `x13binary` is missing or blocked. You can check the X-13 side directly with:

```r
seasonal::checkX13()    # ends with "Congratulations! 'seasonal' should work fine!"
```

### Install by hand

Each release also attaches `seasreview_<version>.tar.gz`, in case you would rather skip the extension's installer. Install the CRAN dependencies first, then the package itself:

```r
install.packages(c("seasonal", "x13binary", "jsonlite", "digest", "withr"))
install.packages("seasreview_0.1.0.tar.gz", repos = NULL, type = "source")
```

## 3. Set up a project

A project is a folder with a `seasreview.R` file at its root (the extension looks for one in every workspace folder, and one level down). Here is a minimal one:

```r
seasreview::sr_project(
  specs   = "specs.R",        # returns a named list of seas() argument lists
  data    = function(vintage) seasreview::read_wide_csv(sprintf("data/%s.csv", vintage)),
  method  = "seats"           # or "x11"; a spec with x11 = "" overrides per series
)
```

`specs.R` returns a named list as its last expression:

```r
list(
  retail = list(transform.function = "log", regression.variables = c("td", "easter[8]")),
  mfg    = list(transform.function = "log", x11 = "")
)
```

`data/2026-08.csv` is a wide CSV: a `date` column (`YYYY-MM`) followed by one column per series id. Every month you drop in a new CSV named after the vintage and run it.

A few things you can add from there:

- `spc_dir = "specs"`, a folder of native X-13 `.spc` files, one per series, named after the series id. A spec's `file=` path is read relative to the spec itself; `data(vintage)` overrides it when it has that id.
- Embedding `x = <ts>` directly in a spec, which skips `data()` for that series (vintages then track wherever the embedded series ends).
- `aggregates = list(total = c("mfg", "retail"))`, for direct-vs-indirect and contribution analysis.
- `history = TRUE`, `filters = TRUE`, `workers = 8`. See [Workflow](workflow.md) for what these control.

Two ready-made projects to start from: [`examples/synthetic/`](synthetic-example.md) (ten series, runs instantly) and [`examples/ces/`](ces-example.md) (BLS CES employment; run `fetch_ces.R` first).

## 4. Run and review

1. Open the project folder in Positron. If no R console is running, the extension starts one for you.
2. In the Activity Bar, open **Seasonal Review** and click **Run Vintage**. Pick a vintage label (it defaults to the month after the newest stored one) and a revisions window: the history spec for the last N months (4 by default), the full span, or off. Progress shows as a notification, and the console prints one `[seasreview] i/n id status` line per series.
3. Open the Summary table (the table icon), click into series, and open aggregates.

Results live under `<project>/.seasreview/`. Add it to `.gitignore`.

## Install from source

```sh
git clone https://github.com/kerr14333/seasreview
cd seasreview
npm install
npm run build          # writes dist/extension.js and dist/webview.js
```

Open the `seasreview` folder in Positron and press **F5** ("Run Extension (example project)"). A second Positron window opens on `examples/synthetic/` with the extension loaded. `npm run watch` rebuilds on every change; reload the dev window (`Ctrl+R`) to pick it up.

- `npm run package` produces the `.vsix`.
- The R package installs straight from the source tree:

  ```r
  install.packages("r/seasreview", repos = NULL, type = "source")
  ```

- Tagging a commit `vX.Y.Z` and pushing the tag has GitHub Actions build the release, with both the `.vsix` and the `.tar.gz` attached.

## Troubleshooting

| Symptom | What's going on |
|---|---|
| "Seasonal Review needs Positron" | You're running in VS Code; there you can only view results already stored |
| "Could not load the project in R" | The R package isn't installed in the console's library, or `seasreview.R` has an error. Run **Install R Package**, then try `seasreview::sr_describe("seasreview.R")` in the console to see the real error |
| Tree is empty | No `seasreview.R` was found. Use **Open Project** to pick one, or set `seasreview.projectFile` |
| A series shows `spec_unsupported` | `seasonal::import.spc()` couldn't translate the `.spc` file. Remove `print`/`savelog`/`composite` lines, or rewrite the spec in R |
| A series shows `error` with "X-13 timed out" | X-13 stalled; it's retried once automatically. If your series are just slow, raise `options(seasreview.x13_timeout = 600)` in `.Rprofile` |
| A run is slow | History over the full span roughly triples the per-series time (the default 4-month window costs about as much as a plain run), and SEATS filters add about 3 seconds each; both are project-level switches. Check `seasreview.workers` (default: cores minus one) |
| Workers fail to start | The R package needs to be **installed**, not just `load_all()`ed, for PSOCK workers to pick it up, or set `options(seasreview.dev_path = "path/to/r/seasreview")` |
| BLS downloads return 403 | Set `BLS_CONTACT_EMAIL` before running `examples/ces/fetch_ces.R` |

## Updating

To update the extension, install the newer `.vsix` from the [Releases](https://github.com/kerr14333/seasreview/releases) page the same way you did the first time (Extensions view, `…` menu, **Install from VSIX…**); it replaces the old version.

To update the R package, wait for the extension to offer it (it checks whether its bundled package is newer than the one installed), or run **Seasonal Review: Install R Package** from the palette, or install the `.tar.gz` by hand. Either way, restart the R console afterward so the workers pick up the new version.
