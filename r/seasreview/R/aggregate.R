# Aggregates: direct vs indirect adjustment and component contributions.
# Everything is in level units so multiplicative and additive components mix.

read_bundle <- function(project, vintage, id, sub = NULL) {
  f <- file.path(sr_vintage_dir(project, vintage), if (is.null(sub)) "" else sub, paste0(id, ".json"))
  if (!file.exists(f)) return(NULL)
  read_json_file(f)
}

# Values of `values` (aligned to `dates`) on `target` dates, NA elsewhere.
on_dates <- function(dates, values, target) {
  out <- rep(NA_real_, length(target))
  m <- match(target, dates)
  ok <- !is.na(m)
  out[ok] <- as.numeric(values[m[ok]])
  out
}

#' Build aggregate analyses for a vintage
#'
#' For each aggregate in the project: NSA sum, indirect SA (sum of component
#' SA), direct SA (a `seas()` run on the sum, using the aggregate's `spec` or
#' the project default), the direct-minus-indirect gap, and per-component
#' contributions to month-on-month change, seasonal amount and revisions
#' (history-based when components carry history; vintage-based when a previous
#' vintage exists). Writes `aggregates/<agg>.json` and the direct run as a
#' normal bundle `aggregates/<agg>.direct.json`.
#' @param project `sr_project`
#' @param vintage vintage label
#' @param ids aggregate ids; default all
#' @export
sr_aggregate <- function(project, vintage, ids = NULL) {
  ids <- ids %||% names(project$aggregates)
  vdir <- sr_vintage_dir(project, vintage)
  adir <- file.path(vdir, "aggregates")
  dir.create(adir, recursive = TRUE, showWarnings = FALSE)
  vintages <- sr_vintages(project)
  prev <- { pv <- vintages[vintages < vintage]; if (length(pv)) pv[length(pv)] else NULL }
  for (agg in ids) {
    res <- tryCatch(aggregate_one(project, vintage, agg, prev), error = function(e) e)
    if (inherits(res, "error")) {
      write_json_file(list(schema = 1L, id = agg, vintage = vintage, status = "error",
                           error = conditionMessage(res)), file.path(adir, paste0(agg, ".json")))
      progress_line(1, 1, paste0("aggregate:", agg), "error")
    } else {
      progress_line(1, 1, paste0("aggregate:", agg), "ok")
    }
  }
  invisible(NULL)
}

aggregate_one <- function(project, vintage, agg, prev) {
  a <- project$aggregates[[agg]]
  comps <- a$components
  vdir <- sr_vintage_dir(project, vintage)
  adir <- file.path(vdir, "aggregates")
  bundles <- lapply(comps, function(id) read_bundle(project, vintage, id))
  names(bundles) <- comps
  missing <- comps[vapply(bundles, function(b) is.null(b) || !identical(b$status, "ok"), TRUE)]
  used <- setdiff(comps, missing)
  if (!length(used)) stop("no usable component bundles for aggregate '", agg, "'")

  # Common span = dates present in every usable component.
  dates <- Reduce(intersect, lapply(bundles[used], function(b) b$dates))
  if (!length(dates)) stop("components of '", agg, "' share no dates")
  dates <- sort(dates)
  freq <- bundles[[used[1]]]$period
  get <- function(id, field) on_dates(bundles[[id]]$dates, bundles[[id]]$series[[field]], dates)

  orig <- sapply(used, function(id) get(id, "orig"))
  sa <- sapply(used, function(id) get(id, "sa"))
  if (is.null(dim(orig))) { orig <- matrix(orig, ncol = length(used)); sa <- matrix(sa, ncol = length(used)) }
  colnames(orig) <- used; colnames(sa) <- used
  nsa_sum <- rowSums(orig)
  sa_ind <- rowSums(sa)
  s_amt <- orig - sa                       # seasonal amount per component (level)
  d_sa <- rbind(NA, diff(sa))              # MoM change per component
  colnames(d_sa) <- used
  sa_ind_lag <- c(NA, sa_ind[-length(sa_ind)])
  mom_pct <- sweep(d_sa, 1, sa_ind_lag, "/") * 100

  # Direct adjustment of the sum.
  x_sum <- stats::ts(nsa_sum, start = label_to_start(dates[1], freq), frequency = freq)
  spec <- a$spec %||% list()
  method <- spec_method(spec, project$method)
  args <- build_seas_args(spec, x_sum, method, project$history)
  res <- run_seas(args)
  direct <- NULL; direct_sa <- rep(NA_real_, length(dates))
  if (is.null(res$error)) {
    direct <- sr_extract(res$model, paste0(agg, ".direct"), vintage = vintage, group = agg,
                         spec = structure(spec, spec_hash = spec_hash(spec)), method = method,
                         warnings = res$warnings)
    write_json_file(direct, file.path(adir, paste0(agg, ".direct.json")))
    write_text_utf8(res$model$out, file.path(adir, paste0(agg, ".direct.out.html")))
    direct_sa <- on_dates(direct$dates, direct$series$sa, dates)
  }

  # Revision contributions, history-based (final - concurrent, level units).
  rev_hist <- NULL
  hist_ok <- used[vapply(used, function(id) !is.null(bundles[[id]]$history), TRUE)]
  if (length(hist_ok)) {
    hd <- Reduce(intersect, lapply(hist_ok, function(id) bundles[[id]]$history$dates))
    if (length(hd)) {
      hd <- sort(hd)
      comp <- lapply(hist_ok, function(id) {
        h <- bundles[[id]]$history
        arr(on_dates(h$dates, h$sa_final, hd) - on_dates(h$dates, h$sa_conc, hd))
      })
      names(comp) <- hist_ok
      dir_rev <- NULL
      if (!is.null(direct$history)) {
        h <- direct$history
        dir_rev <- arr(on_dates(h$dates, h$sa_final, hd) - on_dates(h$dates, h$sa_conc, hd))
      }
      total <- Reduce(`+`, lapply(comp, as.numeric))
      rev_hist <- list(dates = arr(hd), components = comp, indirect = arr(total), direct = dir_rev)
    }
  }

  # Revision contributions, vintage-based (this vintage minus previous).
  rev_vint <- NULL
  if (!is.null(prev)) {
    pb <- lapply(used, function(id) read_bundle(project, prev, id)); names(pb) <- used
    pok <- used[vapply(pb, function(b) !is.null(b) && identical(b$status, "ok"), TRUE)]
    if (length(pok)) {
      vd <- Reduce(intersect, c(list(dates), lapply(pok, function(id) pb[[id]]$dates)))
      if (length(vd)) {
        vd <- sort(vd)
        comp <- lapply(pok, function(id) arr(on_dates(dates, sa[, id], vd) - on_dates(pb[[id]]$dates, pb[[id]]$series$sa, vd)))
        names(comp) <- pok
        pd <- read_bundle(project, prev, paste0(agg, ".direct"), sub = "aggregates")
        dir_rev <- if (!is.null(pd) && !is.null(direct)) arr(on_dates(dates, direct_sa, vd) - on_dates(pd$dates, pd$series$sa, vd)) else NULL
        total <- Reduce(`+`, lapply(comp, as.numeric))
        rev_vint <- list(prev_vintage = prev, dates = arr(vd), components = comp, indirect = arr(total), direct = dir_rev)
      }
    }
  }

  # Residual seasonality in the aggregates: X-13 diagnostics with each SA
  # series treated as an input series (QS on the original, spectral peaks,
  # X-11 F-tests). Direct and indirect side by side.
  resid_seas <- list(
    indirect = residual_seasonality(stats::ts(sa_ind, start = label_to_start(dates[1], freq), frequency = freq)),
    direct = if (any(!is.na(direct_sa))) residual_seasonality(stats::ts(direct_sa, start = label_to_start(dates[1], freq), frequency = freq)) else NULL,
    nsa = residual_seasonality(x_sum)
  )

  col_list <- function(mat) { l <- lapply(colnames(mat), function(c) arr(num(mat[, c]))); names(l) <- colnames(mat); l }
  out <- list(
    schema = 1L, id = agg, vintage = vintage, run_at = now_iso(), status = "ok",
    components = arr(used), missing_components = arr(missing), period = freq,
    dates = arr(dates),
    nsa_sum = arr(num(nsa_sum)),
    indirect = list(sa = arr(num(sa_ind)), seasonal_amount = arr(num(nsa_sum - sa_ind)),
                    implied_factor = arr(num(nsa_sum / sa_ind))),
    direct = if (is.null(direct)) NULL else list(
      sa = arr(num(direct_sa)),
      trend = arr(on_dates(direct$dates, direct$series$trend, dates)),
      seasonal_amount = arr(num(nsa_sum - direct_sa)),
      method = direct$method, arima = direct$model$arima, flags = direct$diagnostics$flags,
      error = NULL),
    direct_error = res$error,
    diff = arr(num(direct_sa - sa_ind)),
    contrib = list(
      mom = col_list(d_sa),
      mom_pct = col_list(mom_pct),
      mom_total = arr(num(c(NA, diff(sa_ind)))),
      seasonal = col_list(s_amt),
      seasonal_total = arr(num(nsa_sum - sa_ind)),
      revision_history = rev_hist,
      revision_vintage = rev_vint
    ),
    component_sa = col_list(sa),
    component_orig = col_list(orig),
    residual_seasonality = resid_seas
  )
  write_json_file(out, file.path(adir, paste0(agg, ".json")))
  invisible(out)
}

#' Residual-seasonality diagnostics for an already adjusted series
#'
#' Runs X-13 with X-11 on `x` as if it were an input series and returns the
#' tests that speak to seasonality left in it: QS on the series and on the
#' regARIMA residuals, spectral peaks of the series, the X-11 F-tests for
#' stable and moving seasonality, Kruskal-Wallis, X-11's "identifiable
#' seasonality" verdict and M7, plus the spectrum for plotting.
#' @param x a ts (typically a seasonally adjusted series or an indirect sum)
#' @return a list, or `list(error = ...)` when X-13 fails
#' @export
residual_seasonality <- function(x) {
  ok <- which(!is.na(x))
  if (length(ok) < 3 * stats::frequency(x)) return(list(error = "too few observations"))
  x <- stats::window(x, start = stats::time(x)[ok[1]], end = stats::time(x)[ok[length(ok)]])   # trim NA ends only
  args <- list(x = x, x11 = "", transform.function = "none", outlier = NULL, regression.aictest = NULL,
               spectrum.save = "sp0", spectrum.type = "periodogram")
  res <- run_seas(args, retry = 0L)
  if (!is.null(res$error)) {
    args$spectrum.type <- NULL
    res <- run_seas(args, retry = 0L)
  }
  if (!is.null(res$error)) return(list(error = res$error))
  m <- res$model
  u <- seasonal::udg(m)
  qs <- tryCatch(seasonal::qs(m), error = function(e) NULL)
  pick <- function(row) if (!is.null(qs) && row %in% rownames(qs)) arr(num(qs[row, ])) else NULL
  ftest <- function(k) { v <- u[[k]]; if (is.null(v)) NULL else arr(num(v)) }
  sp0 <- m$series$sp0
  list(
    n = length(x),
    qs = list(series = pick("qsori"), series_evadj = pick("qsorievadj"), residuals = pick("qsrsd")),
    peaks_seas = arr(as.character(u$peaks.seas %||% character())),
    peaks_td = arr(as.character(u$peaks.td %||% character())),
    f_stable = ftest("f2.fsb1"), f_moving = ftest("f2.msf"), kruskal_wallis = ftest("f2.kw"),
    idseasonal = as.character(u$f2.idseasonal %||% NA), m7 = num(u$f3.m07 %||% NA),
    spectrum = if (is.null(sp0)) NULL else list(freq = arr(num(sp0[, 1])), db = arr(num(sp0[, 2]))),
    arima = as.character(m$model$arima$model %||% NA),
    flag = isTRUE({ p <- pick("qsori"); !is.null(p) && !is.na(p[2]) && p[2] < 0.01 }) ||
      grepl("\\bori\\b", tolower(paste(u$peaks.seas, collapse = " "))) || identical(tolower(as.character(u$f2.idseasonal)), "yes")
  )
}
