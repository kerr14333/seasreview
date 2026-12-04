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
#   lowest_level/long.csv    date, code, industry, nsa, sa, prior, nsa_adj
#                            (one row per series-month)
#   lowest_level/wide.csv    date, then <code>_nsa, <code>_sa pairs (and <code>_prior
#                            for cells with prior adjustments); only months where
#                            every cell has both
#   lowest_level/series.csv  code, ceu_id, ces_id, industry, the spec's transform,
#                            months with a prior adjustment, first and last month
#   lowest_level/check.csv   cell sums against CEU0000000001 / CES0000000001
#   lowest_level/x13_prior/  the prior adjustments as X-13 transform files (see below)
# Values are in thousands, as BLS publishes them. nsa and sa are the published
# series; prior is what BLS adds to nsa before X-13 (strikers +, 2020 census hires -)
# and takes out of the adjusted series afterwards; nsa_adj = nsa + prior is the
# series BLS actually adjusts. To mimic BLS with any method:
#   sa_mine = adjust(nsa_adj) - prior
# Needs the readxl package for BLS's prior adjustment file.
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
# TRANSFORM{ FUNCTION = ... }: decides which X-13 recipe reproduces BLS's prior adjustment
spec_function <- vapply(spc, function(f) {
  m <- regmatches(readLines(f, warn = FALSE), regexpr("FUNCTION\\s*=\\s*[A-Za-z]+", readLines(f, warn = FALSE), ignore.case = TRUE))
  if (length(m)) tolower(sub(".*=\\s*", "", m[1])) else "none"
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
cells <- data.frame(code = substr(tab[keep], 1, 8), spec = ids[keep], spec_title = spec_title[keep],
                    tab = tab[keep], transform = spec_function[keep], stringsAsFactors = FALSE)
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

# ---- BLS prior adjustments (strikes, 2020 census hires) ----------------------------
# prior_adjustment_file.xlsx in ces.spec.other.zip: 14-digit key = 10-digit tabcode +
# data type ("0013" = all employees), then year and 12 monthly amounts in persons.
# BLS adds the amount to the NSA series before X-13 (strikers put back, temporary
# census workers taken out) and subtracts it from the adjusted series afterwards,
# so the published SA still shows the strike. prior[date, cell] is in thousands.
prior <- matrix(0, length(dates), nrow(cells), dimnames = list(dates, cells$code))
fetch("https://www.bls.gov/web/empsit/ces.spec.other.zip", "raw/ces.spec.other.zip")
pf <- grep("prior_adjustment.*\\.xlsx$", utils::unzip("raw/ces.spec.other.zip", list = TRUE)$Name, value = TRUE, ignore.case = TRUE)
if (!length(pf)) stop("no prior_adjustment_file.xlsx in raw/ces.spec.other.zip")
if (!requireNamespace("readxl", quietly = TRUE)) stop("the readxl package is needed for BLS's prior adjustment file: install.packages(\"readxl\")")
utils::unzip("raw/ces.spec.other.zip", files = pf[1], exdir = "raw/other", junkpaths = TRUE, overwrite = TRUE)
pa <- as.data.frame(readxl::read_excel(file.path("raw/other", basename(pf[1])), sheet = 1, col_types = "text"))
key <- trimws(pa[[1]]); yr <- suppressWarnings(as.integer(pa[[2]]))
rows <- which(substr(key, 11, 14) == "0013" & !is.na(yr))
own <- paste(substr(key[rows], 1, 10), yr[rows])
cstem <- sub("0+$", "", cells$tab)
rolled <- unmatched <- character(0)
for (r in rows) {
  t10 <- substr(key[r], 1, 10)
  i <- match(t10, cells$tab)
  if (is.na(i)) {
    # An amount on a series nested inside a cell (e.g. Motor vehicles and parts)
    # goes to that cell, unless the cell has its own amounts for the year.
    enc <- which(startsWith(t10, cstem) & nchar(cstem) < nchar(sub("0+$", "", t10)))
    if (!length(enc)) { unmatched <- c(unmatched, t10); next }
    i <- enc[which.max(nchar(cstem[enc]))]
    if (paste(cells$tab[i], yr[r]) %in% own) next
    rolled <- c(rolled, sprintf("%s -> %s (%d)", t10, cells$code[i], yr[r]))
  }
  for (m in 1:12) {
    v <- suppressWarnings(as.numeric(pa[r, 2 + m])); d <- sprintf("%04d-%02d", yr[r], m)
    if (!is.na(v) && v != 0 && d %in% dates) prior[d, i] <- prior[d, i] + v / 1000
  }
}
with_prior <- colSums(prior != 0) > 0
message("prior adjustments: ", sum(prior != 0), " series-months across ", sum(with_prior), " cells",
        if (length(rolled)) paste0("; rolled up from nested series: ", paste(unique(rolled), collapse = ", ")) else "")
if (length(unmatched)) message("prior adjustments on series that are not cells or inside one, left out: ",
                               paste(unique(unmatched), collapse = ", "))

long <- do.call(rbind, lapply(seq_len(nrow(cells)), function(i) {
  d <- sort(union(names(nsa[[i]]), names(sa[[i]])))
  if (!length(d)) return(NULL)
  p <- unname(prior[d, i])
  data.frame(date = d, code = cells$code[i], industry = cells$industry[i],
             nsa = unname(nsa[[i]][d]), sa = unname(sa[[i]][d]),
             prior = p, nsa_adj = round(unname(nsa[[i]][d]) + p, 3), stringsAsFactors = FALSE)
}))
utils::write.csv(long, "lowest_level/long.csv", row.names = FALSE)

nsa_m <- sapply(nsa, function(x) unname(x[dates])); sa_m <- sapply(sa, function(x) unname(x[dates]))
dim(nsa_m) <- dim(sa_m) <- c(length(dates), nrow(cells))
complete <- rowSums(is.na(nsa_m)) == 0 & rowSums(is.na(sa_m)) == 0
wide <- data.frame(date = dates)
for (i in seq_len(nrow(cells))) {
  wide[[paste0(cells$code[i], "_nsa")]] <- nsa_m[, i]
  wide[[paste0(cells$code[i], "_sa")]] <- sa_m[, i]
  if (with_prior[i]) wide[[paste0(cells$code[i], "_prior")]] <- unname(prior[, i])
}
utils::write.csv(wide[complete, ], "lowest_level/wide.csv", row.names = FALSE)

# ---- the prior adjustments as X-13 transform files ------------------------------
# datevalue format (year month value), over the months the cell has NSA data.
#   <code>.diff.dat   minus the amount. Additive specs (FUNCTION = NONE): on the
#                     published NSA,
#                       TRANSFORM{ FUNCTION = NONE FILE = "<code>.diff.dat"
#                                  FORMAT = "datevalue" MODE = DIFF TYPE = TEMPORARY }
#                     reproduces BLS exactly: X-13 subtracts the (negative) amounts
#                     before adjusting and puts them back in D11.
#   <code>.ratio.dat  NSA / (NSA + amount). Log specs (MODE = DIFF does not work with
#                     a log transform): on the published NSA,
#                       TRANSFORM{ FUNCTION = LOG FILE = "<code>.ratio.dat"
#                                  FORMAT = "datevalue" MODE = RATIO TYPE = TEMPORARY }
#                     adjusts NSA + amount as BLS does, with the same seasonal factors
#                     S, but puts the amount back multiplicatively: D11 = NSA / S
#                     instead of BLS's (NSA + amount) / S - amount. They differ by
#                     amount * (1 - 1/S), only in months with a prior adjustment.
#                     For BLS's figures exactly, use TYPE = PERMANENT and subtract the
#                     amount (long.csv `prior`) from D11 yourself.
unlink("lowest_level/x13_prior", recursive = TRUE)
if (any(with_prior)) dir.create("lowest_level/x13_prior")
for (i in which(with_prior)) {
  d <- dates[!is.na(nsa_m[, i])]
  ym <- sprintf("%s %d", substr(d, 1, 4), as.integer(substr(d, 6, 7)))
  p <- prior[d, i]; y <- nsa_m[match(d, dates), i]
  writeLines(sprintf("%s %.3f", ym, -p), sprintf("lowest_level/x13_prior/%s.diff.dat", cells$code[i]))
  writeLines(sprintf("%s %.10f", ym, y / (y + p)), sprintf("lowest_level/x13_prior/%s.ratio.dat", cells$code[i]))
}

span <- function(d) if (length(d)) range(d) else c(NA_character_, NA_character_)
cells$first <- vapply(seq_len(nrow(cells)), function(i) span(intersect(names(nsa[[i]]), names(sa[[i]])))[1], "")
cells$last <- vapply(seq_len(nrow(cells)), function(i) span(intersect(names(nsa[[i]]), names(sa[[i]])))[2], "")
cells$prior_months <- colSums(prior != 0)
utils::write.csv(cells[c("code", "ceu_id", "ces_id", "industry", "transform", "prior_months", "first", "last")],
                 "lowest_level/series.csv", row.names = FALSE)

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
