#' Export a seas object already in the console
#'
#' Writes the same bundle files [sr_run()] would, so an ad-hoc model can be
#' reviewed in the extension next to the batch results.
#'
#' @param m a `seas` object
#' @param id series id
#' @param project `sr_project`; default loads `seasreview.R` in the working dir
#' @param vintage vintage label; default = last observation of `m$x`
#' @param finalize rebuild index/aggregates/drift afterwards
#' @export
sr_push <- function(m, id, project = sr_load(), vintage = NULL, finalize = TRUE) {
  stopifnot(inherits(m, "seas"))
  vintage <- vintage %||% tail(ts_dates(m$x), 1)
  vdir <- sr_vintage_dir(project, vintage)
  dir.create(file.path(vdir, "rows"), recursive = TRUE, showWarnings = FALSE)
  spec <- as.list(m$call)[-1]
  spec <- spec[setdiff(names(spec), "x")]
  b <- sr_extract(m, id, vintage = vintage, group = series_group(project, id), spec = spec)
  write_bundle(b, vdir, out = m$out)
  progress_line(1, 1, id, "ok")
  if (finalize) sr_finalize(project, vintage)
  invisible(vintage)
}
