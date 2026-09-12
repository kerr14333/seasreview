# CES all-employees seasonal adjustment, using BLS's own first-preliminary
# X-13 spec files. Run fetch_ces.R first (needs BLS_CONTACT_EMAIL).
# The NSA inputs in data/<vintage>.csv already carry BLS's prior adjustments
# (strikes added back, 2020 census hires removed), as BLS does before X-13;
# data/prior.csv lists the amounts so they can be subtracted from the SA again.
meta <- if (file.exists("meta.R")) dget("meta.R") else list(composites = list(), groups = list())
groups <- unlist(meta$groups)
groups <- c(groups, stats::setNames(groups, paste0(names(groups), "_seats")))
# Each composite's direct run uses BLS's own COMPOSITE{} model (specs_direct/<id>.spc,
# written by fetch_ces.R); the sum of the components is the series it adjusts.
composites <- lapply(meta$composites, function(cmp) {
  if (is.character(cmp)) return(list(components = cmp, spec = NULL))
  spec <- if (!is.null(cmp$spec_file) && file.exists(cmp$spec_file)) seasreview::sr_spc_args(cmp$spec_file)
  spec$x <- NULL
  list(components = cmp$components, spec = spec)
})

seasreview::sr_project(
  spc_dir = "specs",                 # BLS specs (X-11, fixed ARIMA, 4/5-week + pay-period dummies)
  specs   = "specs_seats.R",         # SEATS twins of the same specs, for filter/revision comparison
  data    = function(vintage) {
    d <- seasreview::read_wide_csv(sprintf("data/%s.csv", vintage))
    c(d, stats::setNames(d, paste0(names(d), "_seats")))   # same data under the SEATS ids
  },
  method  = "x11",
  aggregates = c(composites,         # BLS composites = sum of their component series
                 if (length(meta$total)) list(total_nonfarm = list(components = meta$total, spec = list(x11 = "")))),
  groups  = groups,
  history = TRUE,
  out_dir = ".seasreview"
)
