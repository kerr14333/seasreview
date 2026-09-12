# Installation

Two pieces: the **Positron extension** (installed from a `.vsix` file; it
renders the review panels) and the **R package** `seasreview` (runs X-13 in
your R console and writes the result files). The R package is bundled inside
the extension, which offers to install it for you, so for most people the
whole install is one `.vsix` and one click.

## Prerequisites

| what | version | notes |
|---|---|---|
| Positron | 2026.07 or newer | the extension uses `positron.runtime.executeCode`; it does not work in plain VS Code (there it can only view stored results) |
| R | 4.4.1 used for development | any R ≥ 4.1 should do |
| R packages | `seasonal` ≥ 1.9, `x13binary`, `jsonlite`, `digest`, `withr` | installed automatically by the extension (step 2); `x13binary` brings the X-13ARIMA-SEATS binary |
| Node.js | 24 | only needed to **build** the extension from source; not needed if you install the `.vsix` |
| optional | `testthat`, `roxygen2`, `pkgload` | R package tests / docs |

## 1. Install the extension

1. Download `seasreview-<version>.vsix` from the latest
   [GitHub Release](https://github.com/kerr14333/seasreview/releases).
2. In Positron: Extensions view → `…` menu (top right) → **Install from VSIX…**
   → pick the file. Reload when asked.

## 2. Install the R package

Open a folder that contains a `seasreview.R` project file (the
[synthetic example](synthetic-example.md) shipped in the repository is a
good first one). The extension checks your R session and offers to install
the bundled `seasreview` package, installing any missing CRAN dependencies
first (`seasonal`, `x13binary`, `jsonlite`, `digest`, `withr`).

The same thing is available at any time from the command palette:

> **Seasonal Review: Install R Package** — runs `install.packages()` on the
> copy of the package bundled inside the extension, in your R console.

When a newer extension bundles a newer package than the one installed, the
extension offers the update.

Verify with **Seasonal Review: Ping R** from the command palette, or in the
console:

```r
seasreview::sr_ping()
# {"ok":true,"version":"0.1.0","seasonal":"1.10.0","x13":true,...}
```

`x13` must be `true`; if not, `x13binary` is missing or blocked. You can
also check the X-13 side directly:

```r
seasonal::checkX13()    # should end with "seasonal should work fine"
```

### By hand

Each release also attaches `seasreview_<version>.tar.gz`. Install the CRAN
dependencies and then the package from that file:

```r
install.packages(c("seasonal", "x13binary", "jsonlite", "digest", "withr"))
install.packages("seasreview_0.1.0.tar.gz", repos = NULL, type = "source")
```

## 3. Set up a project

A project is a folder with a `seasreview.R` file at its root (the extension
looks for it in every workspace folder and one level down). Minimal:

```r
seasreview::sr_project(
  specs   = "specs.R",        # returns a named list of seas() argument lists
  data    = function(vintage) seasreview::read_wide_csv(sprintf("data/%s.csv", vintage)),
  method  = "seats"           # or "x11"; a spec with x11 = "" overrides per series
)
```

`specs.R` (last expression is the list):

```r
list(
  retail = list(transform.function = "log", regression.variables = c("td", "easter[8]")),
  mfg    = list(transform.function = "log", x11 = "")
)
```

`data/2026-08.csv` is wide: first column `date` (`YYYY-MM`), one column per
series id. Every month you drop in a new CSV named after the vintage and run
it. Alternatives:

- `spc_dir = "specs"` — a folder of native X-13 `.spc` files (one per series,
  file name = id). Series data referenced by `file=` inside the spec is read
  relative to the spec; `data(vintage)` overrides it when it has that id.
- Embed `x = <ts>` in a spec to skip `data()` entirely (then vintages are
  whatever the embedded series ends at).
- `aggregates = list(total = c("mfg", "retail"))` adds direct-vs-indirect and
  contribution analysis.
- `history = TRUE`, `filters = TRUE`, `workers = 8` — see [Workflow](workflow.md).

Two ready-made projects: [`examples/synthetic/`](synthetic-example.md)
(ten series, instant) and [`examples/ces/`](ces-example.md) (BLS CES
employment; run `fetch_ces.R` first).

## 4. Run and review

1. Open the project folder in Positron. Start an R console if one is not
   running (the extension will start one otherwise).
2. Activity bar → **Seasonal Review** → ▶ **Run Vintage**. Pick a vintage
   label (defaults to the month after the newest stored one) and whether to
   run the history spec. Progress shows in a notification; the console prints
   one `[seasreview] i/n id status` line per series.
3. Open the Summary table (table icon), click series, open aggregates.

Results live under `<project>/.seasreview/` (add it to `.gitignore`).

## From source (developers)

```sh
git clone https://github.com/kerr14333/seasreview
cd seasreview
npm install
npm run build          # writes dist/extension.js and dist/webview.js
```

Then open the `seasreview` folder in Positron and press **F5** ("Run
Extension (example project)"). A second Positron window opens on
`examples/synthetic/` with the extension loaded. `npm run watch` rebuilds on
every change; reload the dev window (`Ctrl+R`) to pick it up.

- `npm run package` produces the `.vsix`.
- The R package installs from the source tree:

  ```r
  install.packages("r/seasreview", repos = NULL, type = "source")
  ```

- Tagging a commit `vX.Y.Z` and pushing the tag makes GitHub Actions build
  the release with both files (`.vsix` and `.tar.gz`) attached.

## Troubleshooting

| symptom | cause / fix |
|---|---|
| "Seasonal Review needs Positron" | running in VS Code; only viewing stored results works there |
| "Could not load the project in R" | R package not installed in the console's library, or `seasreview.R` errors; run **Install R Package**, then `seasreview::sr_describe("seasreview.R")` in the console to see the real error |
| tree is empty | no `seasreview.R` found; use **Open Project** to pick it, or set `seasreview.projectFile` |
| a series shows `spec_unsupported` | `seasonal::import.spc()` could not translate the `.spc`; remove `print`/`savelog`/`composite` lines or rewrite as an R spec |
| a series shows `error` with "X-13 timed out" | X-13 stalled; it was retried once. Raise `options(seasreview.x13_timeout = 600)` in `.Rprofile` if your series are simply slow |
| run is slow | history triples per-series time; SEATS filters add ~3 s; both are project switches. Check `seasreview.workers` (default: cores − 1) |
| workers fail to start | the R package must be **installed**, not just `load_all()`ed, for PSOCK workers; or set `options(seasreview.dev_path = "path/to/r/seasreview")` |
| BLS downloads return 403 | set `BLS_CONTACT_EMAIL` before running `examples/ces/fetch_ces.R` |

## Updating

- Extension: install the newer `.vsix` from the
  [Releases](https://github.com/kerr14333/seasreview/releases) page the same
  way (Extensions view → `…` → **Install from VSIX…**); it replaces the old
  version.
- R package: the extension offers the update when its bundled package is
  newer than the installed one; or run **Seasonal Review: Install R Package**
  from the palette (or install the `.tar.gz` by hand). Then restart the R
  console so the workers pick up the new version.
