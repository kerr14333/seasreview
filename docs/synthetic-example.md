# Synthetic example

Follow this tutorial to run a small project where the data-generating story is known. Create two vintages, open the Summary, and inspect a few planted problems.

## Prerequisites

You need Positron with the Seasonal Review extension, R package dependencies installed, and a working X-13 binary. Run this from R if you want to check the R side before starting:

```r
seasreview::sr_ping()
```

## Regenerate the example data

From the repository root:

```sh
cd examples/synthetic
Rscript make_data.R
```

The script writes `data/2026-07.csv`, `data/2026-08.csv`, `specs/air_spc.dat`, and `specs/air_spc.spc`.

## Run two vintages

Open `examples/synthetic/` in Positron. If you are running the extension from source, F5 opens this folder for you.

Run **Seasonal Review: Run Vintage** twice:

1. Enter `2026-07`.
2. Enter `2026-08`.

Keep history on. The project sets `history = list(enabled = TRUE, months = 4)`, so the history spec covers the last 4 months. With two vintages, the Summary drift columns and the Revisions tab have comparisons to show.

## Open the Summary

Run **Seasonal Review: Open Summary Table** for `2026-08`. Start with these checks:

1. Sort by `flags` to find residual seasonality, warnings, and failed runs.
2. Turn on `changed only` to see what changed from `2026-07`.
3. Open the `total` aggregate from the Summary toolbar.

The project has ten monthly series from 2010-01 through 2026-08. Nine are generated in `make_data.R`; `air_spc` is R's `AirPassengers` data imported through a native `.spc` file.

## Inspect the planted cases

| id | what was planted | where to look |
|---|---|---|
| `mfg` | stable multiplicative seasonality, trading day, LS 2020-04 (-9%), TC 2021-03 (+6%) | Model tab for automatically detected outliers |
| `constr` | strong winter trough / summer peak, AO 2014-02 (-12%) | Seasonal / SI tab for wide month-to-month amplitude |
| `retail` | December peak, January trough, trading day, LS 2018-06 (+8%) | Model tab for the fixed airline model and `td` coefficients |
| `leisure` | seasonal amplitude grows from 0.6x to 1.5x, TC 2020-04 (-45%) | Diagnostics and Seasonal / SI tabs for X-11 `s3x9` and moving seasonality |
| `health` | smooth trend with only tiny generated seasonality | Diagnostics tab and Aggregate residual seasonality |
| `finance` | additive seasonal pattern flips in 2019-01, AO 2023-07 (+300) | Parameters tab; set the change point to `2019-01` |
| `noisy` | weak seasonality under a large irregular | Diagnostics and Spectrum tabs |
| `taxes` | additive quarter-end spikes, AO 2020-07 (+400) | Spectrum tab for the 4-cycles-per-year harmonic |
| `candy` | Halloween / December pattern, Easter effect, AO 2020-04 (-15%) | Model tab for `easter[8]`; Seasonal / SI for March and April |
| `air_spc` | `AirPassengers` loaded from `specs/air_spc.spc` | tree and Model tab for `.spc` import behavior |

The aggregate `total` is:

```text
mfg + constr + retail + leisure + health + finance
```

The other group contains:

```text
noisy, taxes, candy, air_spc
```

## Try the `finance` break

Open `finance`, then open the Parameters tab. Enter this change point:

```text
2019-01
```

Run the frozen-model re-estimation with expanding windows. The table adds before and after columns for the change point, and the fit plot shows whether the fixed model degrades after the seasonal pattern flips.

## Compare direct and indirect `total`

Open the `total` aggregate. In Contributions, switch between month-on-month change, seasonal amount, history revision, and vintage revision. The revision measures use the last-N-month window selector; start with 4 months to match the project history setting.

Then open Residual seasonality. Focus on the indirect and direct SA columns. The NSA sum is included as a seasonal reference, not as a pass/fail target.

## Check the project files

`seasreview.R` declares the specs, `.spc` directory, data reader, aggregate, groups, history window, and output directory:

```r
seasreview::sr_project(
  specs   = "specs.R",
  spc_dir = "specs",
  data    = function(vintage) seasreview::read_wide_csv(sprintf("data/%s.csv", vintage)),
  method  = "seats",
  aggregates = list(
    total = list(components = c("mfg", "constr", "retail", "leisure", "health", "finance"),
                 spec = list(transform.function = "log", regression.variables = "td"))
  ),
  groups  = c(mfg = "total", constr = "total", retail = "total", leisure = "total",
              health = "total", finance = "total",
              noisy = "other", taxes = "other", candy = "other", air_spc = "other"),
  history = list(enabled = TRUE, months = 4),
  out_dir = ".seasreview"
)
```

`specs.R` contains the nine synthetic series specs. It omits `x` because `data(vintage)` supplies each series. `air_spc` comes from `specs/air_spc.spc` through `spc_dir`.

See [Workflow](workflow.md) for the project-file pattern and [Panels](panels.md) for the tab reference.
