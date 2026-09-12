import * as vscode from 'vscode';
import type { PositronApi } from '@posit-dev/positron';

export interface PingInfo {
  ok: boolean;
  version: string;
  seasonal: string;
  x13: boolean;
  x13path: string;
  r: string;
  wd: string;
}

export interface DescribeInfo {
  root: string;
  out_dir: string;
  method: string;
  history: boolean;
  /** Project's history window in months (null = X-13's full span). */
  history_months: number | null;
  ids: string[];
  groups: (string | null)[];
  spec_errors: string[];
  aggregates: Record<string, string[]>;
  vintages: string[];
  has_data_fn: boolean;
  workers: number;
  cores: number;
}

export interface ProgressEvent {
  i: number;
  n: number;
  id: string;
  status: string;
}

/** History spec choice for a run: on/off and the window in months (0 = X-13's full span). */
export interface HistoryChoice {
  enabled: boolean;
  months?: number;
}

/** R literal for sr_run(history = ...). */
export function rHistory(h: HistoryChoice | undefined): string {
  if (h === undefined) return 'NULL';
  if (!h.enabled) return 'FALSE';
  if (h.months === undefined) return 'TRUE';
  return `list(enabled = TRUE, months = ${Math.max(0, Math.floor(h.months))})`;
}

export interface RunOptions {
  projectFile: string;
  ids: string[];
  vintage: string;
  history?: HistoryChoice;
  /** Parallel R workers; undefined = the project's / R's default. */
  workers?: number;
  chunkSize: number;
  token: vscode.CancellationToken;
  onProgress: (e: ProgressEvent, done: number, total: number) => void;
}

const PROGRESS_RE = /\[seasreview\] (\d+)\/(\d+) (\S+) (\S+)/g;

/** R string literal with forward slashes, safe for Windows paths. */
export function rString(s: string): string {
  return JSON.stringify(s.replace(/\\/g, '/'));
}

export function rCharVec(xs: string[]): string {
  return `c(${xs.map(rString).join(', ')})`;
}

/** Parse every `[seasreview] i/n id status` line in a chunk of console text. */
export function parseProgress(text: string): ProgressEvent[] {
  const out: ProgressEvent[] = [];
  PROGRESS_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PROGRESS_RE.exec(text)) !== null) {
    out.push({ i: Number(m[1]), n: Number(m[2]), id: m[3], status: m[4] });
  }
  return out;
}

/** Last line of `text` that parses as a JSON object. */
export function lastJsonLine<T>(text: string): T | undefined {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{'));
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(lines[i]) as T;
    } catch {
      /* keep looking */
    }
  }
  return undefined;
}

/** Readable text for whatever a runtime API rejects with. */
export function describeError(e: unknown): string {
  if (e instanceof Error) return stripAnsi(e.message);
  if (e && typeof e === 'object') {
    const o = e as Record<string, unknown>;
    const msg = [o.message, o.evalue].filter((x): x is string => typeof x === 'string' && x.length > 0).join(': ');
    if (msg) return stripAnsi(msg);
    try {
      return stripAnsi(JSON.stringify(e));
    } catch {
      return String(e);
    }
  }
  return String(e);
}

/** Remove ANSI colour codes and OSC hyperlinks that R's error formatting adds. */
export function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\]8;[^]*/g, '').replace(/\[[0-9;]*[A-Za-z]/g, '');
}

export function chunk<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += Math.max(1, size)) out.push(xs.slice(i, i + Math.max(1, size)));
  return out;
}

/** CRAN packages the bundled R package needs (x13binary brings the X-13 binary). */
export const R_DEPENDENCIES = ['seasonal', 'x13binary', 'jsonlite', 'digest', 'withr'];

/**
 * Drives the user's Positron R console. Long work is split into chunks so the
 * console is free between them; small queries run silently.
 */
export class RBridge {
  private running = false;

  constructor(
    private readonly api: PositronApi,
    private readonly log: vscode.OutputChannel,
  ) {}

  get isRunning(): boolean {
    return this.running;
  }

  /** What the acquired API object exposes (for diagnostics). */
  apiShape(): Record<string, unknown> {
    const a = this.api as unknown as Record<string, unknown>;
    return {
      keys: Object.keys(a).slice(0, 40),
      runtimeKeys: a.runtime && typeof a.runtime === 'object' ? Object.keys(a.runtime as object) : null,
      hasModeEnum: !!a.RuntimeCodeExecutionMode,
      hasErrEnum: !!a.RuntimeErrorBehavior,
    };
  }

  /**
   * Wait until Positron has registered an R runtime (interpreter discovery is
   * asynchronous after startup). Resolves false on timeout.
   */
  async waitForR(timeoutMs = 60000): Promise<boolean> {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      try {
        if (await this.api.runtime.getPreferredRuntime('r')) return true;
      } catch {
        /* not registered yet */
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
  }

  /** Run `code` silently and return everything it printed. */
  async evalOutput(code: string): Promise<string> {
    this.log.appendLine(`[eval] ${code}`);
    try {
      const res = await this.api.runtime.evaluateCode('r', code);
      const text = [res?.output ?? '', typeof res?.result === 'string' ? res.result : ''].join('\n');
      this.log.appendLine(`[eval:out] ${text.trim().slice(0, 500)}`);
      return text;
    } catch (e) {
      this.log.appendLine(`[eval] evaluateCode failed (${String(e)}); falling back to silent executeCode`);
    }
    let buf = '';
    await this.execute(code, this.api.RuntimeCodeExecutionMode.Silent, {
      onOutput: (m) => (buf += m),
      onError: (m) => (buf += m),
    });
    return buf;
  }

  async evalJson<T>(code: string): Promise<T> {
    const text = await this.evalOutput(code);
    const parsed = lastJsonLine<T>(text);
    if (!parsed) throw new Error(`R returned no JSON for: ${code}\n${text.slice(0, 400)}`);
    return parsed;
  }

  ping(): Promise<PingInfo> {
    return this.evalJson<PingInfo>('seasreview::sr_ping()');
  }

  describe(projectFile: string): Promise<DescribeInfo> {
    return this.evalJson<DescribeInfo>(`seasreview::sr_describe(${rString(projectFile)})`);
  }

  async isPackageInstalled(): Promise<boolean> {
    const text = await this.evalOutput('cat(requireNamespace("seasreview", quietly = TRUE), "\\n")');
    return /TRUE/.test(text);
  }

  /** Installed version of the R package, or '' when it is not installed. */
  async packageVersion(): Promise<string> {
    const text = await this.evalOutput(
      'cat(tryCatch(as.character(utils::packageVersion("seasreview")), error = function(e) ""), "\\n")',
    );
    const m = /(\d+(?:\.\d+)+)/.exec(stripAnsi(text));
    return m ? m[1] : '';
  }

  /**
   * Install the bundled R package from `pkgDir` (visible in the console):
   * missing CRAN dependencies first, then the package itself from source.
   */
  installPackage(pkgDir: string): Promise<void> {
    const code = [
      'local({',
      `  deps <- ${rCharVec(R_DEPENDENCIES)}`,
      '  missing <- deps[!vapply(deps, requireNamespace, logical(1), quietly = TRUE)]',
      '  if (length(missing)) utils::install.packages(missing)',
      '  if ("seasreview" %in% loadedNamespaces()) try(unloadNamespace("seasreview"), silent = TRUE)',
      `  utils::install.packages(${rString(pkgDir)}, repos = NULL, type = "source")`,
      '  cat("[seasreview] installed", as.character(utils::packageVersion("seasreview")), "\\n")',
      '})',
    ].join('\n');
    return this.execute(code, this.api.RuntimeCodeExecutionMode.Transient, {});
  }

  /** Run a vintage in chunks, then finalize. Returns the number of series run. */
  async runVintage(opts: RunOptions): Promise<number> {
    if (this.running) throw new Error('A seasreview run is already in progress');
    this.running = true;
    const total = opts.ids.length;
    let done = 0;
    const handle = (m: string) => {
      for (const e of parseProgress(m)) {
        // Aggregate lines ("aggregate:total") come from finalize, not the series count.
        if (!e.id.startsWith('aggregate:')) done += 1;
        opts.onProgress(e, done, total);
      }
    };
    const observer = {
      onOutput: handle,
      onError: (m: string) => {
        handle(m);
        this.log.appendLine(`[stderr] ${m.trim()}`);
      },
    };
    const load = `seasreview::sr_load(${rString(opts.projectFile)})`;
    const hist = rHistory(opts.history);
    const workers = opts.workers && opts.workers > 0 ? String(Math.floor(opts.workers)) : 'NULL';
    try {
      for (const ids of chunk(opts.ids, opts.chunkSize)) {
        if (opts.token.isCancellationRequested) break;
        const code =
          `seasreview::sr_run(${load}, ids = ${rCharVec(ids)}, vintage = ${rString(opts.vintage)}, ` +
          `history = ${hist}, finalize = FALSE, workers = ${workers})`;
        await this.execute(code, this.api.RuntimeCodeExecutionMode.Transient, observer);
      }
      const fin = `seasreview::sr_finalize(${load}, ${rString(opts.vintage)})`;
      await this.execute(fin, this.api.RuntimeCodeExecutionMode.Transient, observer);
    } finally {
      this.running = false;
    }
    return done;
  }

  /** Run one visible console call, reporting `[seasreview] i/n ...` progress lines. */
  async runCode(code: string, onProgress?: (e: ProgressEvent, done: number, total: number) => void): Promise<void> {
    if (this.running) throw new Error('A seasreview run is already in progress');
    this.running = true;
    let done = 0;
    const handle = (m: string) => {
      for (const e of parseProgress(m)) {
        done += 1;
        onProgress?.(e, done, e.n);
      }
    };
    try {
      await this.execute(code, this.api.RuntimeCodeExecutionMode.Transient, {
        onOutput: handle,
        onError: (m) => {
          handle(m);
          this.log.appendLine(`[stderr] ${m.trim()}`);
        },
      });
    } finally {
      this.running = false;
    }
  }

  /** Interrupt the foreground R session (used when the user cancels mid-chunk). */
  async interrupt(): Promise<void> {
    const s = await this.api.runtime.getForegroundSession();
    if (s) await this.api.runtime.interruptSession(s.metadata.sessionId);
  }

  private execute(
    code: string,
    mode: unknown,
    observer: { onOutput?: (m: string) => void; onError?: (m: string) => void },
  ): Promise<void> {
    this.log.appendLine(`[exec] ${code}`);
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const fail = (e: unknown) => {
        if (!settled) {
          settled = true;
          reject(e instanceof Error ? e : new Error(describeError(e)));
        }
      };
      const fullObserver = {
        ...observer,
        onFailed: (e: unknown) => {
          this.log.appendLine(`[exec:failed] ${describeError(e)}`);
          fail(e);
        },
        onFinished: finish,
      };
      this.api.runtime
        .executeCode(
          'r',
          code,
          false,
          false,
          mode as never,
          this.api.RuntimeErrorBehavior.Continue,
          fullObserver as never,
        )
        .then(finish, fail);
    });
  }
}
