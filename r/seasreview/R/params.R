# Parameter history with the model held fixed: re-estimate every coefficient
# on expanding data windows and keep estimates with standard errors.

#' Re-estimate a series' fixed model on expanding windows
#'
#' Fits the series once with its spec, freezes the resulting model with
#' [seasonal::static()] (ARIMA orders, regressors including detected outliers,
#' transformation), then re-estimates the frozen model on windows ending at
#' each of the last `n` periods (every `step`-th one). Writes
#' `<out_dir>/vintages/<vintage>/params/<id>.json` with, per window end, every
#' coefficient's estimate and standard error, plus AICc, log-likelihood and the
#' number of observations. Windows run on the worker cluster when `workers > 1`.
#'
#' @param project `sr_project`
#' @param id series id
#' @param vintage vintage label (its data is used)
#' @param n number of window ends, counted back from the last observation
#' @param step spacing of window ends in periods
#' @param window `"expanding"` (every window starts at the first observation)
#'   or `"rolling"` (fixed length `width`, so estimates before and after a
#'   suspected break are not blended)
#' @param width window length in periods for `window = "rolling"`
#' @param workers parallel workers (see [sr_run()])
#' @return invisibly, the path written
#' @export
sr_param_history <- function(project, id, vintage, n = 60L, step = 1L,
                             window = c("expanding", "rolling"), width = 120L, workers = NULL) {
  window <- match.arg(window)
  specs <- sr_specs(project)
  spec <- specs[[id]]
  if (is.null(spec)) stop("unknown series id: ", id)
  data <- sr_data(project, vintage)
  x <- data[[id]] %||% spec[["x"]]
  if (is.null(x)) stop("no data for ", id)
  method <- spec_method(spec, project$method)
  sr_patch_x13()

  # Full-sample fit, then the frozen call.
  args <- build_seas_args(spec, x, method, list(enabled = FALSE))
  args$out <- NULL
  full <- run_seas(args)
  if (!is.null(full$error)) stop("full-sample fit failed: ", full$error)
  frozen <- static_args(full$model, args)

  ends <- rev(seq(length(x), by = -as.integer(step), length.out = as.integer(n)))
  minlen <- max(3 * stats::frequency(x), 24)
  ends <- ends[ends >= minlen]
  width <- as.integer(width)
  if (window == "rolling") ends <- ends[ends - width + 1 >= 1]
  if (!length(ends)) stop("no admissible windows (series too short for n/step/width)")
  tasks <- lapply(ends, function(e) list(end = e, start = if (window == "rolling") e - width + 1L else 1L, args = frozen, x = x))
  workers <- resolve_workers(project, workers, length(tasks))
  label <- paste0("params:", id)
  results <- vector("list", length(tasks))
  if (workers > 1) {
    cl <- sr_cluster(workers)
    dispatch_tasks(cl, tasks, function(i, r) { results[[r$idx]] <<- r; progress_line(i, length(tasks), label, r$status) },
                   vdir = NULL, vintage = vintage, method = method, history = NULL, filters = FALSE, fn = "param_window")
  } else {
    for (i in seq_along(tasks)) {
      r <- param_window(tasks[[i]], i)
      results[[i]] <- r
      progress_line(i, length(tasks), label, r$status)
    }
  }
  results <- results[order(vapply(results, function(r) r$idx, 1L))]
  out <- assemble_params(results, x, id, vintage, full$model)
  out$window <- window
  out$width <- if (window == "rolling") width else NULL
  out$step <- as.integer(step)
  path <- file.path(sr_vintage_dir(project, vintage), "params", paste0(id, ".json"))
  write_json_file(out, path)
  cat(sprintf("[seasreview] params written %s\n", id)); flush(stdout())
  invisible(path)
}

# The seas() arguments of the frozen model: static() fixes orders, regressors
# (with detected outliers) and the transform; we keep the user's other args.
static_args <- function(m, args) {
  cl <- tryCatch({
    utils::capture.output(suppressMessages(cl <- seasonal::static(m, evaluate = FALSE, test = FALSE)), type = "output")
    cl
  }, error = function(e) NULL)
  if (is.null(cl)) return(args)
  st <- as.list(cl)[-1]
  st <- st[setdiff(names(st), c("x", "xreg", "xtrans"))]
  out <- args
  # drop anything static() replaced (automdl, outlier, aictest...), then add its choices
  for (k in c("automdl", "outlier", "regression.aictest", "transform.function", "arima.model", "regression.variables"))
    out[[k]] <- NULL
  for (k in names(st)) out[[k]] <- st[[k]]
  out$automdl <- NULL
  out$outlier <- NULL
  out$regression.aictest <- NULL
  out
}

# One window: fit the frozen model on x[1:end], return coefficients.
param_window <- function(task, idx) {
  x <- task$x
  tt <- stats::time(x)
  xe <- stats::window(x, start = tt[task$start %||% 1L], end = tt[task$end])
  a <- task$args
  a$x <- xe
  # Outlier regressors dated outside a rolling window would make X-13 fail.
  rv <- a$regression.variables
  if (!is.null(rv) && (task$start %||% 1L) > 1L) {
    d <- ts_dates(xe)
    keep <- vapply(rv, function(v) {
      ol <- parse_outlier(v, period = stats::frequency(x))
      is.null(ol) || (ol$date >= d[1] && ol$date <= d[length(d)])
    }, TRUE)
    a$regression.variables <- if (any(keep)) rv[keep] else NULL
  }
  res <- run_seas(a, retry = 0L)
  d <- ts_dates(xe)
  if (!is.null(res$error)) return(list(idx = idx, status = "error", end = d[length(d)], start = d[1], error = res$error))
  m <- res$model
  cf <- tryCatch(summary(m)$coefficients, error = function(e) NULL)
  u <- seasonal::udg(m)
  rsd <- tryCatch(as.numeric(stats::residuals(m)), error = function(e) numeric())
  lb <- u[["lbq$24"]] %||% u[["lbq$12"]] %||% NA
  list(idx = idx, status = "ok", end = d[length(d)], start = d[1], nobs = length(xe),
       names = if (is.null(cf)) character() else rownames(cf),
       est = if (is.null(cf)) numeric() else num(cf[, 1]), se = if (is.null(cf)) numeric() else num(cf[, 2]),
       aicc = num(u$aicc %||% NA), loglik = num(u$loglikelihood %||% NA),
       resid_sd = if (length(rsd)) stats::sd(rsd, na.rm = TRUE) else NA_real_,
       lbq_p = if (length(lb) >= 2) num(lb[2]) else NA_real_)
}

assemble_params <- function(results, x, id, vintage, full) {
  ok <- Filter(function(r) identical(r$status, "ok"), results)
  names_all <- unique(unlist(lapply(ok, `[[`, "names")))
  ends <- vapply(results, `[[`, "", "end")
  col <- function(nm, what) arr(vapply(results, function(r) { j <- match(nm, r$names); if (is.na(j)) NA_real_ else r[[what]][j] }, 1))
  coef <- lapply(names_all, function(nm) list(est = col(nm, "est"), se = col(nm, "se")))
  names(coef) <- names_all
  list(
    schema = 1L, id = id, vintage = vintage, run_at = now_iso(),
    model = as.character(full$model$arima$model %||% NA), method = if (!is.null(full$series$d11)) "x11" else "seats",
    dates = arr(ends), starts = arr(vapply(results, function(r) as.character(r$start %||% ""), "")),
    status = arr(vapply(results, `[[`, "", "status")),
    nobs = arr(vapply(results, function(r) as.numeric(r$nobs %||% NA), 1)),
    aicc = arr(vapply(results, function(r) as.numeric(r$aicc %||% NA), 1)),
    loglik = arr(vapply(results, function(r) as.numeric(r$loglik %||% NA), 1)),
    resid_sd = arr(vapply(results, function(r) as.numeric(r$resid_sd %||% NA), 1)),
    lbq_p = arr(vapply(results, function(r) as.numeric(r$lbq_p %||% NA), 1)),
    coef = coef,
    errors = arr(vapply(results, function(r) as.character(r$error %||% ""), ""))
  )
}
