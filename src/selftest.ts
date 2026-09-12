import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { RBridge } from './rbridge';
import type { Store } from './store';
import type { Panels } from './panels';

/**
 * Headless check of the R bridge, enabled by SEASREVIEW_SELFTEST=<log file>
 * or the `seasreview.selfTestLog` setting. Runs ping, describe and a
 * three-series chunked run into a vintage named `selftest` (its data file is
 * a copy of the latest vintage's) and appends JSON lines to the log.
 */
export async function runSelfTest(logFile: string, bridge: RBridge | undefined, store: Store, panels?: Panels): Promise<void> {
  const log = (o: Record<string, unknown>) => fs.appendFileSync(logFile, JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');
  log({ step: 'start', hasBridge: !!bridge, projectFile: store.projectFile, api: bridge?.apiShape() });
  if (panels) panels.onRendered((e) => log({ step: 'rendered', ...e }));
  if (!bridge || !store.projectFile || !store.root) {
    log({ step: 'abort', reason: 'no bridge or project' });
    return;
  }
  let staged: string | undefined;
  try {
    log({ step: 'wait_r', ok: await bridge.waitForR(90000) });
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
      history: { enabled: false },
      chunkSize: 2,
      token: cts.token,
      onProgress: (e, done, total) => events.push({ ...e, done, total }),
    });
    log({ step: 'run', n, ms: Date.now() - t0, events });
    const idx = store.readIndex('selftest');
    log({ step: 'index', n: idx?.n, ids: idx?.rows.map((r) => `${r.id}:${r.status}`) });
    const agg = store.listAggregates('selftest');
    log({ step: 'aggregates', agg, drift: !!store.readDrift() });
    // Open the panels on the newest real vintage so the webviews report back.
    if (panels && latest) {
      const rows = store.readIndex(latest)?.rows ?? [];
      const seats = rows.find((r) => r.status === 'ok' && r.method === 'seats') ?? rows.find((r) => r.status === 'ok');
      const aggs = store.listAggregates(latest);
      panels.openSummary(latest);
      if (seats) panels.openSeries(latest, seats.id, 'filters');
      if (aggs.length) panels.openAggregate(latest, aggs[0]);
      log({ step: 'panels_opened', vintage: latest, series: seats?.id, aggregate: aggs[0] });
      await new Promise((r) => setTimeout(r, 6000));
    }
    log({ step: 'done', ok: true });
  } catch (e) {
    log({ step: 'error', error: String(e) });
  } finally {
    if (staged && fs.existsSync(staged)) fs.rmSync(staged);
  }
}
