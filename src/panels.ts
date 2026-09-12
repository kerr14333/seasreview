import * as vscode from 'vscode';
import * as path from 'path';
import type {
  AggregatePayload,
  HostMessage,
  SeriesPayload,
  SeriesTab,
  SummaryPayload,
  ViewPayload,
  WebviewMessage,
} from '../shared/types';
import type { Store } from './store';

type PanelKind = 'summary' | 'series' | 'aggregate';

interface Open {
  panel: vscode.WebviewPanel;
  kind: PanelKind;
  vintage: string;
  id?: string;
  tab?: SeriesTab;
  ready: boolean;
}

/**
 * Owns the webview panels. One Summary panel, one panel per series id and per
 * aggregate id. Payloads are re-sent whenever the store changes.
 */
export class Panels implements vscode.Disposable {
  private readonly open = new Map<string, Open>();
  private readonly disposables: vscode.Disposable[] = [];
  private readonly _onRendered = new vscode.EventEmitter<{ kind: PanelKind; id?: string; view: string; plots: number; errors: string[] }>();
  /** Fires when a webview reports what it drew (used by the self-test). */
  readonly onRendered = this._onRendered.event;

  /** Series ids whose parameter history is being computed right now. */
  readonly paramsRunning = new Set<string>();

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly store: Store,
    private readonly runSeries: (vintage: string, id: string) => void,
    private readonly runParams: (msg: Extract<WebviewMessage, { type: 'runParams' }>) => void = () => undefined,
  ) {
    this.disposables.push(store.onDidChange(() => this.refreshAll()));
  }

  dispose(): void {
    for (const o of this.open.values()) o.panel.dispose();
    this.disposables.forEach((d) => d.dispose());
  }

  openSummary(vintage?: string): void {
    const v = vintage ?? this.store.latestVintage();
    if (!v) {
      void vscode.window.showInformationMessage('Seasonal Review: no vintage has been run yet.');
      return;
    }
    this.show('summary', 'summary', `Seasonal Review · ${v}`, v);
  }

  openSeries(vintage: string, id: string, tab?: SeriesTab): void {
    this.show('series', `series:${id}`, `${id} · ${vintage}`, vintage, id, tab);
  }

  openAggregate(vintage: string, id: string): void {
    this.show('aggregate', `aggregate:${id}`, `Σ ${id} · ${vintage}`, vintage, id);
  }

  private show(kind: PanelKind, key: string, title: string, vintage: string, id?: string, tab?: SeriesTab): void {
    const existing = this.open.get(key);
    if (existing) {
      existing.vintage = vintage;
      existing.tab = tab;
      existing.panel.title = title;
      existing.panel.reveal(undefined, true);
      if (existing.ready) this.send(existing);
      return;
    }
    const panel = vscode.window.createWebviewPanel('seasreview.view', title, { viewColumn: vscode.ViewColumn.Active, preserveFocus: false }, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist')],
    });
    panel.webview.html = this.html(panel.webview);
    const entry: Open = { panel, kind, vintage, id, tab, ready: false };
    this.open.set(key, entry);
    panel.onDidDispose(() => this.open.delete(key));
    panel.webview.onDidReceiveMessage((msg: WebviewMessage) => this.onMessage(entry, msg));
  }

  refreshAll(): void {
    for (const o of this.open.values()) if (o.ready) this.send(o);
  }

  private onMessage(entry: Open, msg: WebviewMessage): void {
    switch (msg.type) {
      case 'ready':
        entry.ready = true;
        this.send(entry);
        break;
      case 'openSeries':
        this.openSeries(msg.vintage, msg.id, msg.tab);
        break;
      case 'openAggregate':
        this.openAggregate(msg.vintage, msg.id);
        break;
      case 'openSummary':
        this.openSummary(msg.vintage);
        break;
      case 'loadVintage':
        entry.vintage = msg.vintage;
        entry.panel.title = entry.kind === 'summary' ? `Seasonal Review · ${msg.vintage}` : `${entry.id} · ${msg.vintage}`;
        this.send(entry);
        break;
      case 'loadVintageSeries':
        this.post(entry, { type: 'vintageSeries', id: msg.id, items: this.store.vintageSeries(msg.id) });
        break;
      case 'loadOutput': {
        const html = this.store.readOutputHtml(msg.vintage, msg.id, msg.sub);
        this.post(entry, { type: 'output', key: msg.key, html: html ?? '<p>No X-13 output file found.</p>' });
        break;
      }
      case 'runSeries':
        this.runSeries(msg.vintage, msg.id);
        break;
      case 'runParams':
        this.runParams(msg);
        break;
      case 'openSpec':
        void vscode.commands.executeCommand('seasreview.openProjectFile');
        break;
      case 'rendered':
        this._onRendered.fire({ kind: entry.kind, id: entry.id, view: msg.view, plots: msg.plots, errors: msg.errors });
        break;
    }
  }

  private send(entry: Open): void {
    const payload = this.payload(entry);
    if (payload) this.post(entry, { type: 'init', payload });
  }

  private post(entry: Open, msg: HostMessage): void {
    void entry.panel.webview.postMessage(msg);
  }

  private payload(entry: Open): ViewPayload | undefined {
    const vintages = this.store.listVintages();
    switch (entry.kind) {
      case 'summary': {
        const index = this.store.readIndex(entry.vintage);
        if (!index) return undefined;
        const p: SummaryPayload = {
          view: 'summary',
          vintage: entry.vintage,
          vintages,
          index,
          prevVintage: this.store.previousVintage(entry.vintage),
          drift: this.store.driftForVintage(entry.vintage),
          aggregates: this.store.listAggregates(entry.vintage),
        };
        return p;
      }
      case 'series': {
        const bundle = this.store.readBundle(entry.vintage, entry.id!);
        if (!bundle) return undefined;
        const p: SeriesPayload = {
          view: 'series',
          vintage: entry.vintage,
          vintages,
          bundle,
          driftRows: this.store.driftRowsFor(entry.id!),
          params: this.store.readParams(entry.vintage, entry.id!) ?? null,
          vintageCoefs: this.store.vintageCoefs(entry.id!),
          paramsRunning: this.paramsRunning.has(entry.id!),
          tab: entry.tab,
        };
        return p;
      }
      case 'aggregate': {
        const aggregate = this.store.readAggregate(entry.vintage, entry.id!);
        if (!aggregate) return undefined;
        const p: AggregatePayload = {
          view: 'aggregate',
          vintage: entry.vintage,
          vintages,
          aggregate,
          direct: this.store.readBundle(entry.vintage, `${entry.id}.direct`, 'aggregates') ?? null,
        };
        return p;
      }
    }
  }

  private html(webview: vscode.Webview): string {
    const script = webview.asWebviewUri(vscode.Uri.file(path.join(this.context.extensionPath, 'dist', 'webview.js')));
    const nonce = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    const csp = [
      `default-src 'none'`,
      `img-src ${webview.cspSource} data: blob:`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${nonce}'`,
      `font-src ${webview.cspSource}`,
      `frame-src data: blob: about:`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Seasonal Review</title>
</head>
<body>
<div id="root"></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}
