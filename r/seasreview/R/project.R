# Project definition: where specs, data and outputs live.

.sr_cache <- new.env(parent = emptyenv())

#' Define a seasreview project
#'
#' Usually the last expression of a `seasreview.R` file in the workspace root,
#' loaded with [sr_load()]. Paths are resolved relative to that file.
#'
#' @param specs path to an R file whose last expression returns a named list of
#'   [seasonal::seas()] argument lists. `x` may be omitted from a spec when
#'   `data` supplies the series.
#' @param spc_dir directory of native X-13 `.spc` files, one series each,
#'   imported with [seasonal::import.spc()]. The file name (minus extension) is
#'   the series id.
#' @param data function of one argument, `vintage`, returning a named list of
#'   `ts` objects (NSA series) keyed by series id. See [read_wide_csv()].
#' @param method default adjustment when a spec names neither `x11` nor
#'   `seats`: `"seats"` or `"x11"`.
#' @param aggregates named list; each element is either a character vector of
#'   component ids or `list(components = <ids>, spec = <seas args or NULL>)`.
#' @param history `TRUE`/`FALSE`, or `list(enabled = TRUE, months = 4, start = NULL)`.
#'   `months` limits the X-13 history spec (concurrent-vs-final revisions,
#'   coefficient paths) to the last `months` months of each series, which is
#'   what a monthly review revises; `0`, `NA` or `Inf` runs it over X-13's full
#'   default span (much slower). An explicit `start` (X-13 date such as
#'   `"2024.jan"`) overrides `months`.
#' @param out_dir output directory, relative to the project root.
#' @param groups optional named character vector mapping series id to a group
#'   label used by the extension's tree. Aggregate membership is used when no
#'   group is given.
#' @param workers parallel R workers for [sr_run()]; `NULL` = all cores but one
#'   (see [sr_default_workers()]), `1` = sequential.
#' @param filters store SEATS concurrent/symmetric filter weights, gains and
#'   time shifts (a second, filters-only X-13 call per SEATS series).
#' @return an object of class `sr_project`
#' @export
sr_project <- function(specs = NULL, spc_dir = NULL, data = NULL,
                       method = c("seats", "x11"), aggregates = list(),
                       history = TRUE, out_dir = ".seasreview", groups = NULL,
                       workers = NULL, filters = TRUE) {
  method <- match.arg(method)
  if (is.null(specs) && is.null(spc_dir)) stop("sr_project(): give `specs` and/or `spc_dir`")
  if (!is.null(data) && !is.function(data)) stop("sr_project(): `data` must be a function(vintage)")
  history <- normalize_history(history)
  aggregates <- lapply(aggregates, function(a) {
    if (is.character(a)) a <- list(components = a, spec = NULL)
    if (is.null(a$components)) stop("sr_project(): aggregate needs `components`")
    a
  })
  structure(list(
    specs = specs, spc_dir = spc_dir, data = data, method = method,
    aggregates = aggregates, history = history, out_dir = out_dir,
    groups = groups, workers = workers, filters = isTRUE(filters), root = getwd(), file = NULL
  ), class = "sr_project")
}

#' @export
print.sr_project <- function(x, ...) {
  cat("<sr_project>\n  root:   ", x$root, "\n  specs:  ", x$specs %||% "-",
      "\n  spc_dir:", x$spc_dir %||% "-", "\n  method: ", x$method,
      "\n  out_dir:", x$out_dir, "\n  aggregates:", length(x$aggregates), "\n")
  invisible(x)
}

#' Load a project file
#'
#' Evaluates `path` (default `seasreview.R`) with the working directory set to
#' its folder and caches the result keyed on the file's modification time.
#' @param path project file
#' @param refresh re-evaluate even if cached
#' @return `sr_project`
#' @export
sr_load <- function(path = "seasreview.R", refresh = FALSE) {
  path <- normalizePath(path, winslash = "/", mustWork = TRUE)
  key <- paste0("project:", path)
  mtime <- as.numeric(file.mtime(path))
  cached <- .sr_cache[[key]]
  if (!refresh && !is.null(cached) && identical(cached$mtime, mtime)) return(cached$project)
  root <- dirname(path)
  env <- new.env(parent = globalenv())
  p <- withr::with_dir(root, source(path, local = env)$value)
  if (!inherits(p, "sr_project")) stop("sr_load(): ", path, " must return seasreview::sr_project(...)")
  p$root <- root
  p$file <- path
  # Loading a new project version invalidates cached specs/data for that root.
  for (k in ls(.sr_cache)) if (startsWith(k, paste0("specs:", root)) || startsWith(k, paste0("data:", root))) rm(list = k, envir = .sr_cache)
  .sr_cache[[key]] <- list(mtime = mtime, project = p)
  p
}

sr_path <- function(project, ...) file.path(project$root, ...)
sr_out_dir <- function(project) sr_path(project, project$out_dir)
sr_vintage_dir <- function(project, vintage) file.path(sr_out_dir(project), "vintages", vintage)

#' List stored vintages, oldest first
#' @param project `sr_project`
#' @export
sr_vintages <- function(project) {
  d <- file.path(sr_out_dir(project), "vintages")
  if (!dir.exists(d)) return(character())
  v <- list.dirs(d, full.names = FALSE, recursive = FALSE)
  sort(v[file.exists(file.path(d, v, "index.json")) | dir.exists(file.path(d, v, "rows"))])
}

# ---- specs -------------------------------------------------------------------

#' Resolved specs of a project
#'
#' Named list of `seas()` argument lists, from the R specs file and/or the
#' `.spc` directory. Each element carries attributes `source` ("r"/"spc") and
#' `spec_hash`.
#' @param project `sr_project`
#' @param refresh ignore the cache
#' @export
sr_specs <- function(project, refresh = FALSE) {
  key <- paste0("specs:", project$root, ":", project$specs %||% "", ":", project$spc_dir %||% "")
  cached <- .sr_cache[[key]]
  stamp <- specs_stamp(project)
  if (!refresh && !is.null(cached) && identical(cached$stamp, stamp)) return(cached$specs)
  out <- list()
  if (!is.null(project$specs)) {
    f <- sr_path(project, project$specs)
    if (!file.exists(f)) stop("specs file not found: ", f)
    env <- new.env(parent = globalenv())
    lst <- withr::with_dir(project$root, source(f, local = env)$value)
    if (!is.list(lst) || is.null(names(lst)) || any(names(lst) == ""))
      stop("specs file must return a *named* list of seas() argument lists")
    for (id in names(lst)) {
      s <- lst[[id]]
      if (!is.list(s)) stop("spec '", id, "' is not a list")
      out[[id]] <- structure(s, source = "r", spec_hash = spec_hash(s))
    }
  }
  if (!is.null(project$spc_dir)) {
    d <- sr_path(project, project$spc_dir)
    if (!dir.exists(d)) stop("spc_dir not found: ", d)
    files <- list.files(d, pattern = "\\.spc$", ignore.case = TRUE, full.names = TRUE)
    for (f in files) {
      id <- sub("\\.spc$", "", basename(f), ignore.case = TRUE)
      s <- tryCatch(import_spc_args(f), error = function(e) structure(list(), spc_error = conditionMessage(e)))
      out[[id]] <- structure(s, source = "spc", spec_hash = spec_hash(s),
                             spc_error = attr(s, "spc_error"), spc_file = f)
    }
  }
  if (!length(out)) stop("no specs found")
  .sr_cache[[key]] <- list(stamp = stamp, specs = out)
  out
}

specs_stamp <- function(project) {
  s <- character()
  if (!is.null(project$specs)) s <- c(s, as.character(file.mtime(sr_path(project, project$specs))))
  if (!is.null(project$spc_dir)) {
    files <- list.files(sr_path(project, project$spc_dir), pattern = "\\.spc$", ignore.case = TRUE, full.names = TRUE)
    s <- c(s, files, as.character(file.mtime(files)))
  }
  paste(s, collapse = "|")
}

#' Turn a native X-13 .spc file into a seas() argument list
#'
#' Wraps [seasonal::import.spc()]; series and regressor files named in the
#' spec are read relative to the spec's directory and end up as `x` / `xreg`.
#' @param file path to a `.spc` file
#' @return named list of `seas()` arguments
#' @export
sr_spc_args <- function(file) import_spc_args(file)

# Turn a .spc file into a seas() argument list; series data referenced by the
# file are read relative to the file's directory.
import_spc_args <- function(file) {
  imp <- seasonal::import.spc(file)
  # import.spc emits unqualified calls to import.ts()/seas(): evaluate with
  # the seasonal namespace in scope.
  env <- new.env(parent = asNamespace("seasonal"))
  withr::with_dir(dirname(file), {
    for (part in c("x", "xtrans", "xreg")) if (!is.null(imp[[part]])) eval(imp[[part]], env)
    cl <- imp$seas
    args <- as.list(cl)[-1]
    lapply(args, function(a) eval(a, env))
  })
}

spec_hash <- function(spec) {
  s <- spec[setdiff(names(spec), "x")]
  digest::digest(paste(deparse(s, width.cutoff = 500L), collapse = "\n"), algo = "md5")
}

#' Series ids of a project
#' @param project `sr_project`
#' @export
sr_series_ids <- function(project) names(sr_specs(project))

# Group label for the tree: explicit groups, else first aggregate containing it.
series_group <- function(project, id) {
  if (!is.null(project$groups) && id %in% names(project$groups)) return(as.character(project$groups[[id]]))
  for (a in names(project$aggregates)) if (id %in% project$aggregates[[a]]$components) return(a)
  NA_character_
}

# ---- data --------------------------------------------------------------------

sr_data <- function(project, vintage, refresh = FALSE) {
  if (is.null(project$data)) return(list())
  key <- paste0("data:", project$root, ":", vintage)
  cached <- .sr_cache[[key]]
  if (!refresh && !is.null(cached)) return(cached)
  d <- withr::with_dir(project$root, project$data(vintage))
  if (!is.list(d) || is.null(names(d))) stop("data(vintage) must return a named list of ts objects")
  .sr_cache[[key]] <- d
  d
}

#' Read a wide CSV of series into a named list of ts
#'
#' First column holds dates (`YYYY-MM-DD`, `YYYY-MM` or `YYYY-Qn`); every other
#' column is one series. Frequency is inferred from the spacing (monthly or
#' quarterly). Leading/trailing NA rows are trimmed per series.
#' @param path CSV path
#' @export
read_wide_csv <- function(path) {
  df <- utils::read.csv(path, check.names = FALSE, stringsAsFactors = FALSE)
  if (ncol(df) < 2) stop("read_wide_csv(): need a date column plus at least one series")
  lab <- as.character(df[[1]])
  q <- regmatches(lab, regexec("^(\\d{4})-?Q([1-4])$", lab))
  if (all(lengths(q) == 3)) {
    yr <- as.integer(vapply(q, `[`, "", 2)); cyc <- as.integer(vapply(q, `[`, "", 3)); freq <- 4
  } else {
    yr <- as.integer(substr(lab, 1, 4)); mon <- as.integer(substr(lab, 6, 7))
    if (any(is.na(yr) | is.na(mon))) stop("read_wide_csv(): unparseable dates in column 1")
    step <- stats::median(diff(yr * 12 + mon))
    if (step == 3) { freq <- 4; cyc <- (mon - 1) %/% 3 + 1 } else { freq <- 12; cyc <- mon }
  }
  out <- list()
  for (nm in names(df)[-1]) {
    v <- as.numeric(df[[nm]])
    ok <- which(!is.na(v))
    if (!length(ok)) next
    rng <- ok[1]:ok[length(ok)]
    out[[nm]] <- stats::ts(v[rng], start = c(yr[rng[1]], cyc[rng[1]]), frequency = freq)
  }
  out
}

# History option as a list(enabled, months, start). Default window: 4 months.
normalize_history <- function(history, default = list(enabled = TRUE, months = 4, start = NULL)) {
  if (is.null(history)) return(default)
  if (is.logical(history)) history <- list(enabled = history)
  if (!is.list(history)) stop("`history` must be TRUE/FALSE or a list(enabled=, months=, start=)")
  out <- default
  out$enabled <- isTRUE(history$enabled)
  if ("months" %in% names(history)) out$months <- history$months
  if ("start" %in% names(history)) out$start <- history$start
  m <- out$months
  if (is.null(m) || length(m) != 1 || is.na(m) || !is.finite(m) || m <= 0) out$months <- NULL
  else out$months <- as.integer(m)
  out
}

# X-13 date string ("2026.apr") `months` months before the end of `x`.
history_start_for <- function(x, months) {
  e <- stats::end(x)
  k <- e[1] * 12 + (e[2] - 1) - months
  sprintf("%d.%s", k %/% 12, tolower(month.abb[k %% 12 + 1]))
}
