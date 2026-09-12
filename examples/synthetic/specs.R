# Named list of seas() argument lists, one per series id. `x` is omitted:
# data(vintage) in seasreview.R supplies each series by id. Anything seas()
# accepts goes here; SEATS is the project default, `x11 = ""` picks X-11.
list(
  # stable seasonality + trading day; let X-13 find the planted LS and TC
  mfg     = list(transform.function = "log", regression.variables = "td",
                 outlier.types = c("ao", "ls", "tc")),
  # strong seasonality; automatic td/easter test; AO 2014-02 planted
  constr  = list(transform.function = "log", regression.aictest = c("td", "easter")),
  # fixed airline model, td fixed; LS 2018-06 planted
  retail  = list(transform.function = "log", regression.variables = "td",
                 arima.model = "(0 1 1)(0 1 1)"),
  # evolving seasonality: X-11 with a longer seasonal filter; TC 2020-04 planted
  leisure = list(transform.function = "log", x11.seasonalma = "s3x9",
                 outlier.types = c("ao", "ls", "tc")),
  # no real seasonality: watch the identification and residual-seasonality checks
  health  = list(transform.function = "auto", regression.aictest = NULL),
  # additive; seasonal pattern flips in 2019-01, AO 2023-07 planted.
  # Try the Parameters tab: the frozen model breaks down around 2019.
  finance = list(transform.function = "none", regression.aictest = NULL,
                 arima.model = "(0 1 1)(0 1 1)"),
  # weak seasonality under a large irregular; X-11 so M/Q statistics show
  noisy   = list(transform.function = "auto", x11 = ""),
  # additive, quarter-end spikes; AO 2020-07 planted
  taxes   = list(transform.function = "none", regression.aictest = NULL),
  # Easter effect: compare with and without easter[8]; AO 2020-04 planted
  candy   = list(transform.function = "log", regression.variables = c("td", "easter[8]"))
)
