#' Health check for the extension
#'
#' Prints one JSON line with the package and seasonal versions and whether the
#' X-13 binary is usable. The extension parses the printed output.
#' @export
sr_ping <- function() {
  x13 <- tryCatch({
    utils::capture.output(suppressMessages(seasonal::checkX13(fail = TRUE, fullcheck = FALSE)))
    TRUE
  }, error = function(e) FALSE)
  x13path <- tryCatch(Sys.getenv("X13_PATH", unset = ""), error = function(e) "")
  if (!nzchar(x13path) && requireNamespace("x13binary", quietly = TRUE))
    x13path <- tryCatch(x13binary::x13path(), error = function(e) "")
  cat(jsonlite::toJSON(list(
    ok = TRUE,
    version = as.character(utils::packageVersion("seasreview")),
    seasonal = as.character(utils::packageVersion("seasonal")),
    x13 = x13,
    x13path = x13path,
    r = R.version.string,
    wd = normalizePath(getwd(), winslash = "/")
  ), auto_unbox = TRUE), "\n")
  invisible(NULL)
}

#' Print project facts as one JSON line (for the extension)
#' @param path project file
#' @export
sr_describe <- function(path = "seasreview.R") {
  p <- sr_load(path)
  specs <- sr_specs(p)
  cat(jsonlite::toJSON(list(
    root = p$root,
    out_dir = normalizePath(sr_out_dir(p), winslash = "/", mustWork = FALSE),
    method = p$method,
    history = p$history$enabled,
    history_months = p$history$months,
    ids = I(names(specs)),
    groups = I(vapply(names(specs), function(id) series_group(p, id), "")),
    spec_errors = I(names(specs)[vapply(specs, function(s) !is.null(attr(s, "spc_error")), TRUE)]),
    aggregates = lapply(p$aggregates, function(a) I(a$components)),
    vintages = I(sr_vintages(p)),
    has_data_fn = !is.null(p$data),
    workers = resolve_workers(p, NULL, .Machine$integer.max),
    cores = parallel::detectCores()
  ), auto_unbox = TRUE, null = "null"), "\n")
  invisible(NULL)
}
