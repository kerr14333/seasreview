two_component_project <- function(history = "FALSE") {
  make_temp_project("
    a <- AirPassengers
    b <- ts(as.numeric(AirPassengers) * 0.5 + 50, start = start(AirPassengers), frequency = 12)
    list(
      a = list(x = a, transform.function = 'log'),
      b = list(x = b, transform.function = 'none', x11 = '')    # additive X-11 component
    )",
    aggregates = "list(tot = c('a', 'b'))", history = history)
}

test_that("aggregate contributions decompose exactly and mix add/mult components", {
  p <- two_component_project()
  v <- sr_run(p)
  ag <- read_bundle_file(p, v, "tot", sub = "aggregates")
  expect_equal(ag$status, "ok")
  expect_equal(ag$components, c("a", "b"))
  n <- length(ag$dates)
  expect_equal(ag$nsa_sum, as.numeric(AirPassengers) + as.numeric(AirPassengers) * 0.5 + 50, tolerance = 1e-6)
  # seasonal amounts sum to NSA - indirect SA
  s_sum <- ag$contrib$seasonal$a + ag$contrib$seasonal$b
  expect_equal(s_sum, ag$indirect$seasonal_amount, tolerance = 1e-6)
  # MoM contributions sum to the change in indirect SA
  mom_sum <- ag$contrib$mom$a + ag$contrib$mom$b
  expect_equal(mom_sum[-1], ag$contrib$mom_total[-1], tolerance = 1e-6)
  expect_true(is.na(mom_sum[1]))
  pct_sum <- ag$contrib$mom_pct$a + ag$contrib$mom_pct$b
  expect_equal(pct_sum[-1], diff(ag$indirect$sa) / head(ag$indirect$sa, -1) * 100, tolerance = 1e-6)
  # direct run happened
  expect_length(ag$direct$sa, n)
  expect_length(ag$diff, n)
  expect_true(file.exists(file.path(p$root, ".seasreview", "vintages", v, "aggregates", "tot.direct.json")))
  expect_null(ag$contrib$revision_history)
  expect_null(ag$contrib$revision_vintage)
  # residual seasonality diagnostics on the indirect and direct SA, and the NSA sum for reference
  rs <- ag$residual_seasonality
  expect_null(rs$indirect$error)
  expect_length(rs$indirect$qs$series, 2)
  expect_true(rs$nsa$qs$series[2] < 0.01)          # the NSA sum is seasonal
  expect_true(rs$indirect$qs$series[2] > 0.05)     # the indirect SA is not
  expect_true(is.logical(rs$indirect$flag))
  expect_true(length(rs$indirect$spectrum$freq) > 10)
})

test_that("drift and vintage-based revisions appear with two vintages", {
  p <- two_component_project(history = "TRUE")
  # Vintage 1: truncated data; vintage 2: full data.
  specs <- sr_specs(p)
  short <- lapply(specs, function(s) { s$x <- window(s$x, end = c(1960, 11)); s })
  writeLines("
    a <- window(AirPassengers, end = c(1960, 11))
    b <- window(ts(as.numeric(AirPassengers) * 0.5 + 50, start = start(AirPassengers), frequency = 12), end = c(1960, 11))
    list(a = list(x = a, transform.function = 'log'), b = list(x = b, transform.function = 'none', x11 = ''))",
    file.path(p$root, "specs.R"))
  v1 <- sr_run(p)
  expect_equal(v1, "1960-11")
  writeLines("
    a <- AirPassengers
    b <- ts(as.numeric(AirPassengers) * 0.5 + 50, start = start(AirPassengers), frequency = 12)
    list(a = list(x = a, transform.function = 'log', arima.model = '(1 1 0)(0 1 1)'), b = list(x = b, transform.function = 'none', x11 = ''))",
    file.path(p$root, "specs.R"))
  Sys.sleep(1.1)  # make sure the mtime-based spec cache notices the rewrite
  v2 <- sr_run(p)
  expect_equal(v2, "1960-12")
  expect_equal(sr_vintages(p), c("1960-11", "1960-12"))

  d <- jsonlite::read_json(file.path(p$root, ".seasreview", "drift.json"), simplifyVector = FALSE)
  expect_equal(unlist(d$vintages), c("1960-11", "1960-12"))
  rows_a <- d$series$a
  expect_length(rows_a, 2)
  expect_null(rows_a[[1]]$changed)
  expect_true(isTRUE(rows_a[[2]]$changed$spec_hash))
  expect_true(isTRUE(rows_a[[2]]$changed$arima))
  expect_true(is.numeric(rows_a[[2]]$delta$aicc))

  ag <- read_bundle_file(p, v2, "tot", sub = "aggregates")
  rv <- ag$contrib$revision_vintage
  expect_equal(rv$prev_vintage, "1960-11")
  expect_equal(rv$components$a + rv$components$b, rv$indirect, tolerance = 1e-6)
  expect_length(rv$direct, length(rv$dates))
  rh <- ag$contrib$revision_history
  expect_false(is.null(rh))
  expect_equal(rh$components$a + rh$components$b, rh$indirect, tolerance = 1e-6)
})
