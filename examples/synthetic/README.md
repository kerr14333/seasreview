# Synthetic example

Ten monthly series, 2010-01 to 2026-08, made by `make_data.R` so that every kind of
seasonality and every planted outlier is known in advance. Two vintages
(`data/2026-07.csv`, `data/2026-08.csv`); six series sum to the aggregate `total`.

```sh
Rscript make_data.R        # regenerates data/ and specs/air_spc.*
```

Then open this folder in Positron and run **Seasonal Review: Run Vintage** for `2026-07`
and `2026-08`.

| id | seasonality | planted | worth looking at |
|---|---|---|---|
| `mfg` | stable, multiplicative, trading day | LS 2020-04 (−9%), TC 2021-03 (+6%) | Model tab: both outliers found automatically |
| `constr` | strong winter trough / summer peak | AO 2014-02 (−12%) | Seasonal tab: SI by month, wide amplitude |
| `retail` | December peak, trading day | LS 2018-06 (+8%) | fixed airline model, `td` coefficients |
| `leisure` | amplitude grows 0.6x to 1.5x over the sample | TC 2020-04 (−45%, slow decay) | X-11 with `s3x9`; moving-seasonality F, factor drift |
| `health` | none worth the name | none | Diagnostics: identification, QS; Aggregate residual seasonality |
| `finance` | additive; pattern flips in 2019-01 | AO 2023-07 (+300) | Parameters tab: frozen model breaks down around 2019 |
| `noisy` | weak, under a large irregular | none | X-11 M/Q statistics, spectrum |
| `taxes` | additive spikes in quarter-end months | AO 2020-07 (+400) | Spectrum: the 4-cycles-per-year harmonic dominates |
| `candy` | Halloween/December pattern plus Easter | AO 2020-04 (−15%) | `easter[8]` coefficient; March/April factors move with Easter |
| `air_spc` | AirPassengers as a native `.spc` file | none | how a `.spc` with `series{ file = }` is picked up |

`total` = mfg + constr + retail + leisure + health + finance. The Aggregate panel shows
direct vs indirect adjustment, each component's contribution to the month-to-month change
and to revisions, and the residual-seasonality check on the indirect total.
