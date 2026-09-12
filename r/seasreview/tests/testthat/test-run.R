test_that("build_seas_args merges saves and picks the method", {
  a <- build_seas_args(list(x11.save = "d4"), AirPassengers, "x11", list(enabled = TRUE, start = NULL))
  expect_true(all(c("d4", "d8", "d10", "d11") %in% a$x11.save))
  expect_equal(a$spectrum.save, c("sp0", "sp1", "sp2"))
  expect_true(all(HISTORY_TABLES %in% a$history.save))
  expect_true(isTRUE(a$out))
  b <- build_seas_args(list(), AirPassengers, "seats", list(enabled = FALSE))
  expect_null(b$history.save)
  expect_equal(b$spectrum.save, c("sp0", "s1s", "s2s"))
  expect_equal(spec_method(list(x11 = ""), "seats"), "x11")
  expect_equal(spec_method(list(seats.noadmiss = "yes"), "x11"), "seats")
  expect_equal(spec_method(list(), "x11"), "x11")
})

test_that("ts_dates labels monthly and quarterly series", {
  expect_equal(ts_dates(ts(1:3, start = c(2020, 11), frequency = 12)), c("2020-11", "2020-12", "2021-01"))
  expect_equal(ts_dates(ts(1:2, start = c(2020, 4), frequency = 4)), c("2020-10", "2021-01"))
  expect_equal(label_to_start("2021-04", 4), c(2021, 2))
})

test_that("sr_run writes bundles, rows, output and index (seats + x11 + error stub)", {
  p <- make_temp_project("
    list(
      air   = list(x = AirPassengers, transform.function = 'log'),
      airx  = list(x = AirPassengers, x11 = '', transform.function = 'log'),
      broke = list(transform.function = 'log')   # no x and no data(): error stub
    )")
  v <- sr_run(p)
  expect_equal(v, "1960-12")
  vdir <- file.path(p$root, ".seasreview", "vintages", v)
  expect_true(file.exists(file.path(vdir, "air.json")))
  expect_true(file.exists(file.path(vdir, "air.out.html")))
  expect_true(file.exists(file.path(vdir, "rows", "air.json")))
  expect_true(file.exists(file.path(vdir, "index.json")))

  b <- read_bundle_file(p, v, "air")
  expect_equal(b$status, "ok")
  expect_equal(b$method, "seats")
  expect_equal(b$mode, "mult")
  expect_length(b$dates, 144)
  expect_length(b$series$sa, 144)
  expect_equal(b$series$orig, as.numeric(AirPassengers))
  expect_equal(b$si_source, "derived")
  expect_true(all(abs(b$series$si - b$series$seasonal * b$series$irregular) < 1e-6, na.rm = TRUE))
  expect_length(b$spectrum$freq, 61)
  expect_length(b$spectrum$sa, 61)
  expect_true(is.character(b$model$arima))
  expect_true(is.numeric(b$model$aicc))
  expect_true("qssadj" %in% names(b$diagnostics$qs))
  expect_null(b$diagnostics$m)
  expect_null(b$history)
  expect_true(!is.null(b$series$fct$fct))

  bx <- read_bundle_file(p, v, "airx")
  expect_equal(bx$method, "x11")
  expect_equal(bx$si_source, "d8")
  expect_true(is.numeric(bx$diagnostics$m$m7))
  expect_true(is.numeric(bx$diagnostics$q))
  expect_length(bx$spectrum$irr, 61)

  be <- read_bundle_file(p, v, "broke")
  expect_equal(be$status, "error")
  expect_match(be$error, "no data")

  idx <- jsonlite::read_json(file.path(vdir, "index.json"), simplifyVector = TRUE)
  expect_equal(idx$n, 3)
  expect_setequal(idx$rows$id, c("air", "airx", "broke"))
  expect_equal(idx$rows$status[idx$rows$id == "broke"], "error")
  expect_true(is.list(idx$rows$flags))
  expect_equal(nrow(idx$rows), 3)
  # scalars must not leak out as one-element arrays (AsIs slicing)
  expect_true(is.numeric(idx$rows$qs_sa_p))
  expect_true(is.numeric(idx$rows$qs_sa))
  expect_true(is.numeric(idx$rows$aicc))
  expect_true(is.character(idx$rows$arima))
})

test_that("parallel workers produce the same bundles as a sequential run", {
  skip_on_cran()
  p <- make_temp_project("
    list(
      a = list(x = AirPassengers, transform.function = 'log'),
      b = list(x = AirPassengers, x11 = ''),
      c = list(x = ts(as.numeric(AirPassengers) + 100, start = start(AirPassengers), frequency = 12)),
      broke = list(transform.function = 'log')
    )")
  out <- capture.output(v <- sr_run(p, vintage = "seq", workers = 1))
  out2 <- capture.output(v2 <- sr_run(p, vintage = "par", workers = 2))
  expect_equal(sum(grepl("^\\[seasreview\\] [0-9]/4 ", out2)), 4)
  for (id in c("a", "b", "c")) {
    s <- read_bundle_file(p, "seq", id); q <- read_bundle_file(p, "par", id)
    expect_equal(q$status, "ok")
    expect_equal(q$series$sa, s$series$sa)
    expect_equal(q$model$arima, s$model$arima)
  }
  expect_equal(read_bundle_file(p, "par", "broke")$status, "error")
  expect_true(!is.null(seasreview:::.sr_cache[["cluster"]]))
  sr_stop_cluster()
  expect_null(seasreview:::.sr_cache[["cluster"]])
})

test_that("history spec is extracted and summarised", {
  p <- make_temp_project("list(air = list(x = AirPassengers, transform.function = 'log'))", history = "TRUE")
  v <- sr_run(p)
  b <- read_bundle_file(p, v, "air")
  h <- b$history
  expect_false(is.null(h))
  expect_equal(length(h$dates), length(h$sa_conc))
  expect_equal(length(h$sa_rev), length(h$sa_final))
  expect_true(h$summary$mean_abs_rev > 0)
  expect_equal(h$rev_units, "pct")
  # The X-13 revision series equals final-minus-concurrent in percent (mult).
  pct <- (h$sa_final - h$sa_conc) / h$sa_conc * 100
  expect_true(max(abs(pct - h$sa_rev), na.rm = TRUE) < 1e-3)
  idx <- jsonlite::read_json(file.path(p$root, ".seasreview", "vintages", v, "index.json"), simplifyVector = TRUE)
  expect_true(idx$rows$has_history[1])
})

test_that("sr_push exports a console object with the same layout", {
  p <- make_temp_project("list(air = list(x = AirPassengers))")
  m <- seasonal::seas(AirPassengers, out = TRUE)
  v <- sr_push(m, "adhoc", project = p, vintage = "2000-01")
  expect_equal(v, "2000-01")
  b <- read_bundle_file(p, "2000-01", "adhoc")
  expect_equal(b$status, "ok")
  expect_length(b$series$sa, 144)
})

test_that("history window defaults to the last 4 months and can be widened or disabled", {
  p <- make_temp_project("list(air = list(x = AirPassengers, transform.function = 'log'))", history = "TRUE")
  expect_equal(p$history$months, 4L)
  v <- sr_run(p)
  h <- read_bundle_file(p, v, "air")$history
  expect_equal(h$months, 4)
  expect_equal(h$dates, c("1960-08", "1960-09", "1960-10", "1960-11"))   # 4 revisable months; Dec = final
  expect_equal(history_start_for(AirPassengers, 4), "1960.aug")
  expect_equal(history_start_for(stats::ts(1:30, start = c(2024, 11), frequency = 12), 6), "2026.oct")
  v2 <- sr_run(p, history = list(enabled = TRUE, months = 12), vintage = "wide")
  expect_length(read_bundle_file(p, "wide", "air")$history$dates, 12)
  v3 <- sr_run(p, history = list(enabled = TRUE, months = 0), vintage = "full")
  hf <- read_bundle_file(p, "full", "air")$history
  expect_null(hf$months)
  expect_true(length(hf$dates) > 40)
  a <- build_seas_args(list(history.start = "1959.jan"), AirPassengers, "seats", p$history)
  expect_equal(a$history.start, "1959.jan")                              # a spec's own start wins
})

test_that("spec_call_string summarises data-sized arguments", {
  xr <- stats::ts(matrix(0, 60, 3), start = c(2020, 1), frequency = 12)
  s <- spec_call_string(list(x = AirPassengers, xreg = xr, regression.usertype = "td", arima.model = "(0 1 1)(0 1 1)"))
  expect_match(s, "<ts 2020-01 to 2024-12, 3 columns>", fixed = TRUE)
  expect_match(s, 'regression.usertype = "td"', fixed = TRUE)
  expect_false(grepl("AirPassengers|0, 0, 0", s))
  expect_lt(nchar(s), 200)
})

test_that("parse_outlier reads numeric periods as months for monthly series", {
  expect_equal(parse_outlier("TC2020.04")$date, "2020-04")
  expect_equal(parse_outlier("LS2021.10")$date, "2021-10")
  expect_equal(parse_outlier("ao1951.May")$date, "1951-05")
  expect_equal(parse_outlier("AO2020.2", period = 4)$date, "2020-04")
  expect_null(parse_outlier("AO2020.13"))
  m <- seasonal::seas(AirPassengers, regression.variables = c("tc1955.04", "ls1957.10"), regression.aictest = NULL, outlier = NULL)
  mod <- extract_model(m, seasonal::udg(m))
  expect_setequal(vapply(mod$outliers, function(o) paste0(o$type, o$date), ""), c("TC1955-04", "LS1957-10"))
})
