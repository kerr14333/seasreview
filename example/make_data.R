# Generates example/data/<vintage>.csv for two vintages (2026-07 and 2026-08).
# Six synthetic monthly series: mfg, constr, retail (components of `total`),
# plus air (AirPassengers rescaled), noisy, and quiet. Run from example/.
set.seed(20260911)

make_series <- function(n, level, trend, seas_amp, noise, start = c(2010, 1), mult = TRUE, breaks = NULL) {
  t <- seq_len(n)
  month <- ((start[2] - 1 + t - 1) %% 12) + 1
  sf <- seas_amp * sin(2 * pi * month / 12) + 0.4 * seas_amp * cos(4 * pi * month / 12)
  tr <- level + trend * t
  if (!is.null(breaks)) for (b in breaks) tr[t >= b$at] <- tr[t >= b$at] + b$size
  y <- if (mult) tr * (1 + sf) * exp(rnorm(n, 0, noise)) else tr + sf * level + rnorm(n, 0, noise * level)
  stats::ts(round(y, 1), start = start, frequency = 12)
}

n <- 12 * 16 + 8   # 2010-01 .. 2026-08
series <- list(
  mfg    = make_series(n, 12000, 4, 0.05, 0.010, breaks = list(list(at = 124, size = -900))),
  constr = make_series(n, 7000, 9, 0.18, 0.015),
  retail = make_series(n, 15000, 12, 0.10, 0.008, breaks = list(list(at = 100, size = 1500))),
  noisy  = make_series(n, 3000, 1, 0.08, 0.06),
  quiet  = make_series(n, 500, 0.5, 0.02, 0.004, mult = FALSE)
)
air <- window(stats::ts(c(as.numeric(AirPassengers), as.numeric(AirPassengers) * 1.3), start = c(2010, 1), frequency = 12),
              end = c(2026, 8))
series$air <- air * 10

write_vintage <- function(vintage, end) {
  cols <- lapply(series, function(s) as.numeric(window(s, end = end)))
  len <- max(lengths(cols))
  cols <- lapply(cols, function(v) c(v, rep(NA, len - length(v))))
  dates <- format(seq(as.Date("2010-01-01"), by = "month", length.out = len), "%Y-%m")
  df <- data.frame(date = dates, cols, check.names = FALSE)
  dir.create("data", showWarnings = FALSE)
  utils::write.csv(df, sprintf("data/%s.csv", vintage), row.names = FALSE)
}
write_vintage("2026-07", c(2026, 7))
write_vintage("2026-08", c(2026, 8))

# Native .spc example: AirPassengers in datevalue format next to the spec.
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
