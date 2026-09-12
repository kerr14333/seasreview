# Generates data/<vintage>.csv for two vintages (2026-07 and 2026-08) and the
# native .spc example. Nine synthetic monthly series, 2010-01 .. 2026-08, each
# with a different kind of seasonality and planted outliers (see README.md for
# the list), plus AirPassengers as a native .spc file. Run from this folder.
set.seed(20260912)

start <- c(2010, 1)
n <- 12 * 16 + 8                                   # 2010-01 .. 2026-08
dates <- seq(as.Date("2010-01-01"), by = "month", length.out = n)
month <- as.integer(format(dates, "%m"))
year  <- as.integer(format(dates, "%Y"))
t     <- seq_len(n)
idx   <- function(ym) which(format(dates, "%Y-%m") == ym)

# --- calendar effects ------------------------------------------------------
# Trading day for a flow series: length-of-month effect (log days / average
# days, which is what X-13's leap-year term in `td` expects) plus the excess of
# weekdays over 5/7 of the month's days.
ndays <- vapply(seq_along(dates), function(i) {
  d <- seq(dates[i], by = "day", length.out = 31)
  sum(format(d, "%m") == format(dates[i], "%m"))
}, numeric(1))
weekdays_in_month <- vapply(seq_along(dates), function(i) {
  d <- seq(dates[i], by = "day", length.out = ndays[i])
  sum(!format(d, "%u") %in% c("6", "7"))
}, numeric(1))
lom <- log(ndays / (365.25 / 12))
td_excess <- weekdays_in_month - 5 / 7 * ndays

# Easter (Gregorian, Anonymous algorithm) and the share of the 8 days before
# Easter that fall in March: the easter[8] regressor.
easter_date <- function(y) {
  a <- y %% 19; b <- y %/% 100; c <- y %% 100; d <- b %/% 4; e <- b %% 4
  f <- (b + 8) %/% 25; g <- (b - f + 1) %/% 3; h <- (19 * a + b - d - g + 15) %% 30
  i <- c %/% 4; k <- c %% 4; l <- (32 + 2 * e + 2 * i - h - k) %% 7
  m <- (a + 11 * h + 22 * l) %/% 451
  mo <- (h + l - 7 * m + 114) %/% 31; da <- ((h + l - 7 * m + 114) %% 31) + 1
  as.Date(sprintf("%d-%02d-%02d", y, mo, da))
}
easter8 <- numeric(n)
for (y in unique(year)) {
  win <- easter_date(y) - 8:1
  easter8[idx(sprintf("%d-03", y))] <- mean(format(win, "%m") == "03")
  easter8[idx(sprintf("%d-04", y))] <- mean(format(win, "%m") == "04")
}

# --- building blocks -------------------------------------------------------
# Seasonal pattern from a 12-vector of monthly effects (mean zero).
pattern <- function(eff) { eff <- eff - mean(eff); eff[month] }
smooth12 <- function(amp, phase = 0, second = 0.4) amp * (sin(2 * pi * (1:12 - phase) / 12) + second * cos(4 * pi * (1:12 - phase) / 12))

# Outliers in log/level units. mult = TRUE applies exp(effect).
ao <- function(at, size) { e <- numeric(n); e[idx(at)] <- size; e }
ls <- function(at, size) { e <- numeric(n); e[t >= idx(at)] <- size; e }
tc <- function(at, size, rate = 0.7) { e <- numeric(n); k <- t >= idx(at); e[k] <- size * rate^(t[k] - idx(at)); e }

mult_series <- function(level, growth, seas, noise, effects = 0, ar = 0) {
  irr <- if (ar == 0) rnorm(n, 0, noise) else as.numeric(stats::arima.sim(list(ar = ar), n = n, sd = noise))
  y <- level * exp(growth * t + seas + effects + irr)
  stats::ts(round(y, 1), start = start, frequency = 12)
}
add_series <- function(level, slope, seas, noise, effects = 0) {
  y <- level + slope * t + seas + effects + cumsum(rnorm(n, 0, noise / 3)) + rnorm(n, 0, noise)
  stats::ts(round(y, 1), start = start, frequency = 12)
}

series <- list()

# 1. mfg: stable multiplicative seasonality, trading day, LS 2020-04 and TC 2021-03.
series$mfg <- mult_series(12000, 0.0015, pattern(smooth12(0.05)), 0.008,
                          effects = lom + 0.006 * td_excess + ls("2020-04", -0.09) + tc("2021-03", 0.06))

# 2. constr: strong seasonality (winter trough, summer peak), AO 2014-02 (hard winter).
constr_eff <- c(-0.25, -0.22, -0.10, 0.02, 0.10, 0.14, 0.15, 0.14, 0.10, 0.06, -0.03, -0.11)
series$constr <- mult_series(7000, 0.0025, pattern(constr_eff), 0.012,
                             effects = ao("2014-02", -0.12), ar = 0.3)

# 3. retail: December peak, January trough, trading day, LS 2018-06.
retail_eff <- c(-0.12, -0.10, -0.02, -0.01, 0.02, 0.01, 0.00, 0.02, -0.02, 0.01, 0.06, 0.25)
series$retail <- mult_series(15000, 0.002, pattern(retail_eff), 0.006,
                             effects = lom + 0.006 * td_excess + ls("2018-06", 0.08))

# 4. leisure: evolving seasonality (amplitude grows 0.6x -> 1.5x over the sample), TC 2020-04.
grow <- seq(0.6, 1.5, length.out = n)
series$leisure <- mult_series(5000, 0.003, grow * pattern(smooth12(0.12, phase = 3, second = 0.2)), 0.010,
                              effects = tc("2020-04", -0.45, rate = 0.85))

# 5. health: smooth trend, no seasonality worth the name, no outliers.
series$health <- mult_series(9000, 0.0022, pattern(smooth12(0.004)), 0.004)

# 6. finance: additive seasonality whose pattern changes in 2019-01 (seasonal break), AO 2023-07.
fin_old <- c(3, 1, -2, -3, -1, 0, 1, 2, 0, -1, -1, 1) * 40
fin_new <- c(-3, -1, 2, 3, 1, 0, -1, -2, 0, 1, 1, -1) * 40
fin_seas <- ifelse(t < idx("2019-01"), pattern(fin_old), pattern(fin_new))
series$finance <- add_series(4000, 1.5, fin_seas, 25, effects = ao("2023-07", 300))

# 7. noisy: weak seasonality under a large irregular.
series$noisy <- mult_series(3000, 0.0005, pattern(smooth12(0.03)), 0.06)

# 8. taxes: additive, spikes in quarter-end months (dominant 4-cycles-per-year harmonic), AO 2020-07.
tax_eff <- c(0, 0, 5, 1, 0, 5, 0, 0, 5, 0, 0, 7) * 60
series$taxes <- add_series(2500, 0.8, pattern(tax_eff), 30, effects = ao("2020-07", 400))

# 9. candy: Easter effect (easter[8]) on top of a Halloween/December pattern, AO 2020-04.
candy_eff <- c(-0.10, 0.05, -0.02, -0.04, -0.05, -0.08, -0.08, -0.04, 0.00, 0.18, 0.02, 0.16)
series$candy <- mult_series(800, 0.001, pattern(candy_eff), 0.010,
                            effects = lom + 0.004 * td_excess + 0.12 * easter8 + ao("2020-04", -0.15))

# --- vintages --------------------------------------------------------------
write_vintage <- function(vintage, end) {
  cols <- lapply(series, function(s) as.numeric(window(s, end = end)))
  len <- max(lengths(cols))
  cols <- lapply(cols, function(v) c(v, rep(NA, len - length(v))))
  df <- data.frame(date = format(dates[seq_len(len)], "%Y-%m"), cols, check.names = FALSE)
  dir.create("data", showWarnings = FALSE)
  utils::write.csv(df, sprintf("data/%s.csv", vintage), row.names = FALSE)
}
write_vintage("2026-07", c(2026, 7))
write_vintage("2026-08", c(2026, 8))

# --- native .spc example: AirPassengers in datevalue format next to the spec.
dir.create("specs", showWarnings = FALSE)
ap <- AirPassengers
dv <- data.frame(year = floor(time(ap) + 1e-8), month = cycle(ap), value = as.numeric(ap))
utils::write.table(dv, "specs/air_spc.dat", row.names = FALSE, col.names = FALSE)
writeLines(c(
  "series{",
  "  title = \"AirPassengers via spc\"",
  "  file = \"air_spc.dat\"",
  "  format = \"datevalue\"",
  "  period = 12",
  "}",
  "transform{ function = log }",
  "regression{ variables = (td easter[8]) }",
  "arima{ model = (0 1 1)(0 1 1) }",
  "x11{ }"
), "specs/air_spc.spc")
cat("wrote data/2026-07.csv data/2026-08.csv specs/air_spc.spc\n")
