# Builds the CES (Current Employment Statistics) example project from BLS's
# public seasonal-adjustment inputs (https://www.bls.gov/web/empsit/cesseasadj.htm):
#   - ces.spec.ae.zip     first-preliminary X-13 spec files, all employees
#   - ces.spec.other.zip  user-defined regressors ("dummy" files)
#   - ce.data.*.Employment flat files for the not-seasonally-adjusted series
#
# Output (relative to examples/ces/):
#   specs/<id>.spc, specs/<id>.dat, specs/FDUM*.dat   sanitised specs + data X-13 can read
#   specs_direct/<id>.spc                              BLS composite models, for the direct runs
#   data/<vintage>.csv                                 wide NSA data, one file per vintage
#   meta.R                                             composites (aggregates) and groups
#
# BLS blocks anonymous downloads: set BLS_CONTACT_EMAIL to your e-mail first.
# Run from examples/ces/:  Rscript fetch_ces.R [n_vintages]

`%||%` <- function(a, b) if (is.null(a)) b else a
n_vintages <- if (length(commandArgs(TRUE))) as.integer(commandArgs(TRUE)[1]) else 3L
contact <- Sys.getenv("BLS_CONTACT_EMAIL")
if (!nzchar(contact)) stop("set BLS_CONTACT_EMAIL=<your e-mail>; BLS requires a contact address in the User-Agent")
ua <- sprintf("seasreview (%s)", contact)

fetch <- function(url, dest) {
  if (file.exists(dest) && file.size(dest) > 0) return(invisible(dest))
  message("downloading ", url)
  utils::download.file(url, dest, headers = c(`User-Agent` = ua), mode = "wb", quiet = TRUE)
  invisible(dest)
}

dir.create("raw", showWarnings = FALSE)
dir.create("specs", showWarnings = FALSE)
dir.create("data", showWarnings = FALSE)
fetch("https://www.bls.gov/web/empsit/ces.spec.ae.zip", "raw/ces.spec.ae.zip")
fetch("https://www.bls.gov/web/empsit/ces.spec.other.zip", "raw/ces.spec.other.zip")
utils::unzip("raw/ces.spec.ae.zip", exdir = "raw", overwrite = TRUE)
utils::unzip("raw/ces.spec.other.zip", exdir = "raw/other", overwrite = TRUE)

# ---- parse the spec files -----------------------------------------------------
spc_files <- list.files("raw/ces.spec.ae", pattern = "\\.spc$", full.names = TRUE)
info <- lapply(spc_files, function(f) {
  txt <- readLines(f, warn = FALSE)
  id <- sub("\\.spc$", "", basename(f))
  list(
    id = id, file = f, text = txt,
    composite = any(grepl("^\\s*COMPOSITE\\s*\\{", txt, ignore.case = TRUE)),
    tabcode = substr(id, 3, 12),
    title = sub('.*TITLE\\s*=\\s*"([^"]*)".*', "\\1", grep("TITLE", txt, value = TRUE)[1]),
    start = { s <- grep("^\\s*START\\s*=\\s*20", txt, value = TRUE); if (length(s)) as.numeric(sub(".*=\\s*", "", s[1])) else NA },
    comptype = any(grepl("COMPTYPE", txt, ignore.case = TRUE))
  )
})
names(info) <- vapply(info, `[[`, "", "id")
runnable <- Filter(function(i) !i$composite, info)
composites <- Filter(function(i) i$composite, info)
message(length(runnable), " runnable series, ", length(composites), " composites")

# Composites whose components are not in the zip (construction of buildings,
# 2361/2362) are run directly instead: their COMPOSITE{} block becomes a
# SERIES{} block fed with the published NSA series, and the rest of the spec
# (transform, ARIMA, outliers, X-11 options) is kept.
# Components carry the composite's tabcode stem under either prefix
# (CO1021200000 = CO102121.., CO2023800000 = AE2023800100 + AE2023800200).
component_ids <- function(c, pool) {
  stem <- sub("0+$", "", c$tabcode)
  tabs <- vapply(pool, `[[`, "", "tabcode")
  names(pool)[startsWith(tabs, stem) & tabs != c$tabcode]
}
has_components <- function(c) length(component_ids(c, runnable)) >= 2
direct_composites <- Filter(function(c) !has_components(c), composites)
for (c in direct_composites) {
  txt <- c$text
  open <- grep("^\\s*COMPOSITE\\s*\\{", txt, ignore.case = TRUE)
  close <- open + which(grepl("\\}", txt[open:length(txt)]))[1] - 1
  series_block <- c("SERIES{", sprintf('TITLE = "%s"', c$title), "START = 2016.01", "PERIOD = 12",
                    sprintf("FILE = 'c:\\%s.dat'", c$id), "}")
  txt <- c(txt[seq_len(open - 1)], series_block, txt[(close + 1):length(txt)])
  c$text <- txt; c$composite <- FALSE; c$start <- 2016.01; c$direct_composite <- TRUE
  runnable[[c$id]] <- c
  message("running composite ", c$id, " (", c$title, ") directly: no component specs published")
}
composites <- Filter(function(c) has_components(c), composites)

# CES series id: CEU + first 8 digits of the tabcode + data type 01 (all employees, thousands)
series_id <- function(tabcode) paste0("CEU", substr(tabcode, 1, 8), "01")

# ---- NSA data from the BLS flat files -----------------------------------------
supersector_file <- c(
  "10" = "10a.MiningAndLogging", "20" = "20a.Construction", "31" = "31a.ManufacturingDurableGoods",
  "32" = "32a.ManufacturingNondurableGoods", "41" = "41a.WholesaleTrade", "42" = "42a.RetailTrade",
  "43" = "43a.TransportationAndWarehousingAndUtilities", "44" = "43a.TransportationAndWarehousingAndUtilities",
  "00" = "00a.TotalNonfarm", "05" = "05a.TotalPrivate", "30" = "30a.Manufacturing",
  "40" = "40a.TradeTransportationAndUtilities", "50" = "50a.Information",
  "55" = "55a.FinancialActivities", "60" = "60a.ProfessionalBusinessServices",
  "65" = "65a.EducationAndHealthCare", "70" = "70a.LeisureAndHospitality", "80" = "80a.OtherServices",
  "90" = "90a.Government"
)
needed <- unique(substr(vapply(runnable, `[[`, "", "tabcode"), 1, 2))
missing_ss <- setdiff(needed, names(supersector_file))
if (length(missing_ss)) stop("no flat file mapping for supersector(s): ", paste(missing_ss, collapse = ", "))
flat <- do.call(rbind, lapply(unique(supersector_file[needed]), function(part) {
  f <- sprintf("raw/ce.data.%s.Employment", part)
  fetch(sprintf("https://download.bls.gov/pub/time.series/ce/ce.data.%s.Employment", part), f)
  d <- utils::read.delim(f, colClasses = "character", strip.white = TRUE)
  d[d$period != "M13", c("series_id", "year", "period", "value")]
}))
flat$series_id <- trimws(flat$series_id)
flat$value <- as.numeric(flat$value)

get_ts <- function(sid, start_year) {
  d <- flat[flat$series_id == sid, ]
  if (!nrow(d)) return(NULL)
  d <- d[order(as.integer(d$year), d$period), ]
  d <- d[as.integer(d$year) >= start_year, ]
  stats::ts(d$value, start = c(as.integer(d$year[1]), as.integer(substr(d$period[1], 2, 3))), frequency = 12)
}

series <- list()
for (i in runnable) {
  sid <- series_id(i$tabcode)
  start_year <- if (is.na(i$start)) 2016 else floor(i$start)
  x <- get_ts(sid, start_year)
  if (is.null(x)) { message("no data for ", i$id, " (", sid, ")"); next }
  series[[i$id]] <- x
}
message(length(series), " series with data; span ", paste(range(unlist(lapply(series, function(s) tail(seasreview::ts_dates(s), 1)))), collapse = " .. "))

# ---- BLS manually selected outliers (outliers.xlsx) -----------------------------
# The published specs already carry every outlier chosen up to the last annual
# processing run; outliers.xlsx lists the ones analysts added since then, one row
# per reference month ("May 2026" | "AE (43-481000)" or "No outliers selected").
# "AE" = all employees, "43-481000" = supersector 43 + industry 481000 = tabcode
# 4348100000. No type is given; CES uses point outliers (AO) for these.
manual_outliers <- list()
outl_xlsx <- "raw/other/outliers.xlsx"
if (file.exists(outl_xlsx) && requireNamespace("readxl", quietly = TRUE)) {
  ox <- as.data.frame(readxl::read_excel(outl_xlsx, sheet = 1, col_types = "text"))
  for (r in seq_len(nrow(ox))) {
    when <- trimws(ox[r, 1]); what <- trimws(ox[r, 2])
    if (is.na(when) || is.na(what) || !grepl("^[A-Za-z]+ [0-9]{4}$", when)) next
    mon <- match(tolower(sub(" .*", "", when)), tolower(month.name))
    yr <- as.integer(sub(".* ", "", when))
    if (is.na(mon)) next
    for (hit in regmatches(what, gregexpr("AE \\(([0-9]{2})-([0-9]{6})\\)", what))[[1]]) {
      tab <- paste0(gsub("[^0-9]", "", hit), "00")            # 10-digit tabcode
      id <- names(series)[vapply(names(series), function(x) substr(x, 3, 12), "") == tab]
      if (!length(id)) { message("manual outlier ", hit, " ", when, ": no runnable series"); next }
      manual_outliers[[id]] <- c(manual_outliers[[id]], sprintf("AO%d.%02d", yr, mon))
    }
  }
  message("manual outliers from outliers.xlsx: ",
          if (length(manual_outliers)) paste(names(manual_outliers), sapply(manual_outliers, paste, collapse = " "), collapse = "; ") else "none")
}
# Add outliers to REGRESSION{ VARIABLES = ( ... ) } unless the spec already has them.
add_outliers <- function(txt, outl) {
  have <- unlist(regmatches(txt, gregexpr("\\b(AO|LS|TC)[0-9]{4}\\.[0-9]{2}\\b", txt)))
  outl <- setdiff(outl, have)
  if (!length(outl)) return(txt)
  v <- grep("^\\s*VARIABLES\\s*=\\s*\\(", txt, ignore.case = TRUE)
  if (length(v)) {
    txt[v] <- sub("\\(", paste0("(", paste(outl, collapse = " "), " "), txt[v])
  } else {
    r <- grep("^\\s*REGRESSION\\s*\\{", txt, ignore.case = TRUE)
    if (!length(r)) stop("no REGRESSION block to add outliers to")
    txt <- append(txt, sprintf("VARIABLES = (%s)", paste(outl, collapse = " ")), after = r)
  }
  txt
}

# ---- sanitised spec files + data files X-13 can read ---------------------------
dummy_files <- list.files("raw/other", pattern = "\\.dat$", full.names = TRUE)
invisible(file.copy(dummy_files, "specs", overwrite = TRUE))
for (i in runnable) {
  if (is.null(series[[i$id]])) next
  txt <- i$text
  if (!is.null(manual_outliers[[i$id]])) txt <- add_outliers(txt, manual_outliers[[i$id]])
  txt <- gsub("FILE\\s*=\\s*'c:\\\\([^']+)'", "FILE = '\\1'", txt, ignore.case = TRUE)
  txt <- txt[!grepl("^\\s*(PRINT|SAVELOG)\\s*=", txt, ignore.case = TRUE)]
  txt <- txt[!grepl("^\\s*COMP(TYPE|WT)\\s*=", txt, ignore.case = TRUE)]   # composite bookkeeping, not adjustment
  # PRINT = BRIEF lives on the same line as other args in some files
  txt <- gsub("\\s*PRINT\\s*=\\s*\\(?BRIEF\\)?", "", txt, ignore.case = TRUE)
  writeLines(txt, file.path("specs", paste0(i$id, ".spc")))
  writeLines(sprintf("%.1f", as.numeric(series[[i$id]])), file.path("specs", paste0(i$id, ".dat")))
}
# X-13 dummy file names are referenced in mixed case; make both spellings exist on case-sensitive systems
for (f in dummy_files) for (alt in c(toupper(basename(f)), tolower(basename(f)))) invisible(file.copy(f, file.path("specs", alt), overwrite = TRUE))

# ---- BLS prior adjustments (strikes +, census hires -) ----------------------------------
# prior_adjustment_file.xlsx: 14-digit key = 10-digit tabcode + data type ("0013" = all
# employees), one row per year, amounts in persons. BLS adds them to the NSA input
# before X-13 (strikers put back, temporary census workers taken out) and subtracts
# them from the adjusted series afterwards. Here the vintage CSVs carry the adjusted
# input and data/prior.csv (thousands, dense) records the amounts.
len_all <- max(lengths(series))
first_all <- min(unlist(lapply(series, function(s) seasreview::ts_dates(s)[1])))
dates_all <- format(seq(as.Date(paste0(first_all, "-01")), by = "month", length.out = len_all), "%Y-%m")
prior <- matrix(0, nrow = length(dates_all), ncol = length(series), dimnames = list(dates_all, names(series)))
prior_xlsx <- "raw/other/prior_adjustment_file.xlsx"
if (file.exists(prior_xlsx) && requireNamespace("readxl", quietly = TRUE)) {
  pa <- as.data.frame(readxl::read_excel(prior_xlsx, sheet = 1, col_types = "text"))
  key <- trimws(pa[[1]]); yr <- suppressWarnings(as.integer(pa[[2]]))
  ae <- substr(key, 11, 14) == "0013"
  tab10 <- substr(key, 1, 10)
  id_by_tab <- stats::setNames(names(series), vapply(names(series), function(id) substr(id, 3, 12), ""))
  n_cells <- 0L
  for (r in which(ae & tab10 %in% names(id_by_tab) & !is.na(yr))) {
    id <- id_by_tab[[tab10[r]]]
    for (m in 1:12) {
      v <- suppressWarnings(as.numeric(pa[r, 2 + m]))
      d <- sprintf("%04d-%02d", yr[r], m)
      if (!is.na(v) && v != 0 && d %in% dates_all) { prior[d, id] <- prior[d, id] + v / 1000; n_cells <- n_cells + 1L }
    }
  }
  used <- colnames(prior)[colSums(prior != 0) > 0]
  utils::write.csv(data.frame(date = dates_all, prior[, used, drop = FALSE], check.names = FALSE), "data/prior.csv", row.names = FALSE)
  message("prior adjustments: ", n_cells, " series-months across ", length(used), " series -> data/prior.csv; applied to the vintage inputs")
} else {
  message("prior adjustments skipped (need raw/other/prior_adjustment_file.xlsx and the readxl package)")
}
adjusted <- lapply(names(series), function(id) {
  s <- series[[id]]; d <- seasreview::ts_dates(s)
  s + prior[d, id]
})
names(adjusted) <- names(series)

# ---- BLS composite specs, for the direct adjustment of each composite -------------
# A COMPOSITE{} spec carries its own model (BLS adjusts the 3-digit total directly
# as well as summing the components). Written as SERIES{} specs under specs_direct/
# so seasreview.R can hand them to the aggregates' direct runs; the .dat beside each
# is the prior-adjusted sum of the components, which is what the direct run sees.
dir.create("specs_direct", showWarnings = FALSE)
composite_spec_file <- list()
for (c in composites) {
  comps <- intersect(component_ids(c, runnable), names(series))
  if (length(comps) < 2) next
  dates <- Reduce(intersect, lapply(adjusted[comps], seasreview::ts_dates))
  total <- Reduce(`+`, lapply(adjusted[comps], function(s) as.numeric(s)[match(dates, seasreview::ts_dates(s))]))
  txt <- c$text
  open <- grep("^\\s*COMPOSITE\\s*\\{", txt, ignore.case = TRUE)
  close <- open + which(grepl("\\}", txt[open:length(txt)]))[1] - 1
  series_block <- c("SERIES{", sprintf('TITLE = "%s"', c$title), sprintf("START = %s", sub("-", ".", dates[1])),
                    "PERIOD = 12", sprintf("FILE = '%s.dat'", c$id), "}")
  txt <- c(txt[seq_len(open - 1)], series_block, txt[(close + 1):length(txt)])
  txt <- txt[!grepl("^\\s*(PRINT|SAVELOG)\\s*=", txt, ignore.case = TRUE)]
  txt <- gsub("\\s*PRINT\\s*=\\s*\\(?BRIEF\\)?", "", txt, ignore.case = TRUE)
  writeLines(txt, file.path("specs_direct", paste0(c$id, ".spc")))
  writeLines(sprintf("%.1f", total), file.path("specs_direct", paste0(c$id, ".dat")))
  composite_spec_file[[c$id]] <- file.path("specs_direct", paste0(c$id, ".spc"))
}
message("composite specs for direct runs: ", length(composite_spec_file), " -> specs_direct/")

# ---- vintages: the latest month, then successive one-month truncations ----------
ends <- sort(unique(unlist(lapply(series, function(s) tail(seasreview::ts_dates(s), 1)))))
latest <- ends[length(ends)]
vintages <- vapply(seq_len(n_vintages) - 1L, function(k) {
  y <- as.integer(substr(latest, 1, 4)); m <- as.integer(substr(latest, 6, 7)) - k
  while (m < 1) { m <- m + 12; y <- y - 1 }
  sprintf("%04d-%02d", y, m)
}, "")
for (v in vintages) {
  cols <- lapply(adjusted, function(s) {
    d <- seasreview::ts_dates(s)
    as.numeric(s)[d <= v]
  })
  len <- max(lengths(cols))
  first <- min(unlist(lapply(adjusted, function(s) seasreview::ts_dates(s)[1])))
  dates <- format(seq(as.Date(paste0(first, "-01")), by = "month", length.out = len), "%Y-%m")
  cols <- lapply(names(cols), function(id) {
    d <- seasreview::ts_dates(adjusted[[id]]); v0 <- as.numeric(adjusted[[id]])[d <= v]
    out <- rep(NA_real_, len); pos <- match(d[d <= v], dates); out[pos] <- v0; out
  })
  names(cols) <- names(series)
  df <- data.frame(date = dates, cols, check.names = FALSE)
  utils::write.csv(df, sprintf("data/%s.csv", v), row.names = FALSE)
}
message("vintages written: ", paste(rev(vintages), collapse = ", "))

# ---- composites and groups for seasreview.R ----------------------------------------
# A composite CO<tabcode> is the sum of the CO component files whose tabcode
# extends the composite's tabcode with its trailing zeros stripped
# (CO1021200000 = CO1021210000 + CO1021220000 + CO1021230000).
comp_list <- list()
for (c in composites) {
  comps <- intersect(component_ids(c, runnable), names(series))
  if (length(comps) >= 2) comp_list[[c$id]] <- list(components = comps, spec_file = composite_spec_file[[c$id]]) else message("composite ", c$id, ": components not found")
}
groups <- vapply(names(series), function(id) {
  ss <- substr(id, 3, 4)
  nm <- c("10" = "mining_logging", "20" = "construction", "31" = "durable_goods", "32" = "nondurable_goods",
          "41" = "wholesale", "42" = "retail", "43" = "transport_warehousing", "44" = "utilities", "50" = "information",
          "55" = "financial", "60" = "prof_business", "65" = "education_health", "70" = "leisure_hospitality",
          "80" = "other_services", "90" = "government")
  if (ss %in% names(nm)) nm[[ss]] else ss
}, "")
titles <- vapply(names(series), function(id) info[[id]]$title, "")

# Total nonfarm = every basic series except those nested inside another basic
# series (BLS publishes e.g. Motor vehicles and parts on its own, but only its
# parent Transportation equipment enters the total).
tabs <- vapply(names(series), function(id) substr(id, 3, 12), "")
stems <- sub("0+$", "", tabs)
nested <- vapply(names(series), function(id) {
  any(nchar(stems) < nchar(stems[[id]]) & startsWith(tabs[[id]], stems) & names(series) != id)
}, TRUE)
in_total <- names(series)[!nested]
message("nested (excluded from total): ", paste(names(series)[nested], collapse = ", "))
meta <- list(composites = comp_list, total = in_total, groups = as.list(groups), titles = as.list(titles), vintages = rev(vintages))
dput(meta, file = "meta.R")
message("composites: ", length(comp_list), "; wrote meta.R. Now open examples/ces/ in Positron and run a vintage.")
