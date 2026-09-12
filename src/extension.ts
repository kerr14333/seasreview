import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { positronApi, requirePositron } from './positronApi';
import { RBridge, rString, type DescribeInfo } from './rbridge';
import { Store } from './store';
import { SeasTree, type Node } from './tree';
import { Panels } from './panels';
import { runSelfTest } from './selftest';
import type { SeriesTab } from '../shared/types';

let bridge: RBridge | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel('Seasonal Review');
  const store = new Store(context);
  const api = positronApi();
  if (api) bridge = new RBridge(api, log);
  log.appendLine(api ? 'Positron API acquired.' : 'Positron API not available: read-only mode.');

  const tree = new SeasTree(store);
  const treeView = vscode.window.createTreeView('seasreview.tree', { treeDataProvider: tree, showCollapseAll: true });
  const panels = new Panels(
    context,
    store,
    (vintage, id) => void runSeries(store, vintage, [id]),
    (msg) => void runParams(store, panels, msg),
  );
  context.subscriptions.push(log, store, treeView, panels);

  void vscode.commands.executeCommand('setContext', 'seasreview.hasProject', !!store.projectFile);
  store.onDidChange(() => void vscode.commands.executeCommand('setContext', 'seasreview.hasProject', !!store.projectFile));

  const cmd = (name: string, fn: (...args: unknown[]) => unknown) =>
    context.subscriptions.push(vscode.commands.registerCommand(name, fn));

  cmd('seasreview.openProject', async () => {
    const picked = await pickProjectFile();
    if (picked) {
      store.setProjectFile(picked);
      void vscode.window.showInformationMessage(`Seasonal Review project: ${picked}`);
    }
  });
  cmd('seasreview.openProjectFile', async () => {
    if (!store.projectFile) return vscode.commands.executeCommand('seasreview.openProject');
    await vscode.window.showTextDocument(vscode.Uri.file(store.projectFile));
  });
  cmd('seasreview.refresh', () => tree.refresh());
  cmd('seasreview.openSummary', (vintage?: unknown) =>
    panels.openSummary(typeof vintage === 'string' ? vintage : nodeVintage(vintage)),
  );
  cmd('seasreview.openSeries', (a?: unknown, b?: unknown, c?: unknown) => {
    const target = seriesTarget(a, b);
    if (target) panels.openSeries(target.vintage, target.id, typeof c === 'string' ? (c as SeriesTab) : undefined);
  });
  cmd('seasreview.openOutput', (a?: unknown, b?: unknown) => {
    const target = seriesTarget(a, b);
    if (target) panels.openSeries(target.vintage, target.id, 'output');
  });
  cmd('seasreview.openAggregate', (a?: unknown, b?: unknown) => {
    if (typeof a === 'string' && typeof b === 'string') panels.openAggregate(a, b);
    else if (isNode(a) && a.kind === 'aggregate') panels.openAggregate(a.vintage, a.id);
  });
  cmd('seasreview.runVintage', () => runVintage(store));
  cmd('seasreview.runSelected', (a?: unknown) => {
    const target = isNode(a) && a.kind === 'series' ? a : undefined;
    return runSeries(store, target?.vintage, target ? [target.id] : undefined);
  });
  cmd('seasreview.ping', async () => {
    const b = bridge ?? (requirePositron() && bridge);
    if (!b) return;
    try {
      const p = await b.ping();
      void vscode.window.showInformationMessage(
        `seasreview ${p.version} · seasonal ${p.seasonal} · X-13 ${p.x13 ? 'OK' : 'MISSING'} · ${p.r}`,
      );
    } catch (e) {
      void vscode.window.showErrorMessage(`seasreview R package not reachable: ${String(e)}. Run "Seasonal Review: Install R package".`);
    }
  });
  cmd('seasreview.installRPackage', async () => {
    const b = bridge ?? (requirePositron() && bridge);
    if (!b) return;
    const pkgDir = path.join(context.extensionPath, 'r', 'seasreview');
    if (!fs.existsSync(pkgDir)) {
      void vscode.window.showErrorMessage(`Bundled R package not found at ${pkgDir}`);
      return;
    }
    await b.installPackage(pkgDir);
    void vscode.window.showInformationMessage('Installing seasreview in the R console. Run "Seasonal Review: Ping R" to verify.');
  });
  cmd('seasreview.deleteVintage', async (a?: unknown) => {
    const v = nodeVintage(a);
    if (!v || !store.outDir) return;
    const ok = await vscode.window.showWarningMessage(`Delete stored vintage ${v}?`, { modal: true }, 'Delete');
    if (ok !== 'Delete') return;
    fs.rmSync(path.join(store.outDir, 'vintages', v), { recursive: true, force: true });
    if (bridge && store.projectFile) {
      await bridge.evalOutput(`seasreview::sr_drift(seasreview::sr_load(${JSON.stringify(store.projectFile.replace(/\\/g, '/'))}))`).catch(() => undefined);
    }
    tree.refresh();
  });

  if (!store.projectFile) {
    log.appendLine('No seasreview.R found in the workspace.');
  }

  const selftest =
    process.env.SEASREVIEW_SELFTEST || vscode.workspace.getConfiguration('seasreview').get<string>('selfTestLog') || '';
  if (selftest) {
    log.appendLine(`Self-test requested, logging to ${selftest}`);
    setTimeout(() => void runSelfTest(selftest, bridge, store, panels), 3000);
  }
}

export function deactivate(): void {
  bridge = undefined;
}

// ---- helpers -----------------------------------------------------------------

function isNode(x: unknown): x is Node {
  return !!x && typeof x === 'object' && 'kind' in (x as object);
}

function nodeVintage(x: unknown): string | undefined {
  return isNode(x) ? x.vintage : undefined;
}

function seriesTarget(a: unknown, b: unknown): { vintage: string; id: string } | undefined {
  if (typeof a === 'string' && typeof b === 'string') return { vintage: a, id: b };
  if (isNode(a) && a.kind === 'series') return { vintage: a.vintage, id: a.id };
  return undefined;
}

async function pickProjectFile(): Promise<string | undefined> {
  const found = await vscode.workspace.findFiles('**/seasreview.R', '**/node_modules/**', 20);
  const items: vscode.QuickPickItem[] = found.map((u) => ({ label: vscode.workspace.asRelativePath(u), detail: u.fsPath }));
  items.push({ label: '$(folder-opened) Browse…', detail: '' });
  const pick = await vscode.window.showQuickPick(items, { placeHolder: 'Choose the seasreview.R project file' });
  if (!pick) return undefined;
  if (pick.detail) return pick.detail;
  const uri = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { 'R project file': ['R', 'r'] } });
  return uri?.[0]?.fsPath;
}

async function describeOrExplain(store: Store): Promise<DescribeInfo | undefined> {
  const b = bridge ?? (requirePositron() && bridge);
  if (!b) return undefined;
  if (!store.projectFile) {
    void vscode.window.showErrorMessage('Seasonal Review: no seasreview.R project. Use "Seasonal Review: Open Project".');
    return undefined;
  }
  if (b.isRunning) {
    void vscode.window.showWarningMessage('Seasonal Review: a run is already in progress.');
    return undefined;
  }
  try {
    if (!(await b.waitForR(30000))) {
      void vscode.window.showErrorMessage('Seasonal Review: no R interpreter is registered in Positron yet.');
      return undefined;
    }
    return await b.describe(store.projectFile);
  } catch (e) {
    const choice = await vscode.window.showErrorMessage(
      `Could not load the project in R: ${String(e).slice(0, 300)}`,
      'Install R package',
      'Show log',
    );
    if (choice === 'Install R package') void vscode.commands.executeCommand('seasreview.installRPackage');
    return undefined;
  }
}

function nextVintageGuess(vintages: string[]): string {
  const last = vintages[vintages.length - 1];
  const m = last ? /^(\d{4})-(\d{2})$/.exec(last) : null;
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]) + 1;
    return mo > 12 ? `${y + 1}-01` : `${y}-${String(mo).padStart(2, '0')}`;
  }
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function askVintage(info: DescribeInfo, preset?: string): Promise<string | undefined> {
  const existing = [...info.vintages].reverse();
  const guess = preset ?? nextVintageGuess(info.vintages);
  const items: vscode.QuickPickItem[] = [
    { label: guess, description: preset ? 'selected vintage' : 'new vintage (next month)' },
    ...existing.filter((v) => v !== guess).map((v) => ({ label: v, description: 'existing vintage (overwrite)' })),
    { label: '$(edit) Other…', description: 'type a vintage label' },
  ];
  const pick = await vscode.window.showQuickPick(items, { placeHolder: 'Vintage label (usually the last data month, YYYY-MM)' });
  if (!pick) return undefined;
  if (pick.label.startsWith('$(edit)')) {
    return vscode.window.showInputBox({ prompt: 'Vintage label', value: guess, validateInput: (v) => (/^[\w.-]+$/.test(v) ? null : 'letters, digits, - _ . only') });
  }
  return pick.label;
}

async function askHistory(info: DescribeInfo): Promise<boolean | undefined> {
  const pick = await vscode.window.showQuickPick(
    [
      { label: info.history ? '$(check) History on' : 'History on', description: 'X-13 history spec (concurrent vs final revisions); ~2-3x slower', value: true },
      { label: info.history ? 'History off' : '$(check) History off', description: 'plain run', value: false },
    ],
    { placeHolder: 'Run the history spec?' },
  );
  return pick?.value;
}

async function runVintage(store: Store): Promise<void> {
  const info = await describeOrExplain(store);
  if (!info) return;
  const vintage = await askVintage(info);
  if (!vintage) return;
  const history = await askHistory(info);
  if (history === undefined) return;
  await execute(store, info, info.ids, vintage, history);
}

async function runSeries(store: Store, vintage?: string, ids?: string[]): Promise<void> {
  const info = await describeOrExplain(store);
  if (!info) return;
  let chosen = ids;
  if (!chosen) {
    const picks = await vscode.window.showQuickPick(
      info.ids.map((id) => ({ label: id, description: info.groups[info.ids.indexOf(id)] ?? undefined })),
      { canPickMany: true, placeHolder: 'Series to run' },
    );
    if (!picks || !picks.length) return;
    chosen = picks.map((p) => p.label);
  }
  const v = await askVintage(info, vintage);
  if (!v) return;
  const history = await askHistory(info);
  if (history === undefined) return;
  await execute(store, info, chosen, v, history);
}

/** Re-estimate one series' frozen model on expanding/rolling windows (sr_param_history). */
async function runParams(store: Store, panels: Panels, msg: { id: string; vintage: string; n: number; step: number; window: string; width: number }): Promise<void> {
  const b = bridge ?? (requirePositron() && bridge);
  if (!b || !store.projectFile) return;
  if (b.isRunning) {
    void vscode.window.showWarningMessage('Seasonal Review: a run is already in progress.');
    return;
  }
  if (!(await b.waitForR(30000))) return;
  const cfg = vscode.workspace.getConfiguration('seasreview');
  const workersSetting = cfg.get<number>('workers', 0);
  const load = `seasreview::sr_load(${rString(store.projectFile)})`;
  const code =
    `seasreview::sr_param_history(${load}, id = ${rString(msg.id)}, vintage = ${rString(msg.vintage)}, ` +
    `n = ${Math.max(2, Math.floor(msg.n))}, step = ${Math.max(1, Math.floor(msg.step))}, window = ${rString(msg.window)}, ` +
    `width = ${Math.max(24, Math.floor(msg.width))}, workers = ${workersSetting > 0 ? workersSetting : 'NULL'})`;
  panels.paramsRunning.add(msg.id);
  panels.refreshAll();
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Seasonal Review: parameter history for ${msg.id}`, cancellable: true },
    async (progress, token) => {
      token.onCancellationRequested(() => void b.interrupt().catch(() => undefined));
      try {
        await b.runCode(code, (e, done, total) => progress.report({ message: `${done}/${total}`, increment: 100 / Math.max(1, total) }));
      } catch (e) {
        void vscode.window.showErrorMessage(`Parameter history failed: ${String(e).slice(0, 300)}`);
      } finally {
        panels.paramsRunning.delete(msg.id);
        panels.refreshAll();
      }
    },
  );
}

async function execute(store: Store, info: DescribeInfo, ids: string[], vintage: string, history: boolean): Promise<void> {
  if (!bridge || !store.projectFile) return;
  const b = bridge;
  const cfg = vscode.workspace.getConfiguration('seasreview');
  const workersSetting = cfg.get<number>('workers', 0);
  const workers = workersSetting > 0 ? workersSetting : info.workers || 1;
  // Each console call should keep every worker busy for a few series.
  const chunkSize = Math.max(cfg.get<number>('chunkSize', 10), workers * 4);
  const failures: string[] = [];
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Seasonal Review: running ${vintage} (${workers} worker${workers === 1 ? '' : 's'})`, cancellable: true },
    async (progress, token) => {
      token.onCancellationRequested(() => void b.interrupt().catch(() => undefined));
      let last = 0;
      try {
        const n = await b.runVintage({
          projectFile: store.projectFile!,
          ids,
          vintage,
          history,
          workers: workersSetting > 0 ? workersSetting : undefined,
          chunkSize,
          token,
          onProgress: (e, done, total) => {
            if (e.status !== 'ok') failures.push(`${e.id} (${e.status})`);
            progress.report({ message: `${done}/${total} ${e.id} ${e.status}`, increment: ((done - last) / total) * 100 });
            last = done;
          },
        });
        const msg = token.isCancellationRequested ? `cancelled after ${n}/${ids.length}` : `${n} series run`;
        const tail = failures.length ? ` · ${failures.length} not ok: ${failures.slice(0, 5).join(', ')}${failures.length > 5 ? '…' : ''}` : '';
        void vscode.window.showInformationMessage(`Seasonal Review ${vintage}: ${msg}${tail}`, 'Open summary').then((c) => {
          if (c === 'Open summary') void vscode.commands.executeCommand('seasreview.openSummary', vintage);
        });
      } catch (e) {
        void vscode.window.showErrorMessage(`Seasonal Review run failed: ${String(e).slice(0, 300)}`);
      }
    },
  );
}
