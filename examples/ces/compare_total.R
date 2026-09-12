# Compares the total_nonfarm aggregate of a vintage with BLS's published
# total nonfarm (CEU0000000001 NSA, CES0000000001 SA). The vintage inputs carry
# BLS's prior adjustments, so both the NSA sum and the indirect SA are put back
# on the published basis by subtracting the amounts in data/prior.csv.
#
# Three versions of the indirect total are compared:
#   components   the aggregate as the extension builds it: sum of the component SAs
#   raked        as BLS publishes it: residential and nonresidential specialty trade
#                (AE2023800100/200) are raked to the directly adjusted specialty-trade
#                total (CO2023800000), so the total carries the direct 3-digit SA
#   stitched     raked, with each year taken from the data span BLS last adjusted
#                it on (see span_vintages.R; needs .seasreview-span/)
# Run from examples/ces/:  Rscript compare_total.R [vintage]
suppressMessages(library(jsonlite))
`%||%` <- function(a, b) if (is.null(a)) b else a
vintage <- if (length(commandArgs(TRUE))) commandArgs(TRUE)[1] else "2026-08"
d <- read.delim("raw/ce.data.00a.TotalNonfarm.Employment", colClasses = "character", strip.white = TRUE)
d$series_id <- trimws(d$series_id); d$value <- as.numeric(d$value); d <- d[d$period != "M13", ]
lab <- function(x) sprintf("%s-%02d", x$year, as.integer(substr(x$period, 2, 3)))
nsa <- d[d$series_id == "CEU0000000001", ]; sa <- d[d$series_id == "CES0000000001", ]
nsa <- setNames(nsa$value, lab(nsa)); sa <- setNames(sa$value, lab(sa))

prior <- if (file.exists("data/prior.csv")) read.csv("data/prior.csv", check.names = FALSE, colClasses = c(date = "character")) else NULL
prior_sum <- function(dates, ids) {
  if (is.null(prior)) return(rep(0, length(dates)))
  cols <- intersect(ids, names(prior))
  out <- if (length(cols)) rowSums(prior[match(dates, prior$date), cols, drop = FALSE]) else rep(0, length(dates))
  out[is.na(out)] <- 0
  out
}
st_total <- "CO2023800000"; st_parts <- c("AE2023800100", "AE2023800200")

# Indirect total of one vintage, on the published basis, with and without the
# specialty-trade raking. Returns NULL when the vintage has no aggregate.
read_total <- function(out_dir, v, fill_from = NULL) {
  f <- file.path(out_dir, "vintages", v, "aggregates", "total_nonfarm.json")
  if (!file.exists(f)) return(NULL)
  a <- fromJSON(f)
  if (!identical(a$status, "ok")) return(NULL)
  pt <- prior_sum(a$dates, a$components)
  direct <- if (length(a$direct$sa) == length(a$dates)) a$direct$sa - pt else NA_real_
  out <- data.frame(date = a$dates, nsa = a$nsa_sum - pt, components = a$indirect$sa - pt, direct = direct, raked = NA_real_)
  # A component that failed in this vintage (short spans make some of BLS's
  # regressor sets singular) is filled from `fill_from` (the main vintage) so
  # the total still covers every series; the direct run is then not comparable.
  for (id in a$missing_components) {
    if (is.null(fill_from)) break
    b <- fromJSON(file.path(".seasreview", "vintages", fill_from, paste0(id, ".json")))
    if (!identical(b$status, "ok")) next
    i <- match(a$dates, b$dates); ok <- !is.na(i)
    p_id <- prior_sum(a$dates, id)
    out$nsa[ok] <- out$nsa[ok] + b$series$orig[i[ok]] - p_id[ok]
    out$components[ok] <- out$components[ok] + b$series$sa[i[ok]] - p_id[ok]
    out$direct <- NA_real_
  }
  fs <- file.path(out_dir, "vintages", v, "aggregates", paste0(st_total, ".json"))
  if (file.exists(fs) && all(st_parts %in% a$components)) {
    s <- fromJSON(fs)
    if (identical(s$status, "ok") && !is.null(s$direct$sa)) {
      i <- match(s$dates, a$dates)
      parts <- rowSums(sapply(st_parts, function(id) a$component_sa[[id]]))[i]
      out$raked[i] <- out$components[i] - parts + s$direct$sa
    }
  }
  out
}

cur <- read_total(".seasreview", vintage)
if (is.null(cur)) stop("no total_nonfarm aggregate for vintage ", vintage, " in .seasreview/")
dates <- cur$date
yr <- as.integer(substr(vintage, 1, 4)); mo <- as.integer(substr(vintage, 6, 7))

# Stitched: the span BLS last adjusted each month on. Year Y < current: data
# through January Y+5 (capped at January of the current year); current year:
# month t with data through t+2 (capped at the vintage).
span_for <- function(d) {
  y <- as.integer(substr(d, 1, 4)); m <- as.integer(substr(d, 6, 7))
  if (y < yr) sprintf("%d-01", min(y + 5, yr)) else sprintf("%d-%02d", yr, min(m + 2, mo))
}
spans <- vapply(dates, span_for, "")
span_dir <- ".seasreview-span"
stitched <- rep(NA_real_, length(dates)); stitched_from <- rep(NA_character_, length(dates))
have_span <- dir.exists(span_dir)
if (have_span) {
  cache <- list()
  for (i in seq_along(dates)) {
    v <- paste0("span-", spans[i])
    if (is.null(cache[[v]])) cache[[v]] <- read_total(span_dir, v, fill_from = vintage) %||% NA
    t <- cache[[v]]
    if (is.data.frame(t)) {
      j <- match(dates[i], t$date)
      if (!is.na(j)) { stitched[i] <- if (is.na(t$raked[j])) t$components[j] else t$raked[j]; stitched_from[i] <- spans[i] }
    }
  }
}
cmp <- data.frame(date = dates, nsa_pub = nsa[dates], nsa_ours = cur$nsa, sa_pub = sa[dates],
                  components = cur$components, raked = cur$raked, stitched = stitched, direct = cur$direct)
cat("vintage", vintage, "| months", nrow(cmp), "| spans on disk:", if (have_span) length(unique(na.omit(stitched_from))) else 0, "of", length(unique(spans)), "\n")
cat("NSA coverage (published basis): max |gap| =", round(max(abs(cmp$nsa_ours - cmp$nsa_pub), na.rm = TRUE), 2), "\n\n")

recent <- cmp$date >= "2023-01"
stat <- function(x) c(mean = mean(x, na.rm = TRUE), mean_abs = mean(abs(x), na.rm = TRUE), max_abs = max(abs(x), na.rm = TRUE))
rows <- c("components", "raked", "stitched", "direct")
tab <- do.call(rbind, lapply(rows, function(r) {
  gap <- cmp[[r]] - cmp$sa_pub
  mom_gap <- c(NA, diff(cmp[[r]])) - c(NA, diff(cmp$sa_pub))
  if (all(is.na(gap))) return(NULL)
  data.frame(series = r, n = sum(!is.na(gap)),
             level_all = stat(gap)["mean_abs"], level_2023 = stat(gap[recent])["mean_abs"], level_2023_max = stat(gap[recent])["max_abs"],
             mom_2023 = stat(mom_gap[recent])["mean_abs"], mom_2023_max = stat(mom_gap[recent])["max_abs"], row.names = NULL)
}))
cat("Gap to published CES0000000001 (thousands): mean |gap| all months, mean/max |gap| 2023 onward, MoM change mean/max |gap| 2023 onward\n")
print(tab, row.names = FALSE, digits = 3)
cat("published MoM change, 2023 onward: mean|.|", round(mean(abs(diff(cmp$sa_pub[recent])), na.rm = TRUE), 1), "\n")

best <- if (!all(is.na(cmp$stitched))) "stitched" else if (!all(is.na(cmp$raked))) "raked" else "components"
gap <- cmp[[best]] - cmp$sa_pub
cat("\nmean |gap| by year,", best, ":\n")
print(round(tapply(abs(gap), substr(cmp$date, 1, 4), mean, na.rm = TRUE), 1))
strike <- cmp$date %in% c("2023-10", "2023-11", "2024-10", "2024-11")
cat("strike months (2023-10/11, 2024-10/11) level gap,", best, ": ", paste(round(gap[strike], 1), collapse = ", "), "\n\n")
show <- cmp[, c("date", "sa_pub", "components", "raked", "stitched", "direct")]
show[-1] <- lapply(show[-1], round, 1)
print(tail(show, 12), row.names = FALSE)
