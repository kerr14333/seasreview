# Named list of seas() argument lists. `x` is omitted: data(vintage) in
# seasreview.R supplies each series by id. Anything seas() accepts goes here.
list(
  mfg    = list(transform.function = "log", regression.variables = c("td", "easter[8]"),
                outlier.types = c("ao", "ls", "tc")),
  constr = list(transform.function = "log", regression.aictest = c("td", "easter")),
  retail = list(transform.function = "log", regression.variables = "td",
                arima.model = "(0 1 1)(0 1 1)"),
  noisy  = list(transform.function = "auto", x11 = ""),                 # X-11 for this one
  quiet  = list(transform.function = "none", regression.aictest = NULL),
  air    = list(transform.function = "log", regression.variables = c("td", "easter[8]"))
)
