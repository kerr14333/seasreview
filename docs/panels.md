# Panels

Use this page when you need to decode a Seasonal Review view: what the controls do, where each number comes from, and which caveats matter.

## Seasonal Review tree

The tree is organized as vintages, newest first. Under each vintage you see aggregates, then groups, then series. If there are no aggregate folders and only one group, the series appear directly under the vintage.

Series icons use the worst state in the row:

| icon state | source |
|---|---|
| red error | `error` or `spec_unsupported` |
| orange warning | `qs_sa`, `peak_seas`, or `m7` |
| yellow info | any other flag |
| green pass | no flags |

The description shows the method, ARIMA model, flags, and a `Δ` marker when the drift file says the row changed from the previous vintage. Drift checks status, method, transform, adjustment mode, ARIMA model, outliers, spec hash, and regressor count.

Right-click a series to open X-13 output or re-run it. Right-click a vintage to delete it.

## Summary table

The Summary table is one row per series in the selected vintage. Click a header to sort. Click a row to open the series panel.

The text filter matches id, group, or ARIMA model. `flagged only` keeps rows with at least one flag. `changed only` appears when a previous vintage exists and keeps rows whose drift entry changed.

| column | meaning |
|---|---|
| `series`, `group`, `status` | identity and run state |
| `method`, `transform`, `ARIMA` | adjustment method and regARIMA setup |
| `outliers` | outlier count; hover for labels |
| `AICc` | small-sample corrected AIC |
| `M7`, `Q` | X-11 quality statistics, shown only when at least one row used X-11 |
| `QS(SA) p` | QS p-value for residual seasonality in the adjusted series |
| `peaks` | seasonal / trading-day spectral peak labels |
| `mean |rev|` | mean absolute SA revision from the X-13 history spec, shown only when history exists |
| `Δ vs <vintage>`, `ΔAICc` | drift fields and AICc change from the previous vintage |
| `flags` | review flags |

Changed cells are highlighted.

## Review flags

| flag | condition |
|---|---|
| `error` | the run failed |
| `spec_unsupported` | a native `.spc` file could not be imported |
| `qs_sa` | QS p-value for the seasonally adjusted series is below 0.01 |
| `qs_irr` | QS p-value for the irregular series is below 0.01 |
| `peak_seas` | X-13 found a seasonal spectral peak in the SA or irregular spectrum |
| `peak_td` | X-13 found a trading-day spectral peak in the SA or irregular spectrum |
| `m7` | X-11 M7 is above 1 |
| `q` | X-11 Q is above 1 |
| `nonnormal` | residual normality test p-value is below 0.01 |
| `many_outliers` | the model has five or more outlier regressors |
| `warnings` | `seasonal::seas()` raised warnings |

## Series panel

The header shows id, vintage, method, transform, ARIMA model, span, observation count, group, flags, a Summary link, and `re-run`. Failed runs show the error and the attempted `seas()` call.

### Overview

The main plot overlays original NSA, seasonally adjusted, trend, and saved forecasts with a 95% interval. Controls switch log scale on or off and set the span to full history, 3 years, 5 years, or 10 years.

The lower plots show the irregular component and `NSA - SA` in level units. For multiplicative adjustments, irregular is a factor; for additive adjustments, it is an amount.

### Seasonal / SI

The first plot shows the seasonal component with SI points through time. SI comes from X-11 table D8 for X-11 runs. For SEATS, it is derived from seasonal and irregular components.

The month plot groups SI dots and seasonal lines by month, or by quarter for quarterly series. Within each group, years run left to right. A line that misses its dots or crosses its group mean is where the filter is struggling.

### Spectrum

The spectrum plot uses decibels. It can include the differenced original series, the adjusted series, and the irregular. Orange dotted lines mark seasonal frequencies `k / period`; monthly series also mark trading-day frequencies `0.348` and `0.432`.

The chips report X-13 seasonal and trading-day peak labels. The table lists peak statistics for `spcori`, `spcsa`, `spcirr`, and `spcrsd`: `t1`, `t2`, `s1` through `s5`, and `dom`.

X-13 can skip spectrum tables for short series. In that case the tab shows a note instead of a plot.

### Filters

Filters are stored for SEATS runs. X-13 does not output X-11 filter weights as tables, so X-11 series show a note.

The tab compares concurrent one-sided filters with symmetric final filters for either the SA or trend estimate. It also shows squared gain, time shift, Wiener-Kolmogorov end filters, and a table of squared gain at seasonal frequencies.

The finite-sample SEATS filters come from a second X-13 call with `seats.finite = "yes"`. The package keeps that call separate from the history run because the combination is slow. The estimates from the main run are unchanged.

### Diagnostics

The QS table includes the rows returned by `seasonal::qs()`: original, adjusted, irregular, and residual series, with extreme-value-adjusted rows when X-13 reports them. Low p-values on adjusted, irregular, or residual rows point to residual seasonality.

Residual diagnostics show Ljung-Box results, skewness, kurtosis, and the normality test p-value.

X-11 runs also show M1 through M11, Q, Q2, selected filters, I/S ratio, stable-seasonality F-test, moving-seasonality F-test, Kruskal-Wallis, and X-11's identifiable-seasonality verdict. SEATS runs do not have M and Q statistics.

### Model

The Model tab lists ARIMA, transform, AICc, AIC, BIC, log-likelihood, observations, and regressor count. Coefficient tables separate ARMA terms, regressors, and outliers. The tab also shows the compact `seas()` call stored with the bundle and the spec hash.

### Parameters

Parameters has three reference views for model stability.

`Full re-estimation of the frozen model` runs `sr_param_history()` on demand. It freezes the full-sample model with `seasonal::static()` and re-estimates it on expanding or rolling windows. The charts show coefficient paths with +/-2 standard errors, residual standard deviation, and Ljung-Box p-values. A `YYYY-MM` change point adds a vertical marker and before/after columns to the table.

`X-13 history spec: expanding spans` appears when the vintage was run with history. It shows ARMA paths, trading-day paths, AICc, and forecast errors from the history spec. For multiplicative adjustments, forecast errors are on the log scale.

`Full-sample estimates by vintage` compares coefficient estimates across stored vintages. If ARIMA orders differ, the tab warns that the estimates are not like-for-like.

### Revisions

Within-run revisions come from the X-13 history spec. The measure selector switches between SA, month-on-month SA change, seasonal factor, and trend. For each measure, the tab plots concurrent vs final values and `final - concurrent`.

The key values report mean revision, mean absolute revision, and max absolute revision. SA-specific rows also show the X-13 revision units, level revisions, and SA-change revisions.

Across stored vintages, the tab can overlay vintages or plot latest minus each earlier vintage for SA, seasonal component, or trend. The comparison window is last 3, 4, 6, 12, or 24 months, or full span. The default is `history$months` when positive, otherwise 4. The statistics table uses the selected window.

The drift table lists model and diagnostic fields by vintage: end date, method, transform, ARIMA, outlier changes, AICc, M7, Q, QS(SA) p, mean absolute revision, flags, and spec changes.

### X-13 output

Shows the HTML output X-13 wrote for the series in a sandboxed frame.

## Aggregate panel

The aggregate header lists components, missing components, direct-run flags, and any direct-run error. Component names are links to their series panels.

### Contributions

The measure selector controls the decomposition:

| measure | definition |
|---|---|
| month-on-month change of SA, level | component `SA_t - SA_{t-1}` |
| month-on-month change of SA, percentage points | component change divided by lagged indirect SA, times 100 |
| seasonal amount, level | component `NSA - SA` |
| history revision, level | final minus concurrent SA from the history spec |
| vintage revision, level | current vintage SA minus previous vintage SA |

The plot keeps the largest contributors as separate bars and groups the rest as `others`. The indirect aggregate is a line; the direct aggregate is markers when a direct run exists.

For revision measures, the window selector is last 3, 4, 6, 12, or 24 months, or full span. The table uses the same revision window and reports mean, mean absolute, and max revision per vintage where applicable.

All contribution decompositions are in level units, so additive and multiplicative component adjustments can be mixed.

### Direct vs indirect

Compares the NSA sum, indirect SA sum, and direct SA from one `seas()` run on the NSA sum. The difference plot is `direct - indirect`; the key values include mean absolute difference, direct method, and direct ARIMA.

### Residual seasonality

Residual seasonality runs X-13 with X-11 on the indirect SA, direct SA, and NSA sum as diagnostic input series. The NSA sum is included as a reference and is expected to look seasonal.

The table shows QS tests, seasonal spectral peaks, stable and moving seasonality F-tests, Kruskal-Wallis, identifiable seasonality, M7, and the diagnostic regARIMA model. The periodogram marks seasonal frequencies.

### Direct X-13 output

Shows the direct aggregate run's HTML output. If there is no direct run, the panel shows a note.
