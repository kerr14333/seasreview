# CES example

`examples/ces/` rebuilds BLS's first-preliminary seasonal adjustment of the Current Employment Statistics all-employees series from the inputs BLS publishes at <https://www.bls.gov/web/empsit/cesseasadj.htm>.

```sh
cd examples/ces
BLS_CONTACT_EMAIL=you@example.com Rscript fetch_ces.R 3     # 3 vintages
```

BLS refuses anonymous downloads, so the script sends your e-mail in the User-Agent. It downloads `ces.spec.ae.zip` (spec files), `ces.spec.other.zip` (the 4/5-week, pay-period and holiday dummy regressors) and the `ce.data.*.Employment` flat files, then writes:

- `specs/<id>.spc` — the BLS specs with `PRINT`/`SAVELOG` lines removed and file paths made local, plus `<id>.dat` with the NSA series from the flat file (the spec name `AE1011330000` maps to BLS series `CEU1011330001`);
- `specs_seats.R` — a `_seats` twin of every spec (same transform, ARIMA, outliers and regressors, SEATS instead of X-11), so X-11 as BLS runs it and SEATS can be compared series by series;
- `data/<vintage>.csv` — the newest month and successive one-month truncations (data revisions are not replayed), **with BLS's prior adjustments already applied**;
- `data/prior.csv` — those prior adjustments, in thousands, so the adjusted series can be put back on the published basis;
- `meta.R` — composites, groups and the list of series that make up total nonfarm.

## Prior adjustments

BLS modifies the NSA input before X-13 when a non-seasonal event would otherwise leak into the factors: strikers are added back (positive entries in `prior_adjustment_file.xlsx`) and the 2020 decennial-census hires are taken out (negative entries), then the same amounts are subtracted from the adjusted series so the strike dip or census bump reappears in the published SA. The file keys rows by a 14-digit code (10-digit tabcode plus a data-type suffix, `0013` for all employees) and gives amounts in persons.

`fetch_ces.R` reads it with `readxl`, keeps the all-employees rows whose tabcode matches a runnable series, converts to thousands and adds them to the vintage inputs. Nothing in the extension or the R package knows about this: the adjustment is plain data preparation, which is how any project with its own prior adjustments would handle it. `compare_total.R` subtracts the amounts again before comparing with the published series.

Then open `examples/ces/` in Positron and run a vintage: 260 series, about two minutes on twelve workers.

## Composites and the total

BLS adjusts most series at the 3-digit NAICS level and sums upward. Files named `CO…` are composites (a `composite{}` spec, summed from components) or their components. The script matches components to composites by tabcode stem, so `CO1021200000` (Mining except oil and gas) becomes an aggregate of `CO1021210000` + `CO1021220000` + `CO1021230000`, and `CO2023800000` (Specialty trade contractors) of its two `AE…` parts.

Two things the public zip does not state, both needed for a total that adds up:

- three basic series are **nested** inside another basic series and must not enter the total: Motor vehicles and parts (inside Transportation equipment), Commercial banking (inside Depository credit intermediation), Temporary help services (inside Employment services);
- Construction of buildings (2361, 2362) has composite specs but no published component specs; those two are run **directly** from their composite specs.

With those rules the `total_nonfarm` aggregate (127 series) reproduces the published NSA total `CEU0000000001` to rounding.

## How close is the indirect SA to the published SA?

Vintage 2026-08, prior adjustments applied to the inputs and subtracted again from the results (`compare_total.R`), against the published `CES0000000001` (thousands of jobs on a level near 159,000):

| | mean gap | mean abs gap | max abs gap |
|---|---|---|---|
| indirect SA level, 2023 onward | 0 | 20 | 79 |
| indirect SA month-to-month change, 2023 onward | 0 | 23 | 88 |
| direct SA of the sum, 2023 onward | 5 | 57 | 159 |

Published monthly changes average 128 in absolute value over the same period. The remaining gap is what the public inputs leave out: BLS's manual outliers (in `other.zip`, not applied here), the raking of residential and nonresidential specialty trade to their sum, and history for older years that BLS adjusted long ago on longer data spans (the largest level gaps are in 2016). Indirect beats direct clearly, as BLS's own practice would predict.

X-13 can also take prior adjustments itself: the `transform` spec accepts prior-adjustment factors (`data`/`file`, `type = permanent` or `temporary`), which in `seasonal` is the `xtrans` argument with `transform.type`. That route works multiplicatively for log-transformed series, so for additive counts like BLS's the pre-adjusted-input route above is the faithful one.
