# Small helpers shared across the package: date labels, JSON I/O, alignment.

`%||%` <- function(a, b) if (is.null(a)) b else a

#' Period labels ("YYYY-MM") for a ts object
#'
#' Quarterly series get the first month of each quarter so every frequency
#' shares one label format.
#' @param x a ts object
#' @return character vector, one label per observation
#' @export
ts_dates <- function(x) {
  f <- stats::frequency(x)
  tt <- as.numeric(stats::time(x))
  yr <- floor(tt + 1e-8)
  cyc <- round((tt - yr) * f) + 1
  mon <- if (f == 12) cyc else if (f == 4) (cyc - 1) * 3 + 1 else cyc
  sprintf("%04d-%02d", as.integer(yr), as.integer(mon))
}

# Parse "YYYY-MM" labels back into a ts start c(year, cycle) for a frequency.
label_to_start <- function(label, freq) {
  yr <- as.integer(substr(label, 1, 4))
  mon <- as.integer(substr(label, 6, 7))
  cyc <- if (freq == 12) mon else if (freq == 4) (mon - 1) %/% 3 + 1 else mon
  c(yr, cyc)
}

# Numeric vector with non-finite values turned into NA (-> JSON null).
num <- function(x) {
  x <- suppressWarnings(as.numeric(x))   # udg strings like "-" become NA
  x[!is.finite(x)] <- NA_real_
  x
}

# Values of series `s` on the span of `x`, NA-padded (both ts). NULL -> all NA.
align_to <- function(s, x) {
  n <- length(x)
  if (is.null(s)) return(rep(NA_real_, n))
  if (is.matrix(s)) s <- s[, 1]
  s <- stats::ts(as.numeric(s), start = stats::start(s), frequency = stats::frequency(s))
  w <- stats::window(s, start = stats::start(x), end = stats::end(x), extend = TRUE)
  num(w)
}

# Keep a vector as a JSON array even when it has length one.
arr <- function(x) I(if (is.null(x)) character() else x)

write_json_file <- function(x, path) {
  dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  jsonlite::write_json(x, path, auto_unbox = TRUE, digits = I(8), na = "null",
                       null = "null", pretty = FALSE)
  invisible(path)
}

read_json_file <- function(path) {
  jsonlite::read_json(path, simplifyVector = TRUE)
}

write_text_utf8 <- function(lines, path) {
  dir.create(dirname(path), recursive = TRUE, showWarnings = FALSE)
  con <- file(path, open = "w", encoding = "UTF-8")
  on.exit(close(con))
  writeLines(enc2utf8(lines), con)
  invisible(path)
}

now_iso <- function() format(Sys.time(), "%Y-%m-%dT%H:%M:%S%z")

progress_line <- function(i, n, id, status) {
  cat(sprintf("[seasreview] %d/%d %s %s\n", i, n, id, status))
  flush(stdout())
}
