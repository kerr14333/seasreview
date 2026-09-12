# Running seas() for a batch of series and writing bundles.

SEATS_TABLES <- c("s10", "s11", "s12", "s13", "s16", "s18")
# Finite-sample WK filters (concurrent + symmetric weights, squared gains,
# time shifts). Need seats.finite = "yes", which leaves the estimates
# unchanged (checked on AirPassengers: identical) but costs ~3 s per series and
# ~35x more when combined with the history spec, so they come from a separate
# filters-only run. The infinite WK end filter ("wkf") is free in the main run.
SEATS_FILTER_TABLES <- c("fac", "faf", "ftc", "ftf", "gac", "gaf", "gtc", "gtf", "tac", "ttc")
X11_TABLES <- c("d8", "d9", "d10", "d11", "d12", "d13", "d16", "e18")
# sadj/sadjchng/seasonal/trend: revision histories; arma/td/aic: coefficient,
# trading-day and likelihood paths on the same expanding spans (model fixed).
HISTORY_ESTIMATES <- c("sadj", "sadjchng", "seasonal", "trend", "arma", "td", "aic", "fcst")
HISTORY_TABLES <- c("sae", "sar", "che", "chr", "sfe", "sfr", "tre", "trr", "amh", "tdh", "lkh", "fch")

# Decide the adjustment method a spec implies.
spec_method <- function(spec, default = "seats") {
  nm <- names(spec) %||% character()
  has_x11 <- any(nm == "x11" | startsWith(nm, "x11."))
  has_seats <- any(nm == "seats" | startsWith(nm, "seats."))
  if (has_x11) "x11" else if (has_seats) "seats" else default
}

# User spec + everything the extractor needs saved up front.
build_seas_args <- function(spec, x, method, history, filters = FALSE) {
  args <- spec[setdiff(names(spec), "x")]
  args$x <- x
  add_save <- function(args, key, codes) { args[[key]] <- union(args[[key]], codes); args }
  if (method == "x11") {
    nm <- names(args) %||% character()
    if (!any(nm == "x11" | startsWith(nm, "x11."))) args$x11 <- ""
    args <- add_save(args, "x11.save", X11_TABLES)
    args <- add_save(args, "spectrum.save", c("sp0", "sp1", "sp2"))
  } else {
    args <- add_save(args, "seats.save", c(SEATS_TABLES, "wkf"))
    args <- add_save(args, "spectrum.save", c("sp0", "s1s", "s2s"))
  }
  args <- add_save(args, "forecast.save", "fct")
  if (isTRUE(filters)) {
    # filters-only run: no history, no output file, finite-sample filter tables
    args <- args[!startsWith(names(args), "history")]
    args <- add_save(args, "seats.save", SEATS_FILTER_TABLES)
    if (is.null(args$seats.finite)) args$seats.finite <- "yes"
    return(args)
  }
  if (isTRUE(history$enabled)) {
    args <- add_save(args, "history.estimates", HISTORY_ESTIMATES)
    args <- add_save(args, "history.save", HISTORY_TABLES)
    windowed <- FALSE
    if (is.null(args$history.start)) {
      if (!is.null(history$start)) args$history.start <- history$start
      else if (!is.null(history$months) && stats::frequency(x) == 12) {
        args$history.start <- history_start_for(x, history$months)
        windowed <- history$months < 13
      }
    }
    # 1-step and 1-year-ahead forecast errors; the year-ahead lead needs
    # origins at least 12 months before the end, so a short window drops it.
    if (is.null(args$history.fstep)) args$history.fstep <- if (windowed) 1 else c(1, 12)
  }
  args$out <- TRUE
  args
}

# Given an X-13 error from a run with the history spec, return adjusted args
# (and a note) that avoid it, or NULL when the error is not history-related.
history_fallback <- function(args, msg) {
  drop_est <- function(est, tabs, note) {
    args$history.estimates <- setdiff(args$history.estimates, est)
    args$history.save <- setdiff(args$history.save, tabs)
    list(args = args, note = note)
  }
  if (grepl("revision statistics for ARMA", msg, ignore.case = TRUE) && "arma" %in% args$history.estimates)
    return(drop_est("arma", "amh", "history: ARMA coefficient path skipped (X-13: all ARIMA coefficients fixed)"))
  if (grepl("revision statistics for (trading|TD)", msg, ignore.case = TRUE) && "td" %in% args$history.estimates)
    return(drop_est("td", "tdh", "history: trading-day coefficient path skipped (X-13: no trading-day regressors)"))
  if (grepl("forecast history analysis for lag", msg, ignore.case = TRUE) && length(args$history.fstep) > 1) {
    args$history.fstep <- args$history.fstep[1]
    return(list(args = args, note = "history: year-ahead forecast-error path skipped (X-13: not enough data after the history start)"))
  }
  if (grepl("Not enough data to perform history analysis", msg, ignore.case = TRUE) ||
      grepl("history", msg, ignore.case = TRUE) && any(startsWith(names(args), "history."))) {
    if (!any(startsWith(names(args), "history."))) return(NULL)
    args <- args[!startsWith(names(args), "history.")]
    return(list(args = args, note = paste("history spec skipped:", gsub("\\s+", " ", sub("^X-13 run failed\\s*Errors:\\s*-?\\s*", "", msg)))))
  }
  NULL
}

# Run one seas() call, capturing warnings; returns list(model, warnings, error).
# A timed-out X-13 process is retried once (the stalls we saw were transient).
run_seas <- function(args, retry = 1L) {
  warns <- character()
  m <- tryCatch(
    withCallingHandlers(
      do.call(seasonal::seas, args),
      warning = function(w) { warns <<- c(warns, conditionMessage(w)); invokeRestart("muffleWarning") }
    ),
    error = function(e) e
  )
  if (inherits(m, "error")) {
    msg <- conditionMessage(m)
    if (retry > 0 && grepl("timed out", msg)) {
      r <- run_seas(args, retry - 1L)
      r$warnings <- c(warns, "X-13 timed out once and was retried", r$warnings)
      return(r)
    }
    return(list(model = NULL, warnings = warns, error = msg))
  }
  list(model = m, warnings = warns, error = NULL)
}

#' Run a vintage
#'
#' Runs [seasonal::seas()] for each series, writing
#' `<out_dir>/vintages/<vintage>/<id>.json` (bundle), `<id>.out.html` (raw X-13
#' output) and `rows/<id>.json` (index row). Prints one
#' `[seasreview] i/n id status` line per series so a caller can track progress.
#'
#' @param project `sr_project` (see [sr_load()])
#' @param ids series ids to run; default all
#' @param vintage vintage label such as `"2026-08"`; default = last observation
#'   of the first series (only possible when specs embed `x`)
#' @param history `NULL` (project default), `TRUE`/`FALSE`, or a list
#'   `list(enabled=, start=)`
#' @param finalize rebuild the index, aggregates and drift afterwards (set
#'   `FALSE` when running chunks, then call [sr_finalize()])
#' @param workers number of parallel R workers (PSOCK cluster, reused across
#'   calls). `NULL` = project setting, else `getOption("seasreview.workers")`,
#'   else all cores but one. `1` runs sequentially.
#' @param filters for SEATS series, also run a filters-only call
#'   (`seats.finite = "yes"`) to store concurrent vs symmetric filter weights,
#'   gains and time shifts (~3 s per series). `NULL` = project setting.
#' @return invisibly, the vintage label
#' @export
sr_run <- function(project, ids = NULL, vintage = NULL, history = NULL, finalize = TRUE,
                   workers = NULL, filters = NULL) {
  stopifnot(inherits(project, "sr_project"))
  specs <- sr_specs(project)
  ids <- ids %||% names(specs)
  bad <- setdiff(ids, names(specs))
  if (length(bad)) stop("unknown series ids: ", paste(bad, collapse = ", "))
  history <- resolve_history(project, history)
  filters <- isTRUE(filters %||% project$filters %||% TRUE)

  if (is.null(vintage)) {
    first <- specs[[ids[1]]][["x"]]
    if (is.null(first)) stop("sr_run(): `vintage` is required when specs take data from data(vintage)")
    vintage <- tail(ts_dates(first), 1)
  }
  data <- sr_data(project, vintage)
  vdir <- sr_vintage_dir(project, vintage)
  dir.create(file.path(vdir, "rows"), recursive = TRUE, showWarnings = FALSE)

  sr_patch_x13()
  tasks <- lapply(ids, function(id) {
    spec <- specs[[id]]
    # data(vintage) wins over a series embedded in the spec (e.g. read from a
    # .spc file), so the same spec runs on every vintage's data.
    list(id = id, spec = spec, x = data[[id]] %||% spec[["x"]], group = series_group(project, id))
  })
  n <- length(tasks)
  workers <- resolve_workers(project, workers, n)
  if (workers > 1) {
    cl <- sr_cluster(workers)
    dispatch_tasks(cl, tasks, function(i, r) progress_line(i, n, r$id, r$status),
                   vdir = vdir, vintage = vintage, method = project$method, history = history, filters = filters)
  } else {
    for (i in seq_along(tasks)) {
      r <- run_task(tasks[[i]], vdir, vintage, project$method, history, filters)
      progress_line(i, n, r$id, r$status)
    }
  }
  if (finalize) sr_finalize(project, vintage)
  invisible(vintage)
}

# Load-balanced dispatch with a progress callback per finished task (the
# parallel package's clusterApplyLB only reports when everything is done, so
# one slow series would hold back the progress bar for a whole batch).
dispatch_tasks <- function(cl, tasks, on_done, ..., fn = "run_task") {
  n <- length(tasks); p <- length(cl)
  if (!n) return(invisible(NULL))
  send <- parallel:::sendCall
  recv <- parallel:::recvOneResult
  worker_fn <- if (fn == "param_window") function(task, ...) param_window(task, task$idx) else run_task
  if (fn == "param_window") for (j in seq_along(tasks)) tasks[[j]]$idx <- j
  extra <- if (fn == "param_window") list() else list(...)
  submit <- function(node, job) send(cl[[node]], worker_fn, c(list(tasks[[job]]), extra), tag = job)
  for (i in seq_len(min(n, p))) submit(i, i)
  done <- 0
  next_job <- min(n, p) + 1
  while (done < n) {
    d <- recv(cl)
    done <- done + 1
    if (next_job <= n) { submit(d$node, next_job); next_job <- next_job + 1 }
    r <- d$value
    if (inherits(r, "try-error") || !is.list(r)) r <- list(id = tasks[[d$tag]]$id, idx = d$tag, status = "error", end = "", error = as.character(r))
    on_done(done, r)
  }
  invisible(NULL)
}

resolve_workers <- function(project, workers, n) {
  w <- workers %||% project$workers %||% getOption("seasreview.workers") %||% sr_default_workers()
  w <- suppressWarnings(as.integer(w))
  if (is.na(w) || w < 1) w <- sr_default_workers()
  max(1L, min(w, n))
}

#' Default worker count: all cores but one, at most 12
#' @export
sr_default_workers <- function() {
  max(1L, min(12L, parallel::detectCores() - 1L))
}

# A PSOCK cluster kept in the package cache so chunked runs reuse it.
sr_cluster <- function(workers) {
  cur <- .sr_cache[["cluster"]]
  if (!is.null(cur) && cur$n == workers && cluster_alive(cur$cl)) return(cur$cl)
  sr_stop_cluster()
  cl <- parallel::makeCluster(workers)
  dev_path <- getOption("seasreview.dev_path")
  parallel::clusterCall(cl, function(dev_path, timeout) {
    ok <- FALSE
    if (!is.null(dev_path) && requireNamespace("pkgload", quietly = TRUE))
      ok <- tryCatch({ pkgload::load_all(dev_path, quiet = TRUE); TRUE }, error = function(e) FALSE)
    if (!ok) suppressMessages(library(seasreview))
    options(seasreview.x13_timeout = timeout)
    seasreview::sr_patch_x13()
    TRUE
  }, dev_path, getOption("seasreview.x13_timeout", 300))
  .sr_cache[["cluster"]] <- list(cl = cl, n = workers)
  reg.finalizer(.sr_cache, function(e) sr_stop_cluster(), onexit = TRUE)
  cl
}

cluster_alive <- function(cl) {
  isTRUE(tryCatch(all(unlist(parallel::clusterCall(cl, function() TRUE))), error = function(e) FALSE))
}

#' Stop the worker cluster started by [sr_run()]
#' @export
sr_stop_cluster <- function() {
  cur <- .sr_cache[["cluster"]]
  if (!is.null(cur)) {
    try(parallel::stopCluster(cur$cl), silent = TRUE)
    rm("cluster", envir = .sr_cache)
  }
  invisible(NULL)
}

# One series, in the master or on a worker: run, write, report status.
run_task <- function(task, vdir, vintage, method, history, filters = TRUE) {
  status <- tryCatch(
    run_one(task$id, task$spec, task$x, task$group, vintage, method, history, vdir, filters),
    error = function(e) {
      b <- stub_bundle(task$id, vintage, task$group, "error", conditionMessage(e), task$spec)
      write_bundle(b, vdir)
      "error"
    }
  )
  list(id = task$id, status = status)
}

resolve_history <- function(project, history) {
  if (is.null(history)) return(project$history)
  normalize_history(history, default = project$history)
}

# Runs and writes one series; returns the status string.
run_one <- function(id, spec, x, group, vintage, method_default, history, vdir, filters = TRUE) {
  spc_error <- attr(spec, "spc_error")
  if (!is.null(spc_error)) {
    b <- stub_bundle(id, vintage, group, "spec_unsupported", spc_error, spec)
    write_bundle(b, vdir)
    return("spec_unsupported")
  }
  if (is.null(x)) {
    b <- stub_bundle(id, vintage, group, "error", "no data: spec has no `x` and data(vintage) has no entry", spec)
    write_bundle(b, vdir)
    return("error")
  }
  if (!stats::is.ts(x)) {
    b <- stub_bundle(id, vintage, group, "error", "`x` is not a ts object", spec)
    write_bundle(b, vdir)
    return("error")
  }
  method <- spec_method(spec, method_default)
  args <- build_seas_args(spec, x, method, history)
  res <- run_seas(args)
  # X-13 rejects some history estimates for some models (all ARIMA coefficients
  # fixed, no trading-day regressors, too little data). Retry with the offending
  # estimate dropped, then without history, rather than failing the series.
  hist_warn <- character()
  for (attempt in 1:3) {
    if (is.null(res$error) || !isTRUE(history$enabled)) break
    fix <- history_fallback(args, res$error)
    if (is.null(fix)) break
    args <- fix$args
    hist_warn <- c(hist_warn, fix$note)
    res <- run_seas(args)
  }
  if (length(hist_warn)) res$warnings <- c(res$warnings, hist_warn)
  if (!is.null(res$error)) {
    b <- stub_bundle(id, vintage, group, "error", res$error, spec, warnings = res$warnings)
    write_bundle(b, vdir)
    return("error")
  }
  filters_model <- NULL
  if (method == "seats" && isTRUE(filters)) {
    fres <- run_seas(build_seas_args(spec, x, method, history, filters = TRUE))
    filters_model <- fres$model
    if (!is.null(fres$error)) warns <- c(res$warnings, paste("filters run failed:", fres$error)) else warns <- res$warnings
  } else {
    warns <- res$warnings
  }
  b <- sr_extract(res$model, id, vintage = vintage, group = group, spec = spec,
                  method = method, warnings = warns, filters_model = filters_model)
  if (!is.null(b$history)) {
    # the window the history spec was asked for (NULL = X-13's full span)
    b$history$months <- if (is.null(args$history.start) || !is.null(history$start)) NULL else history$months
  }
  write_bundle(b, vdir, out = res$model$out)
  "ok"
}

stub_bundle <- function(id, vintage, group, status, error, spec, warnings = character()) {
  list(schema = 1L, id = id, vintage = vintage, run_at = now_iso(), status = status,
       error = error, group = group, spec_hash = attr(spec, "spec_hash") %||% spec_hash(spec),
       spec_call = spec_call_string(spec), warnings = arr(warnings))
}

write_bundle <- function(b, vdir, out = NULL) {
  write_json_file(b, file.path(vdir, paste0(b$id, ".json")))
  write_json_file(index_row(b), file.path(vdir, "rows", paste0(b$id, ".json")))
  if (!is.null(out)) write_text_utf8(out, file.path(vdir, paste0(b$id, ".out.html")))
  invisible(NULL)
}

spec_call_string <- function(spec) {
  s <- spec[setdiff(names(spec), "x")]
  # Data-sized arguments (user regressors, embedded series) would bury the
  # call; show a one-line description instead.
  s <- lapply(s, function(v) if (is_bulky(v)) as.name(describe_bulky(v)) else v)
  paste(deparse(as.call(c(as.name("seas"), s)), width.cutoff = 120L), collapse = "\n")
}

is_bulky <- function(v) stats::is.ts(v) || is.matrix(v) || is.data.frame(v) || (is.atomic(v) && length(v) > 24)

describe_bulky <- function(v) {
  cols <- if (is.matrix(v) || is.data.frame(v)) sprintf(", %d columns", NCOL(v)) else ""
  if (stats::is.ts(v)) {
    d <- ts_dates(v)
    return(sprintf("<ts %s to %s%s>", d[1], d[length(d)], cols))
  }
  sprintf("<%s, %d rows%s>", class(v)[1], NROW(v), cols)
}

#' Rebuild the index, aggregates and drift for a vintage
#' @param project `sr_project`
#' @param vintage vintage label
#' @export
sr_finalize <- function(project, vintage) {
  sr_index(project, vintage)
  if (length(project$aggregates)) sr_aggregate(project, vintage)
  sr_drift(project)
  cat(sprintf("[seasreview] finalized %s\n", vintage)); flush(stdout())
  invisible(vintage)
}

#' Write index.json for a vintage from the per-series row files
#' @param project `sr_project`
#' @param vintage vintage label
#' @export
sr_index <- function(project, vintage) {
  vdir <- sr_vintage_dir(project, vintage)
  files <- list.files(file.path(vdir, "rows"), pattern = "\\.json$", full.names = TRUE)
  rows <- lapply(files, function(f) jsonlite::read_json(f, simplifyVector = FALSE))
  rows <- rows[order(vapply(rows, function(r) r$id, ""))]
  # Keep list-valued fields as arrays after the read/write round trip.
  rows <- lapply(rows, function(r) {
    for (k in c("outliers", "flags", "warnings")) if (!is.null(r[[k]])) r[[k]] <- arr(unlist(r[[k]]))
    r
  })
  idx <- list(schema = 1L, vintage = vintage, run_at = now_iso(), n = length(rows), rows = rows)
  write_json_file(idx, file.path(vdir, "index.json"))
  invisible(idx)
}
