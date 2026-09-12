import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import type { Aggregate, Bundle, Drift, DriftRow, ParamHistory, VintageCoef, VintageIndex, VintageSeriesItem } from '../shared/types';

const PROJECT_FILE = 'seasreview.R';

/**
 * Reads what the R package wrote under `<root>/.seasreview`. Files are small
 * (index ~ KB, bundle ~ 50-300 KB) so synchronous reads are fine.
 */
export class Store implements vscode.Disposable {
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChange = this._onDidChange.event;
  private watcher: vscode.FileSystemWatcher | undefined;
  private debounce: NodeJS.Timeout | undefined;
  private _projectFile: string | undefined;
  outDirName = '.seasreview';

  constructor(private readonly context: vscode.ExtensionContext) {
    const remembered = context.workspaceState.get<string>('seasreview.projectFile');
    this.setProjectFile(remembered && fs.existsSync(remembered) ? remembered : this.discoverProjectFile());
  }

  dispose(): void {
    this.watcher?.dispose();
    this._onDidChange.dispose();
  }

  get projectFile(): string | undefined {
    return this._projectFile;
  }

  get root(): string | undefined {
    return this._projectFile ? path.dirname(this._projectFile) : undefined;
  }

  get outDir(): string | undefined {
    return this.root ? path.join(this.root, this.outDirName) : undefined;
  }

  setProjectFile(file: string | undefined): void {
    this._projectFile = file;
    void this.context.workspaceState.update('seasreview.projectFile', file);
    this.watcher?.dispose();
    this.watcher = undefined;
    if (file) {
      const pattern = new vscode.RelativePattern(path.dirname(file), `${this.outDirName}/**/*.json`);
      this.watcher = vscode.workspace.createFileSystemWatcher(pattern);
      const fire = (uri: vscode.Uri) => {
        const base = path.basename(uri.fsPath);
        if (base !== 'index.json' && base !== 'drift.json' && !uri.fsPath.includes(`${path.sep}aggregates${path.sep}`) && !uri.fsPath.includes(`${path.sep}params${path.sep}`)) return;
        if (this.debounce) clearTimeout(this.debounce);
        this.debounce = setTimeout(() => this._onDidChange.fire(), 400);
      };
      this.watcher.onDidChange(fire);
      this.watcher.onDidCreate(fire);
      this.watcher.onDidDelete(fire);
    }
    this._onDidChange.fire();
  }

  /** First workspace folder containing seasreview.R (top level or one level down). */
  discoverProjectFile(): string | undefined {
    const configured = vscode.workspace.getConfiguration('seasreview').get<string>('projectFile');
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      const base = folder.uri.fsPath;
      if (configured) {
        const p = path.isAbsolute(configured) ? configured : path.join(base, configured);
        if (fs.existsSync(p)) return p;
      }
      const top = path.join(base, PROJECT_FILE);
      if (fs.existsSync(top)) return top;
      try {
        for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
          if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
          const nested = path.join(base, entry.name, PROJECT_FILE);
          if (fs.existsSync(nested)) return nested;
        }
      } catch {
        /* unreadable folder */
      }
    }
    return undefined;
  }

  // ---- reads -----------------------------------------------------------------

  vintageDir(vintage: string): string {
    return path.join(this.outDir ?? '', 'vintages', vintage);
  }

  listVintages(): string[] {
    const dir = this.outDir ? path.join(this.outDir, 'vintages') : undefined;
    if (!dir || !fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'index.json')))
      .map((d) => d.name)
      .sort();
  }

  latestVintage(): string | undefined {
    const v = this.listVintages();
    return v[v.length - 1];
  }

  previousVintage(vintage: string): string | null {
    const v = this.listVintages().filter((x) => x < vintage);
    return v.length ? v[v.length - 1] : null;
  }

  readIndex(vintage: string): VintageIndex | undefined {
    return this.readJson<VintageIndex>(path.join(this.vintageDir(vintage), 'index.json'));
  }

  readBundle(vintage: string, id: string, sub?: string): Bundle | undefined {
    return this.readJson<Bundle>(path.join(this.vintageDir(vintage), sub ?? '', `${id}.json`));
  }

  listAggregates(vintage: string): string[] {
    const dir = path.join(this.vintageDir(vintage), 'aggregates');
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json') && !f.endsWith('.direct.json'))
      .map((f) => f.slice(0, -5))
      .sort();
  }

  readAggregate(vintage: string, id: string): Aggregate | undefined {
    return this.readJson<Aggregate>(path.join(this.vintageDir(vintage), 'aggregates', `${id}.json`));
  }

  readDrift(): Drift | undefined {
    return this.outDir ? this.readJson<Drift>(path.join(this.outDir, 'drift.json')) : undefined;
  }

  driftRowsFor(id: string): DriftRow[] {
    return this.readDrift()?.series[id] ?? [];
  }

  /** Drift rows of every series for one vintage, keyed by id. */
  driftForVintage(vintage: string): Record<string, DriftRow> | null {
    const d = this.readDrift();
    if (!d) return null;
    const out: Record<string, DriftRow> = {};
    for (const [id, rows] of Object.entries(d.series)) {
      const r = rows.find((x) => x.vintage === vintage);
      if (r) out[id] = r;
    }
    return out;
  }

  readParams(vintage: string, id: string): ParamHistory | undefined {
    return this.readJson<ParamHistory>(path.join(this.vintageDir(vintage), 'params', `${id}.json`));
  }

  /** Full-sample coefficients of one series in every stored vintage. */
  vintageCoefs(id: string): VintageCoef[] {
    const out: VintageCoef[] = [];
    for (const v of this.listVintages()) {
      const b = this.readBundle(v, id);
      if (!b || b.status !== 'ok') continue;
      const coef: VintageCoef['coef'] = {};
      for (const c of b.model.coef) coef[c.name] = { est: c.est, se: c.se };
      out.push({ vintage: v, arima: b.model.arima, end: b.dates[b.dates.length - 1], coef });
    }
    return out;
  }

  outputHtmlPath(vintage: string, id: string, sub?: string): string {
    return path.join(this.vintageDir(vintage), sub ?? '', `${id}.out.html`);
  }

  readOutputHtml(vintage: string, id: string, sub?: string): string | undefined {
    const p = this.outputHtmlPath(vintage, id, sub);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : undefined;
  }

  /** Compact SA/seasonal/trend for one series across all vintages. */
  vintageSeries(id: string): VintageSeriesItem[] {
    const out: VintageSeriesItem[] = [];
    for (const v of this.listVintages()) {
      const b = this.readBundle(v, id);
      if (!b || b.status !== 'ok') continue;
      out.push({
        vintage: v,
        dates: b.dates,
        sa: b.series.sa,
        seasonal: b.series.seasonal,
        trend: b.series.trend,
        arima: b.model.arima,
      });
    }
    return out;
  }

  private readJson<T>(file: string): T | undefined {
    try {
      if (!fs.existsSync(file)) return undefined;
      return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
    } catch (e) {
      console.warn(`seasreview: could not read ${file}: ${String(e)}`);
      return undefined;
    }
  }
}
