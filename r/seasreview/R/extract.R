# Turn a fitted seas object into the JSON bundle the extension renders.

#' Extract a bundle from a seas object
#'
#' @param m a `seas` object run with the saves added by `sr_run()`; objects run
#'   without them still work but the corresponding sections are `NULL`.
#' @param id series id
#' @param vintage vintage label
#' @param group group label or `NA`
#' @param spec the spec (argument list) used, for hashing; `NULL` allowed
#' @param method `"seats"` or `"x11"`; guessed from the object when `NULL`
#' @param warnings character vector of warnings raised during the run
#' @param filters_model optional second `seas` object run with
#'   `seats.finite = "yes"` and the filter save tables (see `sr_run()`)
#' @return a list ready for `jsonlite`
#' @export
sr_extract <- function(m, id, vintage, group = NA_character_, spec = NULL,
                       method = NULL, warnings = character(), filters_model = NULL) {
  u <- seasonal::udg(m)
  x <- m$x
  tables <- m$series
  if (is.null(method)) method <- if (!is.null(tables$d11) || !is.null(tables$d10)) "x11" else "seats"
  transform <- tryCatch(seasonal::transformfunction(m), error = function(e) NA_character_)
  mode <- detect_mode(u, transform)
  dates <- ts_dates(x)
  freq <- stats::frequency(x)

  seasonal_tbl <- if (method == "x11") tables$d10 else tables$s10
  sa <- tryCatch(seasonal::final(m), error = function(e) NULL)
  trend <- tryCatch(seasonal::trend(m), error = function(e) NULL)
  irr <- tryCatch(seasonal::irregular(m), error = function(e) NULL)
  sea_v <- align_to(seasonal_tbl, x)
  irr_v <- align_to(irr, x)
  sa_v <- align_to(sa, x)
  x_v <- num(x)

  if (method == "x11" && !is.null(tables$d8)) {
    si_v <- align_to(tables$d8, x); si_source <- "d8"
  } else {
    si_v <- if (mode == "mult") sea_v * irr_v else sea_v + irr_v
    si_source <- "derived"
  }

  fct <- NULL
  if (!is.null(tables$fct)) {
    f <- tables$fct
    fct <- list(dates = arr(ts_dates(f)), fct = arr(num(f[, "forecast"])),
                lo = arr(num(f[, "lowerci"])), hi = arr(num(f[, "upperci"])))
  }

  spectrum <- extract_spectrum(tables, method, u)
  model <- extract_model(m, u)
  diagnostics <- extract_diagnostics(m, u, method)
  history <- extract_history(tables, mode)
  ftables <- tables
  if (!is.null(filters_model)) { ftables <- filters_model$series; ftables$wkf <- ftables$wkf %||% tables$wkf }
  filters <- extract_filters(ftables, freq)

  b <- list(
    schema = 1L, id = id, vintage = vintage, run_at = now_iso(), status = "ok", error = NULL,
    group = group, method = method, transform = transform, mode = mode,
    spec_hash = if (!is.null(spec)) (attr(spec, "spec_hash") %||% spec_hash(spec)) else NA_character_,
    spec_call = if (!is.null(spec)) spec_call_string(spec) else NA_character_,
    period = freq, dates = arr(dates), n = length(x),
    series = list(orig = arr(x_v), sa = arr(sa_v), trend = arr(align_to(trend, x)),
                  seasonal = arr(sea_v), irregular = arr(irr_v), si = arr(si_v),
                  sa_amount = arr(x_v - sa_v), fct = fct),
    si_source = si_source,
    spectrum = spectrum,
    model = model,
    diagnostics = diagnostics,
    history = history,
    filters = filters,
    udg = udg_json(u),
    warnings = arr(warnings)
  )
  b$diagnostics$flags <- arr(compute_flags(b))
  b
}

detect_mode <- function(u, transform) {
  fm <- u$finmode %||% u$samode %||% ""
  fm <- tolower(paste(fm, collapse = " "))
  if (grepl("mult|log", fm)) return("mult")
  if (grepl("add", fm)) return("add")
  if (identical(transform, "log")) "mult" else "add"
}

extract_spectrum <- function(tables, method, u) {
  sp0 <- tables$sp0
  if (is.null(sp0)) return(NULL)
  sa <- if (method == "x11") tables$sp1 else tables$s1s
  irr <- if (method == "x11") tables$sp2 else tables$s2s
  col2 <- function(t) if (is.null(t)) NULL else arr(num(t[, 2]))
  list(freq = arr(num(sp0[, 1])), orig = col2(sp0), sa = col2(sa), irr = col2(irr),
       peaks = list(seas = arr(as.character(u$peaks.seas %||% character())),
                    td = arr(as.character(u$peaks.td %||% character())),
                    tukey_seas = arr(as.character(u$peaks.tukey.seas %||% character())),
                    tukey_td = arr(as.character(u$peaks.tukey.td %||% character()))))
}

MONTHS <- c("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

parse_outlier <- function(name, period = 12L) {
  # e.g. "AO1951.May", "LS2008.Oct", "TC2020.04" (monthly, as written in a
  # .spc file), "AO2020.2" (quarterly). A numeric period is a month for
  # monthly series and a quarter for quarterly ones.
  mt <- regmatches(name, regexec("^(AO|LS|TC|SO|RP|TLS)(\\d{4})\\.([A-Za-z]{3}|\\d{1,2})$", name, ignore.case = TRUE))[[1]]
  if (!length(mt)) return(NULL)
  per <- mt[4]
  mon <- if (tolower(per) %in% tolower(MONTHS)) match(tolower(per), tolower(MONTHS)) else {
    k <- as.integer(per)
    if (is.na(k)) NA_integer_ else if (isTRUE(period == 4)) (k - 1L) * 3L + 1L else k
  }
  if (is.na(mon) || mon < 1L || mon > 12L) return(NULL)
  list(type = toupper(mt[2]), date = sprintf("%s-%02d", mt[3], mon))
}

extract_model <- function(m, u) {
  cf <- tryCatch(summary(m)$coefficients, error = function(e) NULL)
  coef <- list(); outliers <- list(); regressors <- list()
  if (is.matrix(cf) && nrow(cf)) {
    for (i in seq_len(nrow(cf))) {
      nm <- rownames(cf)[i]
      row <- list(name = nm, est = num(cf[i, 1]), se = num(cf[i, 2]), t = num(cf[i, 3]), p = num(cf[i, 4]))
      coef[[length(coef) + 1]] <- row
      ol <- parse_outlier(nm, period = tryCatch(stats::frequency(m$x), error = function(e) 12L))
      if (!is.null(ol)) {
        outliers[[length(outliers) + 1]] <- c(ol, row[c("name", "est", "t", "p")])
      } else if (!grepl("^(AR|MA)-", nm)) {
        regressors[[length(regressors) + 1]] <- row
      }
    }
  }
  list(
    arima = as.character(m$model$arima$model %||% u$arimamdl %||% NA_character_),
    aic = num(u$aic %||% NA), aicc = num(u$aicc %||% NA), bic = num(u$bic %||% NA),
    loglik = num(u$loglikelihood %||% NA), nobs = as.integer(u$nobs %||% NA),
    nreg = as.integer(u$nreg %||% length(regressors) + length(outliers)),
    coef = coef, regressors = regressors, outliers = outliers,
    outlier_labels = arr(vapply(outliers, function(o) o$name, ""))
  )
}

extract_diagnostics <- function(m, u, method) {
  qs <- tryCatch(seasonal::qs(m), error = function(e) NULL)
  qs_l <- NULL
  if (is.matrix(qs)) qs_l <- stats::setNames(lapply(seq_len(nrow(qs)), function(i) arr(num(qs[i, ]))), rownames(qs))
  lbq <- list()
  for (k in grep("^lbq\\$", names(u), value = TRUE)) lbq[[sub("^lbq\\$", "", k)]] <- arr(num(u[[k]]))
  mstats <- NULL; q <- NULL; q2 <- NULL; fail <- NULL
  if (method == "x11" && !is.null(u$f3.m01)) {
    mstats <- stats::setNames(lapply(1:11, function(i) num(u[[sprintf("f3.m%02d", i)]] %||% NA)), paste0("m", 1:11))
    q <- num(u$f3.q %||% NA); q2 <- num(u$f3.qm2 %||% NA); fail <- as.character(u$f3.fail %||% NA)
  }
  spc <- function(prefix) {
    keys <- grep(paste0("^", prefix, "\\."), names(u), value = TRUE)
    keys <- keys[!grepl("tukey", keys)]
    if (!length(keys)) return(NULL)
    stats::setNames(lapply(keys, function(k) { v <- u[[k]]; if (is.numeric(v)) num(v) else as.character(v) }),
                    sub(paste0("^", prefix, "\\."), "", keys))
  }
  list(
    qs = qs_l, lbq = lbq,
    normality = list(skewness = num(u$skewness %||% NA), kurtosis = num(u$kurtosis %||% NA),
                     test = num(u$normalitytest %||% NA)),
    m = mstats, q = q, q2 = q2, m_fail = fail,
    x11 = if (method == "x11") list(seasonalma = as.character(u$seasonalma %||% NA), trendma = as.character(u$trendma %||% NA),
                                    finaltrendma = as.character(u$finaltrendma %||% NA), sfmsr = as.character(u$sfmsr %||% NA),
                                    f_seasonal = num(u$f2.fsb1 %||% NA), f_moving = num(u$f2.msf %||% NA),
                                    kw = num(u$f2.kw %||% NA), idseasonal = as.character(u$f2.idseasonal %||% NA)) else NULL,
    spc = list(ori = spc("spcori"), sa = spc("spcsa"), irr = spc("spcirr"), rsd = spc("spcrsd")),
    samode = as.character(u$samode %||% NA), finmode = as.character(u$finmode %||% NA)
  )
}

extract_history <- function(tables, mode) {
  sae <- tables$sae
  if (is.null(sae)) return(NULL)
  ref <- stats::ts(as.numeric(sae[, 1]), start = stats::start(sae), frequency = stats::frequency(sae))
  col <- function(t, j = 1) if (is.null(t)) arr(rep(NA_real_, length(ref))) else arr(align_to(if (is.matrix(t)) t[, j] else t, ref))
  mts_col <- function(t, j) if (is.null(t)) arr(rep(NA_real_, length(ref))) else arr(align_to(stats::ts(as.numeric(t[, j]), start = stats::start(t), frequency = stats::frequency(t)), ref))
  sa_rev <- align_to(tables$sar, ref)
  sa_conc <- num(sae[, 1]); sa_final <- num(sae[, 2])
  lvl_rev <- sa_final - sa_conc
  # Coefficient paths: one column per parameter, aligned to the history dates.
  path_cols <- function(t, clean = identity) {
    if (is.null(t)) return(NULL)
    t <- if (is.matrix(t)) t else matrix(as.numeric(t), ncol = 1, dimnames = list(NULL, "value"))
    out <- lapply(seq_len(ncol(t)), function(j) arr(align_to(stats::ts(as.numeric(t[, j]), start = stats::start(tables$amh %||% tables$tdh %||% tables$lkh), frequency = stats::frequency(ref)), ref)))
    names(out) <- clean(colnames(t))
    out
  }
  clean_name <- function(x) gsub("\\.+$", "", gsub("\\.", " ", x))
  lkh <- tables$lkh
  tcol <- function(t, j) arr(align_to(stats::ts(as.numeric(t[, j]), start = stats::start(t), frequency = stats::frequency(t)), ref))
  fch <- tables$fch
  fcst <- NULL
  if (!is.null(fch) && is.matrix(fch)) {
    # columns Forecast.01., FcstError.01., Forecast.12., FcstError.12. (leads from history.fstep)
    leads <- unique(sub(".*\\.(\\d+)\\.$", "\\1", colnames(fch)))
    fcst <- lapply(leads, function(l) {
      jf <- grep(paste0("^Forecast\\.", l), colnames(fch)); je <- grep(paste0("^FcstError\\.", l), colnames(fch))
      list(lead = as.integer(l), forecast = if (length(jf)) tcol(fch, jf[1]) else NULL, error = if (length(je)) tcol(fch, je[1]) else NULL)
    })
    names(fcst) <- paste0("lead", as.integer(leads))
  }
  params <- if (is.null(tables$amh) && is.null(tables$tdh) && is.null(lkh) && is.null(fcst)) NULL else list(
    arma = path_cols(tables$amh, clean_name),
    td = path_cols(tables$tdh, function(x) sub("^Trading Day ", "", clean_name(x))),
    loglik = if (is.null(lkh)) NULL else tcol(lkh, 1),
    aicc = if (is.null(lkh) || ncol(lkh) < 2) NULL else tcol(lkh, 2),
    fcst = fcst
  )
  list(
    params = params,
    dates = arr(ts_dates(ref)),
    rev_units = if (mode == "mult") "pct" else "level",
    sa_conc = arr(sa_conc), sa_final = arr(sa_final),
    sa_rev = arr(sa_rev), sa_rev_level = arr(lvl_rev),
    chng_conc = mts_col(tables$che, 1), chng_final = mts_col(tables$che, 2), chng_rev = col(tables$chr),
    sf_conc = mts_col(tables$sfe, 1), sf_final = mts_col(tables$sfe, 2), sf_rev = col(tables$sfr),
    trend_conc = mts_col(tables$tre, 1), trend_final = mts_col(tables$tre, 2), trend_rev = col(tables$trr),
    summary = list(
      n = sum(!is.na(sa_rev)),
      mean_abs_rev = num(mean(abs(sa_rev), na.rm = TRUE)),
      mean_rev = num(mean(sa_rev, na.rm = TRUE)),
      max_abs_rev = num(max(abs(sa_rev), na.rm = TRUE)),
      mean_abs_chng_rev = num(mean(abs(align_to(tables$chr, ref)), na.rm = TRUE)),
      mean_abs_rev_level = num(mean(abs(lvl_rev), na.rm = TRUE))
    )
  )
}

# SEATS Wiener-Kolmogorov filters. Concurrent weights: index k = weight on
# observation t-(k-1) (lag 0 first). Symmetric weights: centre at n %/% 2 + 1.
# Gains and time shifts are tabulated on frequencies in cycles per year.
extract_filters <- function(tables, freq) {
  if (is.null(tables$fac) && is.null(tables$wkf)) return(NULL)
  wts <- function(t) if (is.null(t)) NULL else num(if (is.matrix(t)) t[, 1] else t)
  fx <- function(t) {
    if (is.null(t)) return(NULL)
    d <- as.data.frame(t)
    lapply(d, function(c) num(as.numeric(as.character(c))))
  }
  sa_c <- wts(tables$fac); tr_c <- wts(tables$ftc)
  sa_s <- wts(tables$faf); tr_s <- wts(tables$ftf)
  n_c <- length(sa_c %||% tr_c)
  n_s <- length(sa_s %||% tr_s)
  centre <- if (n_s) n_s %/% 2 + 1 else 0
  gac <- fx(tables$gac); gaf <- fx(tables$gaf); gtc <- fx(tables$gtc); gtf <- fx(tables$gtf)
  tac <- fx(tables$tac); ttc <- fx(tables$ttc)
  gfreq <- (gac %||% gaf %||% gtc %||% gtf %||% tac %||% ttc)[[1]]
  wk <- tables$wkf
  eff_len <- function(w) { if (is.null(w)) return(NA_integer_); a <- abs(w); as.integer(max(which(a > 0.01 * max(a, na.rm = TRUE)))) }
  list(
    source = if (n_c) "SEATS finite-sample WK filters (separate run with seats.finite = yes)" else "SEATS WK end filter only",
    period = freq,
    conc = if (n_c) list(lags = arr(0:(n_c - 1)), sa = arr(sa_c), trend = arr(tr_c),
                         eff_length = list(sa = eff_len(sa_c), trend = eff_len(tr_c))) else NULL,
    sym = if (n_s) list(lags = arr(seq_len(n_s) - centre), sa = arr(sa_s), trend = arr(tr_s),
                        centre = centre) else NULL,
    gain = if (!is.null(gfreq)) list(freq = arr(gfreq), sa_conc = arr(gac[[2]] %||% NULL), sa_sym = arr(gaf[[2]] %||% NULL),
                                     trend_conc = arr(gtc[[2]] %||% NULL), trend_sym = arr(gtf[[2]] %||% NULL)) else NULL,
    shift = if (!is.null(tac) || !is.null(ttc)) list(freq = arr((tac %||% ttc)[[1]]), sa_conc = arr(tac[[2]] %||% NULL),
                                                     trend_conc = arr(ttc[[2]] %||% NULL)) else NULL,
    wk_end = if (!is.null(wk)) {
      # Columns TC_WK_Filter, SA_WK_Filter, S_WK_Filter, IRR_WK_Filter; a
      # component absent from the model (e.g. no seasonal) has no column.
      wkcol <- function(pat) { j <- grep(pat, colnames(wk), ignore.case = TRUE); if (length(j)) arr(num(wk[, j[1]])) else NULL }
      list(lags = arr(0:(nrow(wk) - 1)), trend = wkcol("^TC"), sa = wkcol("^SA"),
           seasonal = wkcol("^S_"), irregular = wkcol("^IRR"))
    } else NULL
  )
}

udg_json <- function(u) {
  lapply(u, function(v) {
    if (is.numeric(v)) { v <- num(v); if (length(v) == 1) v else arr(v) }
    else if (length(v) == 1) as.character(v) else arr(as.character(v))
  })
}

# Review flags derived from the bundle; the extension shows these as chips.
compute_flags <- function(b) {
  flags <- character()
  d <- b$diagnostics
  qs_sa <- d$qs[["qssadj"]]
  if (!is.null(qs_sa) && !is.na(qs_sa[2]) && qs_sa[2] < 0.01) flags <- c(flags, "qs_sa")
  qs_irr <- d$qs[["qsirr"]]
  if (!is.null(qs_irr) && !is.na(qs_irr[2]) && qs_irr[2] < 0.01) flags <- c(flags, "qs_irr")
  pk <- tolower(paste(b$spectrum$peaks$seas, collapse = " "))
  if (grepl("\\bsa\\b|\\birr\\b", pk)) flags <- c(flags, "peak_seas")
  pt <- tolower(paste(b$spectrum$peaks$td, collapse = " "))
  if (grepl("\\bsa\\b|\\birr\\b", pt)) flags <- c(flags, "peak_td")
  if (!is.null(d$m$m7) && !is.na(d$m$m7) && d$m$m7 > 1) flags <- c(flags, "m7")
  if (!is.null(d$q) && !is.na(d$q) && d$q > 1) flags <- c(flags, "q")
  if (!is.null(d$normality$test) && !is.na(d$normality$test) && d$normality$test < 0.01) flags <- c(flags, "nonnormal")
  n_out <- length(b$model$outliers)
  if (n_out >= 5) flags <- c(flags, "many_outliers")
  if (length(b$warnings)) flags <- c(flags, "warnings")
  flags
}

# Compact one-row summary used by index.json.
index_row <- function(b) {
  if (!identical(b$status, "ok")) {
    return(list(id = b$id, group = b$group, status = b$status, error = b$error,
                spec_hash = b$spec_hash, flags = arr(b$status), warnings = arr(unlist(b$warnings))))
  }
  d <- b$diagnostics
  qs_sa <- as.numeric(d$qs[["qssadj"]])   # drop AsIs so the scalars below stay scalars
  if (!length(qs_sa)) qs_sa <- NULL
  list(
    id = b$id, group = b$group, status = "ok", error = NULL,
    method = b$method, transform = b$transform, mode = b$mode,
    start = b$dates[1], end = b$dates[length(b$dates)], n = b$n,
    arima = b$model$arima, aicc = b$model$aicc,
    n_outliers = length(b$model$outliers), outliers = arr(unlist(b$model$outlier_labels)),
    n_reg = length(b$model$regressors),
    m7 = if (is.null(d$m)) NULL else d$m$m7, q = d$q, q2 = d$q2,
    qs_sa = if (is.null(qs_sa)) NULL else qs_sa[1], qs_sa_p = if (is.null(qs_sa)) NULL else qs_sa[2],
    peaks_seas = paste(b$spectrum$peaks$seas, collapse = " "),
    peaks_td = paste(b$spectrum$peaks$td, collapse = " "),
    normality_p = d$normality$test,
    has_history = !is.null(b$history),
    hist_mean_abs_rev = b$history$summary$mean_abs_rev,
    hist_max_abs_rev = b$history$summary$max_abs_rev,
    spec_hash = b$spec_hash,
    flags = arr(unlist(d$flags)),
    warnings = arr(unlist(b$warnings))
  )
}
