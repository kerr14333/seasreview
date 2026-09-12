test_that("history extraction carries ARMA/TD/likelihood coefficient paths", {
  p <- make_temp_project("list(air = list(x = AirPassengers, transform.function = 'log', regression.variables = c('td', 'easter[8]')))", history = "TRUE")
  v <- sr_run(p)
  h <- read_bundle_file(p, v, "air")$history
  expect_false(is.null(h$params))
  expect_true(length(h$params$arma) >= 1)
  expect_equal(length(h$params$arma[[1]]), length(h$dates))
  expect_true(all(c("Mon", "Sat") %in% names(h$params$td)))
  expect_equal(length(h$params$aicc), length(h$dates))
})

test_that("sr_param_history re-estimates a frozen model on expanding windows", {
  p <- make_temp_project("list(air = list(x = AirPassengers, transform.function = 'log', regression.variables = c('td', 'easter[8]'), arima.model = '(0 1 1)(0 1 1)'))")
  v <- sr_run(p, history = FALSE)
  path <- sr_param_history(p, "air", v, n = 4, step = 3, workers = 1)
  expect_true(file.exists(path))
  j <- jsonlite::read_json(path, simplifyVector = TRUE)
  expect_equal(j$id, "air")
  expect_length(j$dates, 4)
  expect_equal(j$dates[4], "1960-12")
  expect_true(all(j$status == "ok"))
  expect_true("MA-Seasonal-12" %in% names(j$coef))
  expect_length(j$coef[["MA-Seasonal-12"]]$est, 4)
  expect_true(all(j$coef[["MA-Seasonal-12"]]$se > 0))
  expect_true(all(diff(j$nobs) == 3))
  # last window = full sample: must reproduce the bundle's coefficient
  b <- read_bundle_file(p, v, "air")
  full <- b$model$coef[b$model$coef$name == "MA-Seasonal-12", "est"]
  expect_equal(j$coef[["MA-Seasonal-12"]]$est[4], full, tolerance = 1e-3)
})

test_that("rolling windows drop outliers outside the window and record starts", {
  p <- make_temp_project("list(air = list(x = AirPassengers, transform.function = 'log', arima.model = '(0 1 1)(0 1 1)', regression.variables = 'ao1951.May'))")
  v <- sr_run(p, history = FALSE)
  path <- sr_param_history(p, "air", v, n = 3, step = 6, window = "rolling", width = 72, workers = 1)
  j <- jsonlite::read_json(path, simplifyVector = TRUE)
  expect_equal(j$window, "rolling"); expect_equal(j$width, 72)
  expect_true(all(j$status == "ok"))
  expect_true(all(j$nobs == 72))
  expect_equal(j$starts[3], "1955-01")
  expect_false("AO1951.May" %in% names(j$coef) && all(!is.na(j$coef[["AO1951.May"]]$est)))
  expect_true(all(is.finite(j$resid_sd)))
})

test_that("history bundles carry forecast-error paths", {
  p <- make_temp_project("list(air = list(x = AirPassengers, transform.function = 'log'))", history = "list(enabled = TRUE, months = 24)")
  v <- sr_run(p)
  h <- read_bundle_file(p, v, "air")$history
  expect_true(!is.null(h$params$fcst$lead1))
  expect_equal(h$params$fcst$lead1$lead, 1)
  expect_equal(length(h$params$fcst$lead1$error), length(h$dates))
  expect_true(!is.null(h$params$fcst$lead12))
})

test_that("history falls back when X-13 rejects the ARMA coefficient path", {
  # (0 1 0)(0 1 0) has no free ARMA coefficients: X-13 refuses history.estimates = arma.
  p <- make_temp_project("list(air = list(x = AirPassengers, transform.function = 'log', arima.model = '(0 1 0)(0 1 0)', regression.aictest = NULL))", history = "TRUE")
  v <- sr_run(p)
  b <- read_bundle_file(p, v, "air")
  expect_equal(b$status, "ok")
  expect_false(is.null(b$history))                      # history kept, minus the ARMA path
  expect_true(is.null(b$history$params$arma) || length(b$history$params$arma) == 0)
  expect_true(length(b$history$sa_conc) > 0)
  expect_true(any(grepl("ARMA coefficient path skipped", b$warnings)))
  idx <- jsonlite::read_json(file.path(p$root, ".seasreview", "vintages", v, "index.json"), simplifyVector = TRUE)
  expect_true("warnings" %in% idx$rows$flags[[1]])
})

test_that("sr_param_history runs windows on workers", {
  skip_on_cran()
  p <- make_temp_project("list(air = list(x = AirPassengers, transform.function = 'log', arima.model = '(0 1 1)(0 1 1)'))")
  v <- sr_run(p, history = FALSE)
  out <- capture.output(path <- sr_param_history(p, "air", v, n = 4, step = 2, workers = 2))
  expect_equal(sum(grepl("params:air ok", out)), 4)
  j <- jsonlite::read_json(path, simplifyVector = TRUE)
  expect_equal(j$dates, c("1960-06", "1960-08", "1960-10", "1960-12"))
  sr_stop_cluster()
})
