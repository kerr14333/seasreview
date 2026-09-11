# A guarded X-13 launcher. seasonal runs the binary with shell(intern = TRUE),
# which inherits stdin and has no time limit; with several workers running
# X-13 at once we saw processes block forever. This replacement gives X-13 an
# empty stdin and kills it after `timeout` seconds, turning a hang into an
# ordinary error for that series.

#' Patch seasonal's X-13 launcher with a timeout
#'
#' Called automatically by [sr_run()] in the master and on every worker.
#' Idempotent. Set `options(seasreview.x13_timeout = 0)` to leave `seasonal`
#' untouched.
#' @param timeout seconds before a running X-13 process is killed
#' @export
sr_patch_x13 <- function(timeout = getOption("seasreview.x13_timeout", 300)) {
  if (!is.numeric(timeout) || timeout <= 0) return(invisible(FALSE))
  ns <- asNamespace("seasonal")
  cur <- get("x13_run", ns)
  if (isTRUE(attr(cur, "seasreview_patched"))) return(invisible(TRUE))
  guarded <- function(file, out, meta = FALSE) {
    x13_path <- get_x13_path()
    flags <- if (out) "-s" else c("-n", "-s")
    m_flag <- if (meta) "-m" else character()
    limit <- getOption("seasreview.x13_timeout", 300)
    if (.Platform$OS.type == "windows") {
      exe <- if (getOption("htmlmode") == 1) "x13ashtml.exe" else "x13as.exe"
      x13.bin <- normalizePath(file.path(x13_path, exe))
    } else {
      fl <- list.files(x13_path)
      x13.bin <- if (getOption("htmlmode") == 1) file.path(x13_path, fl[grepl("^x13ashtml$", fl, ignore.case = TRUE)]) else file.path(x13_path, "x13as")
    }
    owd <- getwd()
    on.exit(setwd(owd))
    setwd(dirname(file))
    msg <- suppressWarnings(system2(x13.bin, c(m_flag, shQuote(file), flags), stdout = TRUE, stderr = FALSE,
                                    input = "", timeout = limit))
    status <- attr(msg, "status")
    if (!is.null(status) && status == 124) stop("X-13 timed out after ", limit, " s (seasreview.x13_timeout)", call. = FALSE)
    if (inherits(msg, "character") && any(grepl("ERROR", msg))) {
      if (file.exists(paste0(file, ".err")) && any(grepl("iofile_err", msg))) {
        drop_x13messages(read_err(file))
      } else {
        drop_x13messages(detect_error(msg, htmlmode = 0))
      }
    }
    if (!is.null(status) && status > 0) {
      stop("X-13 has returned a non-zero exit status, which means that the current spec file cannot be processed for an unknown reason.", call. = FALSE)
    }
    invisible(TRUE)
  }
  environment(guarded) <- ns
  attr(guarded, "seasreview_patched") <- TRUE
  utils::assignInNamespace("x13_run", guarded, ns = "seasonal")
  invisible(TRUE)
}
