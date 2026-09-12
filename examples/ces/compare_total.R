# Compares the total_nonfarm aggregate of a vintage with BLS's published
# total nonfarm (CEU0000000001 NSA, CES0000000001 SA). The vintage inputs carry
# BLS's prior adjustments, so both the NSA sum and the indirect SA are put back
# on the published basis by subtracting the amounts in data/prior.csv.
# Run from examples/ces/:  Rscript compare_total.R [vintage]
suppressMessages(library(jsonlite))
vintage <- if (length(commandArgs(TRUE))) commandArgs(TRUE)[1] else "2026-08"
d <- read.delim("raw/ce.data.00a.TotalNonfarm.Employment", colClasses = "character", strip.white = TRUE)
d$series_id <- trimws(d$series_id); d$value <- as.numeric(d$value); d <- d[d$period != "M13", ]
lab <- function(x) sprintf("%s-%02d", x$year, as.integer(substr(x$period, 2, 3)))
nsa <- d[d$series_id == "CEU0000000001", ]; sa <- d[d$series_id == "CES0000000001", ]
nsa <- setNames(nsa$value, lab(nsa)); sa <- setNames(sa$value, lab(sa))

a <- fromJSON(sprintf(".seasreview/vintages/%s/aggregates/total_nonfarm.json", vintage))
stopifnot(a$status == "ok")
dates <- a$dates
prior_total <- rep(0, length(dates))
if (file.exists("data/prior.csv")) {
  pr <- read.csv("data/prior.csv", check.names = FALSE)
  cols <- intersect(a$components, names(pr))
  if (length(cols)) prior_total <- rowSums(pr[match(dates, pr$date), cols, drop = FALSE])
  prior_total[is.na(prior_total)] <- 0
}
cmp <- data.frame(date = dates, nsa_pub = nsa[dates], nsa_ours = a$nsa_sum - prior_total,
                  sa_pub = sa[dates], sa_ind = a$indirect$sa - prior_total, sa_dir = a$direct$sa - prior_total)
cmp$nsa_gap <- cmp$nsa_ours - cmp$nsa_pub
cmp$ind_gap <- cmp$sa_ind - cmp$sa_pub
cmp$dir_gap <- cmp$sa_dir - cmp$sa_pub
cmp$mom_pub <- c(NA, diff(cmp$sa_pub)); cmp$mom_ind <- c(NA, diff(cmp$sa_ind)); cmp$mom_gap <- cmp$mom_ind - cmp$mom_pub
cat("vintage", vintage, "| components", length(a$components), "| prior months in total:", sum(prior_total != 0), "\n")
cat("NSA coverage (published basis): max |gap| =", round(max(abs(cmp$nsa_gap), na.rm = TRUE), 2), "\n\n")
print(tail(cmp[, c("date", "sa_pub", "sa_ind", "ind_gap", "sa_dir", "dir_gap", "mom_pub", "mom_ind", "mom_gap")], 15), row.names = FALSE, digits = 6)
s <- function(x) sprintf("mean %.1f, mean|.| %.1f, max|.| %.1f", mean(x, na.rm = TRUE), mean(abs(x), na.rm = TRUE), max(abs(x), na.rm = TRUE))
recent <- cmp$date >= "2023-01"
cat("\nindirect SA level gap, all months:  ", s(cmp$ind_gap), "\n")
cat("indirect SA level gap, 2023 onward: ", s(cmp$ind_gap[recent]), "\n")
cat("direct SA level gap, 2023 onward:   ", s(cmp$dir_gap[recent]), "\n")
cat("MoM change gap (indirect), 2023 on: ", s(cmp$mom_gap[recent]), "\n")
cat("published MoM change, 2023 onward: mean|.|", round(mean(abs(cmp$mom_pub[recent]), na.rm = TRUE), 1), "\n")
strike <- cmp$date %in% c("2023-10", "2023-11", "2024-10", "2024-11")
cat("strike months (2023-10/11, 2024-10/11) level gap: ", paste(round(cmp$ind_gap[strike], 1), collapse = ", "), "\n")
