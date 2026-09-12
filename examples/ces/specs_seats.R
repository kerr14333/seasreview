# SEATS twins of the BLS X-11 specs: same transform, ARIMA model, outliers and
# user-defined regressors, but SEATS decomposition instead of X-11. Ids get a
# `_seats` suffix; data(vintage) in seasreview.R serves them the same series.
files <- list.files("specs", pattern = "^(AE|CO).*\\.spc$", full.names = TRUE)
specs <- lapply(files, function(f) {
  a <- seasreview::sr_spc_args(f)
  a <- a[!startsWith(names(a), "x11")]
  a$x <- NULL                       # let data(vintage) supply the series
  a$seats.noadmiss <- "yes"         # X-13 falls back to a decomposable model when needed
  a
})
names(specs) <- paste0(sub("\\.spc$", "", basename(files)), "_seats")
specs
