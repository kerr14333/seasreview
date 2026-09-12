# seasreview project file. Paths are relative to this file.
seasreview::sr_project(
  specs   = "specs.R",
  spc_dir = "specs",
  data    = function(vintage) seasreview::read_wide_csv(sprintf("data/%s.csv", vintage)),
  method  = "seats",
  aggregates = list(
    total = list(components = c("mfg", "constr", "retail"),
                 spec = list(transform.function = "log", regression.variables = "td"))
  ),
  history = list(enabled = TRUE, start = NULL),
  out_dir = ".seasreview"
)
