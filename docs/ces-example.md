# CES example

`examples/ces/` rebuilds BLS's first-preliminary seasonal adjustment of the Current Employment Statistics all-employees series from the inputs BLS publishes at <https://www.bls.gov/web/empsit/cesseasadj.htm>.

```sh
cd examples/ces
BLS_CONTACT_EMAIL=you@example.com Rscript fetch_ces.R 3     # 3 vintages
# then run the vintages from Positron, and optionally:
Rscript span_vintages.R                                     # the spans BLS adjusted each year on (~20 min)
Rscript compare_total.R 2026-08                             # against the published total
```

BLS refuses anonymous downloads, so the script sends your e-mail in the User-Agent. It downloads `ces.spec.ae.zip` (spec files), `ces.spec.other.zip` (the 4/5-week, pay-period and holiday dummy regressors) and the `ce.data.*.Employment` flat files, then writes:

- `specs/<id>.spc` — the BLS specs with `PRINT`/`SAVELOG` lines removed and file paths made local, plus `<id>.dat` with the NSA series from the flat file (the spec name `AE1011330000` maps to BLS series `CEU1011330001`); the outliers analysts added since the last annual run (`outliers.xlsx`) are appended to each spec's `regression{ variables }`;
- `specs_direct/<id>.spc` — BLS's `composite{}` specs rewritten as `series{}` specs, so each composite's direct run uses BLS's own model for the 3-digit total;
- `specs_seats.R` — a `_seats` twin of every spec (same transform, ARIMA, outliers and regressors, SEATS instead of X-11), so X-11 as BLS runs it and SEATS can be compared series by series;
- `data/<vintage>.csv` — the newest month and successive one-month truncations (data revisions are not replayed), **with BLS's prior adjustments already applied**;
- `data/prior.csv` — those prior adjustments, in thousands, so the adjusted series can be put back on the published basis;
- `meta.R` — composites, groups and the list of series that make up total nonfarm.

## Prior adjustments

BLS modifies the NSA input before X-13 when a non-seasonal event would otherwise leak into the factors: strikers are added back (positive entries in `prior_adjustment_file.xlsx`) and the 2020 decennial-census hires are taken out (negative entries), then the same amounts are subtracted from the adjusted series so the strike dip or census bump reappears in the published SA. The file keys rows by a 14-digit code (10-digit tabcode plus a data-type suffix, `0013` for all employees) and gives amounts in persons.

`fetch_ces.R` reads it with `readxl`, keeps the all-employees rows whose tabcode matches a runnable series, converts to thousands and adds them to the vintage inputs. Nothing in the extension or the R package knows about this: the adjustment is plain data preparation, which is how any project with its own prior adjustments would handle it. `compare_total.R` subtracts the amounts again before comparing with the published series.

## Manual outliers

Nearly all of BLS's outliers are already in the published specs. `outliers.xlsx` lists only the ones analysts chose since the last annual processing run, one row per reference month (`May 2026 | AE (43-481000)`, or `No outliers selected`). `AE` is the data type (all employees) and `43-481000` is supersector plus industry, i.e. tabcode `4348100000`, spec `AE4348100000` (Air transportation). No outlier type is given; CES uses point outliers for these, so `fetch_ces.R` adds `AO2026.05` to that spec's `regression{ variables }`. Its effect on the total is below the rounding of the table below.

Then open `examples/ces/` in Positron and run a vintage: 260 series, about two minutes on twelve workers.

## Composites and the total

BLS adjusts most series at the 3-digit NAICS level and sums upward. Files named `CO…` are composites (a `composite{}` spec, summed from components) or their components. The script matches components to composites by tabcode stem, so `CO1021200000` (Mining except oil and gas) becomes an aggregate of `CO1021210000` + `CO1021220000` + `CO1021230000`, and `CO2023800000` (Specialty trade contractors) of its two `AE…` parts.

Two things the public zip does not state, both needed for a total that adds up:

- three basic series are **nested** inside another basic series and must not enter the total: Motor vehicles and parts (inside Transportation equipment), Commercial banking (inside Depository credit intermediation), Temporary help services (inside Employment services);
- Construction of buildings (2361, 2362) has composite specs but no published component specs; those two are run **directly** from their composite specs.

With those rules the `total_nonfarm` aggregate (127 series) reproduces the published NSA total `CEU0000000001` to rounding.

Each composite's direct run uses BLS's `composite{}` model (`specs_direct/`), so the Aggregate panel's direct-vs-indirect comparison is BLS's own direct adjustment of the 3-digit total against the sum of its components.

### Specialty trade contractors

BLS publishes residential and nonresidential specialty trade contractors (`AE2023800100`, `AE2023800200`) as independently adjusted series, then rakes them to the directly adjusted 3-digit total (`CO2023800000`): "Ratios of seasonally adjusted residential-to-total employment and seasonally adjusted nonresidential-to-total employment are calculated. These ratios are then multiplied by employment of the official 3-digit seasonally adjusted specialty trade contractors all employees estimate" ([BLS Handbook of Methods, CES calculation](https://www.bls.gov/opub/hom/ces/calculation.htm)). So the published total nonfarm carries the *direct* SA of specialty trade, not the sum of the two component SAs. `compare_total.R` reproduces this by swapping the two component SAs for the direct SA of `CO2023800000` (the `raked` column); the raking itself only redistributes between the two components and leaves the total untouched.

## Published history is a patchwork of spans

BLS re-adjusts only the latest five years at each annual benchmark (released with January data), so the published SA for year Y was last computed with data through January Y+5; years 2021 to 2025 come from the February 2026 run, and 2026 is concurrent, each month revised twice (data through t+2). `span_vintages.R` reproduces this with the tool's vintage machinery: it truncates the data at 2021-01, 2022-01, … 2026-01 and 2026-03 … 2026-08, drops from each spec the outliers dated after the span (X-13 rejects regressors outside the series), runs the 127 total-nonfarm components for each span into `.seasreview-span/` (vintages `span-<end>`, about 90 s each, no history or filters) and `compare_total.R` stitches each month from the span BLS last adjusted it on (the `stitched` column). Data revisions and BLS's yearly model re-selection are not replayed: every span uses today's data and today's models. A few component specs are singular on the short spans (a 4/5-week dummy collinear with an outlier set); those series are filled from the current vintage.

## How close is the indirect SA to the published SA?

Vintage 2026-08, prior adjustments applied to the inputs and subtracted again from the results (`Rscript compare_total.R`), against the published `CES0000000001` (thousands of jobs on a level near 159,000), 2023 onward:

| indirect total | level mean abs gap | level max abs gap | MoM change mean abs gap | MoM max abs gap |
|---|---|---|---|---|
| sum of component SAs (with the manual outlier) | 20 | 79 | 23 | 88 |
| + specialty trade raked to its direct SA | 19 | 66 | 21 | 86 |
| + stitched from the spans BLS adjusted on | 11 | 66 | 14 | 54 |
| direct SA of the sum, for reference | 57 | 159 | 62 | 146 |

Published monthly changes average 121 in absolute value over the same period. By year, the stitched series is within 8 to 13 of the published level from 2021 on, and 26 to 66 before that: 2016 to 2020 were adjusted by BLS with the models and data spans of the time (the public specs start in 2016; back then they started earlier), which the public inputs cannot reproduce. The strike months of 2023-10/11 and 2024-10/11 sit at −14, +12, −15, +12.

Indirect beats direct clearly, as BLS's own practice would predict.

X-13 can also take prior adjustments itself: the `transform` spec accepts prior-adjustment factors (`data`/`file`, `type = permanent` or `temporary`), which in `seasonal` is the `xtrans` argument with `transform.type`. That route works multiplicatively for log-transformed series, so for additive counts like BLS's the pre-adjusted-input route above is the faithful one.
