import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { RBridge } from './rbridge';
import type { Store } from './store';

/**
 * Headless check of the R bridge, enabled by SEASREVIEW_SELFTEST=<log file>
 * or the `seasreview.selfTestLog` setting. Runs ping, describe and a
 * three-series chunked run into a vintage named `selftest` (its data file is
 * a copy of the latest vintage's) and appends JSON lines to the log.
 */
export async function runSelfTest(logFile: string, bridge: RBridge | undefined, store: Store): Promise<void> {
  const log = (o: Record<string, unknown>) => fs.appendFileSync(logFile, JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');
  log({ step: 'start', hasBridge: !!bridge, projectFile: store.projectFile, api: bridge?.apiShape() });
  if (!bridge || !store.projectFile || !store.root) {
    log({ step: 'abort', reason: 'no bridge or project' });
    return;
  }
  let staged: string | undefined;
  try {
    const ping = await bridge.ping();
    log({ step: 'ping', ping });
    const info = await bridge.describe(store.projectFile);
    log({ step: 'describe', ids: info.ids, vintages: info.vintages, aggregates: info.aggregates });
    const latest = info.vintages[info.vintages.length - 1];
    const src = latest ? path.join(store.root, 'data', `${latest}.csv`) : undefined;
    if (src && fs.existsSync(src)) {
      staged = path.join(store.root, 'data', 'selftest.csv');
      fs.copyFileSync(src, staged);
      log({ step: 'staged', staged });
    }
    const ids = info.ids.slice(0, 3);
    const events: unknown[] = [];
    const cts = new vscode.CancellationTokenSource();
    const t0 = Date.now();
    const n = await bridge.runVintage({
      projectFile: store.projectFile,
      ids,
      vintage: 'selftest',
      history: false,
      chunkSize: 2,
      token: cts.token,
      onProgress: (e, done, total) => events.push({ ...e, done, total }),
    });
    log({ step: 'run', n, ms: Date.now() - t0, events });
    const idx = store.readIndex('selftest');
    log({ step: 'index', n: idx?.n, ids: idx?.rows.map((r) => `${r.id}:${r.status}`) });
    const agg = store.listAggregates('selftest');
    log({ step: 'aggregates', agg, drift: !!store.readDrift() });
    log({ step: 'done', ok: true });
  } catch (e) {
    log({ step: 'error', error: String(e) });
  } finally {
    if (staged && fs.existsSync(staged)) fs.rmSync(staged);
  }
}
