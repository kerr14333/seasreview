# Cross-vintage drift of model, outliers and diagnostics per series.

DRIFT_FIELDS <- c("status", "method", "transform", "mode", "arima", "aicc", "n_outliers", "outliers",
                  "n_reg", "m7", "q", "q2", "qs_sa_p", "peaks_seas", "peaks_td", "normality_p",
                  "hist_mean_abs_rev", "spec_hash", "end", "n", "flags")
DRIFT_CHANGE <- c("status", "method", "transform", "mode", "arima", "outliers", "spec_hash", "n_reg")
DRIFT_DELTA <- c("aicc", "m7", "q", "q2", "qs_sa_p", "hist_mean_abs_rev", "n_outliers")

#' Write drift.json: every series across every stored vintage
#'
#' For each series and vintage, the index row fields plus `changed` (which
#' categorical fields differ from the previous vintage) and `delta` (numeric
#' differences vs the previous vintage).
#' @param project `sr_project`
#' @export
sr_drift <- function(project) {
  vintages <- sr_vintages(project)
  series <- list()
  for (v in vintages) {
    f <- file.path(sr_vintage_dir(project, v), "index.json")
    if (!file.exists(f)) next
    idx <- jsonlite::read_json(f, simplifyVector = FALSE)
    for (r in idx$rows) {
      row <- r[intersect(DRIFT_FIELDS, names(r))]
      row$vintage <- v
      row$outliers <- sort(unlist(r$outliers))
      row$flags <- unlist(r$flags)
      series[[r$id]] <- c(series[[r$id]], list(row))
    }
  }
  for (id in names(series)) {
    rows <- series[[id]]
    for (i in seq_along(rows)) {
      cur <- rows[[i]]; prev <- if (i > 1) rows[[i - 1]] else NULL
      changed <- list(); delta <- list()
      if (!is.null(prev)) {
        for (k in DRIFT_CHANGE) changed[[k]] <- !identical(norm_val(cur[[k]]), norm_val(prev[[k]]))
        for (k in DRIFT_DELTA) {
          a <- cur[[k]]; b <- prev[[k]]
          delta[[k]] <- if (is.numeric(a) && is.numeric(b)) num(a - b) else NA_real_
        }
        changed$outliers_added <- arr(setdiff(cur$outliers, prev$outliers))
        changed$outliers_removed <- arr(setdiff(prev$outliers, cur$outliers))
        changed$any <- any(unlist(changed[DRIFT_CHANGE]))
      }
      cur$outliers <- arr(cur$outliers); cur$flags <- arr(cur$flags)
      cur$changed <- if (length(changed)) changed else NULL
      cur$delta <- if (length(delta)) delta else NULL
      rows[[i]] <- cur
    }
    series[[id]] <- rows
  }
  drift <- list(schema = 1L, generated_at = now_iso(), vintages = arr(vintages), series = series)
  write_json_file(drift, file.path(sr_out_dir(project), "drift.json"))
  invisible(drift)
}

norm_val <- function(v) {
  if (is.null(v)) return("")
  if (is.list(v)) v <- unlist(v)
  paste(as.character(v), collapse = "|")
}
