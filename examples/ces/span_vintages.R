# Rebuilds the published CES seasonally adjusted history the way BLS produces it:
# each annual benchmark (released with January data) re-adjusts the latest five
# years, so year Y was last computed with data through January Y+5; the current
# year is concurrent, month t being revised twice (data through t+2). This script
# runs the total_nonfarm components on data truncated at each of those points and
# writes the results under .seasreview-span/ (vintages `span-<end>`), out of the
# way of the main example. compare_total.R then stitches them together.
#
# For each span the specs are copied to specs_span/<end>/ with the outliers dated
# after the span's end removed (X-13 rejects regressors outside the series; BLS's
# specs of the time could not have had them). Data revisions (benchmarks) and
# BLS's yearly model re-selection are not replayed: every span uses today's data
# and today's models.
# Run from examples/ces/ after fetch_ces.R:  Rscript span_vintages.R [workers]
suppressMessages(library(seasreview))
workers <- if (length(commandArgs(TRUE))) as.integer(commandArgs(TRUE)[1]) else NULL
meta <- dget("meta.R")
latest <- meta$vintages[length(meta$vintages)]
yr <- as.integer(substr(latest, 1, 4)); mo <- as.integer(substr(latest, 6, 7))

# Spans: January of each year up to the current one, then every month of the
# current year from March on (month t is final once data through t+2 exist).
ends <- c(sprintf("%d-01", 2021:yr), sprintf("%d-%02d", yr, seq(3, mo)))
ends <- ends[ends <= latest]

full <- read.csv(sprintf("data/%s.csv", latest), check.names = FALSE, colClasses = c(date = "character"))

# Drop AO/LS/TC regressors dated after `end` from a spec's VARIABLES = ( ... ).
trim_outliers <- function(txt, end) {
  v <- grep("^\\s*VARIABLES\\s*=\\s*\\(", txt, ignore.case = TRUE)
  if (!length(v)) return(txt)
  close <- v + which(grepl("\\)", txt[v:length(txt)]))[1] - 1
  block <- paste(txt[v:close], collapse = " ")
  inner <- sub("^.*\\(\\s*", "", sub("\\)\\s*$", "", block))
  toks <- strsplit(trimws(inner), "\\s+")[[1]]
  toks <- toks[nzchar(toks)]
  keep <- vapply(toks, function(tk) {
    m <- regmatches(tk, regexec("^(AO|LS|TC)([0-9]{4})\\.([0-9]{2})$", tk, ignore.case = TRUE))[[1]]
    if (!length(m)) return(TRUE)
    sprintf("%s-%s", m[3], m[4]) <= end
  }, TRUE)
  toks <- toks[keep]
  line <- if (length(toks)) sprintf("VARIABLES = (%s)", paste(toks, collapse = " ")) else character()
  c(txt[seq_len(v - 1)], line, txt[seq_len(length(txt)) > close])
}

p <- sr_load("seasreview.R")
p$out_dir <- ".seasreview-span"
p$aggregates <- p$aggregates[c("total_nonfarm", "CO2023800000")]   # the total, and specialty trade for the raking
for (end in ends) {
  utils::write.csv(full[full$date <= end, ], sprintf("data/span-%s.csv", end), row.names = FALSE)
  sdir <- file.path("specs_span", end)
  dir.create(sdir, recursive = TRUE, showWarnings = FALSE)
  for (f in list.files("specs", full.names = TRUE)) {
    if (grepl("\\.spc$", f, ignore.case = TRUE)) {
      id <- sub("\\.spc$", "", basename(f), ignore.case = TRUE)
      if (!id %in% meta$total) next
      writeLines(trim_outliers(readLines(f, warn = FALSE), end), file.path(sdir, basename(f)))
    } else invisible(file.copy(f, sdir, overwrite = TRUE))
  }
  ps <- p
  ps$spc_dir <- sdir
  ps$specs <- NULL                                  # no SEATS twins for the spans
  t0 <- Sys.time()
  sr_run(ps, ids = meta$total, vintage = paste0("span-", end), history = FALSE, filters = FALSE, workers = workers)
  cat(sprintf("span-%s done in %.0f s\n", end, as.numeric(Sys.time() - t0, units = "secs")))
}
sr_stop_cluster()
cat("spans:", paste(ends, collapse = " "), "\n")
