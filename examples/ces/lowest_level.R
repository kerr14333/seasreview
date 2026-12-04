# Lowest-level CES all-employees series that add up to total nonfarm, NSA and SA
# side by side, for testing seasonal adjustment methods.
#
# "Lowest level" means the cells BLS itself seasonally adjusts: the series in
# BLS's X-13 spec zip (https://www.bls.gov/web/empsit/cesseasadj.htm), less any
# series nested inside another one there (e.g. Motor vehicles and parts, which
# sits inside Transportation equipment). Composites whose components have no spec
# (Construction of buildings) are adjusted directly by BLS, so they count as cells.
# Summing the published SA of these cells gives the published SA total nonfarm
# (BLS adjusts total nonfarm indirectly); the NSA cells sum to the NSA total.
#
# Output (relative to examples/ces/):
#   lowest_level/long.csv    date, code, industry, nsa, sa (one row per series-month)
#   lowest_level/wide.csv    date, then <code>_nsa, <code>_sa pairs; only months
#                            where every cell has both
#   lowest_level/series.csv  code, ceu_id, ces_id, industry, first and last month
#   lowest_level/check.csv   cell sums against CEU0000000001 / CES0000000001
# Values are in thousands, as BLS publishes them.
#
# BLS blocks anonymous downloads: set BLS_CONTACT_EMAIL to your e-mail first.
# Shares raw/ with fetch_ces.R, so files it already downloaded are reused.
# Run from examples/ces/:  Rscript lowest_level.R

contact <- Sys.getenv("BLS_CONTACT_EMAIL")
ua <- sprintf("seasreview (%s)", contact)
fetch <- function(url, dest) {
  if (file.exists(dest) && file.size(dest) > 0) return(invisible(dest))
  if (!nzchar(contact)) stop("set BLS_CONTACT_EMAIL=<your e-mail>; BLS requires a contact address in the User-Agent")
  message("downloading ", url)
  utils::download.file(url, dest, headers = c(`User-Agent` = ua), mode = "wb", quiet = TRUE)
  invisible(dest)
}
dir.create("raw", showWarnings = FALSE)
dir.create("lowest_level", showWarnings = FALSE)

# ---- the cells BLS adjusts, from its spec files --------------------------------
fetch("https://www.bls.gov/web/empsit/ces.spec.ae.zip", "raw/ces.spec.ae.zip")
spc <- grep("\\.spc$", utils::unzip("raw/ces.spec.ae.zip", list = TRUE)$Name, value = TRUE, ignore.case = TRUE)
utils::unzip("raw/ces.spec.ae.zip", files = spc, exdir = "raw", overwrite = TRUE)
spc <- file.path("raw", spc)
ids <- sub("\\.spc$", "", basename(spc), ignore.case = TRUE)
is_comp <- vapply(spc, function(f) any(grepl("^\\s*COMPOSITE\\s*\\{", readLines(f, warn = FALSE), ignore.case = TRUE)), TRUE)
spec_title <- vapply(spc, function(f) {
  t <- grep("TITLE", readLines(f, warn = FALSE), value = TRUE, ignore.case = TRUE)[1]
  if (is.na(t)) "" else sub('.*TITLE\\s*=\\s*"([^"]*)".*', "\\1", t, ignore.case = TRUE)
}, "")
tab <- substr(ids, 3, 12)                      # 10-digit tabcode: supersector (2) + industry (8)
stem <- sub("0+$", "", tab)
basic <- tab[!is_comp]
# A composite with fewer than two component specs is adjusted directly: it is a cell.
direct <- vapply(which(is_comp), function(i) sum(startsWith(basic, stem[i]) & basic != tab[i]) < 2, TRUE)
cell <- !is_comp
cell[which(is_comp)[direct]] <- TRUE
# Drop cells nested inside another cell (only the parent enters the total).
nested <- vapply(seq_along(tab), function(i) {
  cell[i] && any(cell & nchar(stem) < nchar(stem[i]) & startsWith(tab[i], stem) & seq_along(tab) != i)
}, TRUE)
keep <- cell & !nested
cells <- data.frame(code = substr(tab[keep], 1, 8), spec = ids[keep], spec_title = spec_title[keep], stringsAsFactors = FALSE)
cells <- cells[!duplicated(cells$code), ]
cells <- cells[order(cells$code), ]
message(nrow(cells), " lowest-level cells (", sum(is_comp[keep]), " directly adjusted composites; ",
        sum(nested), " nested series left out: ", paste(substr(tab[nested], 1, 8), collapse = ", "), ")")

# ---- NSA and SA data from the BLS flat files ------------------------------------
part_of <- c("00" = "00a.TotalNonfarm", "10" = "10a.MiningAndLogging", "20" = "20a.Construction",
             "31" = "31a.ManufacturingDurableGoods", "32" = "32a.ManufacturingNondurableGoods",
             "41" = "41a.WholesaleTrade", "42" = "42a.RetailTrade",
             "43" = "43a.TransportationAndWarehousingAndUtilities", "44" = "43a.TransportationAndWarehousingAndUtilities",
             "50" = "50a.Information", "55" = "55a.FinancialActivities", "60" = "60a.ProfessionalBusinessServices",
             "65" = "65a.EducationAndHealthCare", "70" = "70a.LeisureAndHospitality", "80" = "80a.OtherServices",
             "90" = "90a.Government")
ss <- unique(c("00", substr(cells$code, 1, 2)))
if (length(setdiff(ss, names(part_of)))) stop("no flat file for supersector(s): ", paste(setdiff(ss, names(part_of)), collapse = ", "))
flat <- do.call(rbind, lapply(unique(part_of[ss]), function(p) {
  f <- sprintf("raw/ce.data.%s.Employment", p)
  fetch(sprintf("https://download.bls.gov/pub/time.series/ce/ce.data.%s.Employment", p), f)
  d <- utils::read.delim(f, colClasses = "character", strip.white = TRUE)
  d[d$period != "M13", c("series_id", "year", "period", "value")]
}))
flat$series_id <- trimws(flat$series_id)
flat$date <- sprintf("%s-%s", flat$year, substr(flat$period, 2, 3))
flat$value <- suppressWarnings(as.numeric(flat$value))
flat <- flat[!duplicated(flat[c("series_id", "date")]), ]

industry <- cells$spec_title
fetch("https://download.bls.gov/pub/time.series/ce/ce.industry", "raw/ce.industry")
ind <- tryCatch(utils::read.delim("raw/ce.industry", colClasses = "character", strip.white = TRUE), error = function(e) NULL)
if (!is.null(ind) && all(c("industry_code", "industry_name") %in% names(ind))) {
  nm <- ind$industry_name[match(cells$code, trimws(ind$industry_code))]
  industry[!is.na(nm)] <- nm[!is.na(nm)]
}
cells$industry <- industry
cells$ceu_id <- paste0("CEU", cells$code, "01")
cells$ces_id <- paste0("CES", cells$code, "01")

get <- function(sid) { d <- flat[flat$series_id == sid & !is.na(flat$value), ]; stats::setNames(d$value, d$date) }
nsa <- lapply(cells$ceu_id, get); sa <- lapply(cells$ces_id, get)
empty <- lengths(nsa) == 0 | lengths(sa) == 0
if (any(empty)) message("no published NSA or SA for: ", paste(cells$code[empty], collapse = ", "))
dates <- sort(unique(flat$date[flat$series_id %in% c(cells$ceu_id, cells$ces_id)]))

long <- do.call(rbind, lapply(seq_len(nrow(cells)), function(i) {
  d <- sort(union(names(nsa[[i]]), names(sa[[i]])))
  if (!length(d)) return(NULL)
  data.frame(date = d, code = cells$code[i], industry = cells$industry[i],
             nsa = unname(nsa[[i]][d]), sa = unname(sa[[i]][d]), stringsAsFactors = FALSE)
}))
utils::write.csv(long, "lowest_level/long.csv", row.names = FALSE)

nsa_m <- sapply(nsa, function(x) unname(x[dates])); sa_m <- sapply(sa, function(x) unname(x[dates]))
dim(nsa_m) <- dim(sa_m) <- c(length(dates), nrow(cells))
complete <- rowSums(is.na(nsa_m)) == 0 & rowSums(is.na(sa_m)) == 0
wide <- data.frame(date = dates)
for (i in seq_len(nrow(cells))) {
  wide[[paste0(cells$code[i], "_nsa")]] <- nsa_m[, i]
  wide[[paste0(cells$code[i], "_sa")]] <- sa_m[, i]
}
utils::write.csv(wide[complete, ], "lowest_level/wide.csv", row.names = FALSE)

span <- function(d) if (length(d)) range(d) else c(NA_character_, NA_character_)
cells$first <- vapply(seq_len(nrow(cells)), function(i) span(intersect(names(nsa[[i]]), names(sa[[i]])))[1], "")
cells$last <- vapply(seq_len(nrow(cells)), function(i) span(intersect(names(nsa[[i]]), names(sa[[i]])))[2], "")
utils::write.csv(cells[c("code", "ceu_id", "ces_id", "industry", "first", "last")], "lowest_level/series.csv", row.names = FALSE)

# ---- do the cells add up to total nonfarm? ---------------------------------------
tn <- get("CEU0000000001"); ts <- get("CES0000000001")
check <- data.frame(date = dates, complete = complete,
                    sum_nsa = rowSums(nsa_m), total_nsa = unname(tn[dates]),
                    sum_sa = rowSums(sa_m), total_sa = unname(ts[dates]))
check$diff_nsa <- round(check$sum_nsa - check$total_nsa, 1)
check$diff_sa <- round(check$sum_sa - check$total_sa, 1)
utils::write.csv(check, "lowest_level/check.csv", row.names = FALSE)

cc <- check[complete & !is.na(check$total_nsa) & !is.na(check$total_sa), ]
if (!nrow(cc)) stop("no month where every cell and the total are published")
message(sprintf("%d cells, complete %s .. %s (%d months)", nrow(cells), cc$date[1], cc$date[nrow(cc)], nrow(cc)))
message(sprintf("sum - total nonfarm, thousands: NSA max |diff| %.1f, SA max |diff| %.1f",
                max(abs(cc$diff_nsa)), max(abs(cc$diff_sa))))
off <- cc[abs(cc$diff_nsa) > 1 | abs(cc$diff_sa) > 1, ]
if (nrow(off)) message(nrow(off), " months differ by more than 1,000 (more than rounding): first ", off$date[1],
                       ", last ", off$date[nrow(off)], "; see lowest_level/check.csv")
message("wrote lowest_level/{long,wide,series,check}.csv")
