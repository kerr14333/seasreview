# seasreview project file. Paths are relative to this file.
seasreview::sr_project(
  specs   = "specs.R",
  spc_dir = "specs",
  data    = function(vintage) seasreview::read_wide_csv(sprintf("data/%s.csv", vintage)),
  method  = "seats",
  aggregates = list(
    # indirect = sum of the six component SAs; direct = this spec on the sum
    total = list(components = c("mfg", "constr", "retail", "leisure", "health", "finance"),
                 spec = list(transform.function = "log", regression.variables = "td"))
  ),
  groups  = c(mfg = "total", constr = "total", retail = "total", leisure = "total",
              health = "total", finance = "total",
              noisy = "other", taxes = "other", candy = "other", air_spc = "other"),
  history = list(enabled = TRUE, months = 4),   # revisions for the last 4 months
  out_dir = ".seasreview"
)
