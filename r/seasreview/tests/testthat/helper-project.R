# Workers load the package under test from source when it is not installed.
options(seasreview.dev_path = normalizePath(testthat::test_path("..", ".."), mustWork = FALSE))
options(seasreview.workers = 1)   # tests run sequentially unless they ask otherwise

# A throwaway project in a temp dir with specs that embed their data.
make_temp_project <- function(specs_text, aggregates = "list()", method = "seats", history = "FALSE", data_fn = "NULL") {
  root <- tempfile("srproj")
  dir.create(root)
  writeLines(specs_text, file.path(root, "specs.R"))
  writeLines(sprintf(
    "seasreview::sr_project(specs = 'specs.R', method = '%s', aggregates = %s, history = %s, data = %s)",
    method, aggregates, history, data_fn), file.path(root, "seasreview.R"))
  sr_load(file.path(root, "seasreview.R"))
}

read_bundle_file <- function(project, vintage, id, sub = NULL) {
  f <- file.path(project$root, project$out_dir, "vintages", vintage, if (is.null(sub)) "" else sub, paste0(id, ".json"))
  jsonlite::read_json(f, simplifyVector = TRUE)
}
