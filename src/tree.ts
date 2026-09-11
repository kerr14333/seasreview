import * as vscode from 'vscode';
import type { IndexRow } from '../shared/types';
import type { Store } from './store';

export type Node =
  | { kind: 'vintage'; vintage: string }
  | { kind: 'aggregates'; vintage: string }
  | { kind: 'aggregate'; vintage: string; id: string }
  | { kind: 'group'; vintage: string; group: string }
  | { kind: 'series'; vintage: string; id: string; row: IndexRow; changed: boolean };

/** Vintage -> aggregates / groups -> series, with an icon per worst flag. */
export class SeasTree implements vscode.TreeDataProvider<Node> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private readonly store: Store) {
    store.onDidChange(() => this.refresh());
  }

  refresh(): void {
    this._onDidChangeTreeData.fire(undefined);
  }

  getTreeItem(node: Node): vscode.TreeItem {
    switch (node.kind) {
      case 'vintage': {
        const idx = this.store.readIndex(node.vintage);
        const rows = idx?.rows ?? [];
        const flagged = rows.filter((r) => r.flags.length > 0).length;
        const item = new vscode.TreeItem(node.vintage, vscode.TreeItemCollapsibleState.Collapsed);
        item.iconPath = new vscode.ThemeIcon('calendar');
        item.description = `${rows.length} series · ${flagged} flagged`;
        item.contextValue = 'vintage';
        item.tooltip = idx ? `run ${idx.run_at}` : undefined;
        return item;
      }
      case 'aggregates': {
        const item = new vscode.TreeItem('Aggregates', vscode.TreeItemCollapsibleState.Expanded);
        item.iconPath = new vscode.ThemeIcon('symbol-structure');
        item.contextValue = 'aggregates';
        return item;
      }
      case 'aggregate': {
        const agg = this.store.readAggregate(node.vintage, node.id);
        const item = new vscode.TreeItem(node.id, vscode.TreeItemCollapsibleState.None);
        item.iconPath = new vscode.ThemeIcon(agg?.status === 'ok' ? 'symbol-namespace' : 'error');
        item.description = agg?.status === 'ok' ? `${agg.components.length} components` : agg?.error ?? 'no data';
        item.contextValue = 'aggregate';
        item.command = {
          command: 'seasreview.openAggregate',
          title: 'Open aggregate',
          arguments: [node.vintage, node.id],
        };
        return item;
      }
      case 'group': {
        const item = new vscode.TreeItem(node.group, vscode.TreeItemCollapsibleState.Expanded);
        item.iconPath = new vscode.ThemeIcon('folder');
        item.contextValue = 'group';
        return item;
      }
      case 'series': {
        const r = node.row;
        const item = new vscode.TreeItem(r.id, vscode.TreeItemCollapsibleState.None);
        item.iconPath = iconFor(r);
        const parts: string[] = [];
        if (node.changed) parts.push('Δ');
        if (r.method) parts.push(r.method);
        if (r.arima) parts.push(r.arima);
        if (r.flags.length) parts.push(r.flags.join(','));
        if (r.status !== 'ok') parts.push(r.status);
        item.description = parts.join(' · ');
        item.tooltip = r.error ?? (r.flags.length ? r.flags.join('\n') : 'no flags');
        item.contextValue = 'series';
        item.command = {
          command: 'seasreview.openSeries',
          title: 'Open series',
          arguments: [node.vintage, node.id],
        };
        return item;
      }
    }
  }

  getChildren(node?: Node): Node[] {
    if (!node) {
      return this.store
        .listVintages()
        .reverse()
        .map((vintage) => ({ kind: 'vintage', vintage }));
    }
    switch (node.kind) {
      case 'vintage': {
        const idx = this.store.readIndex(node.vintage);
        const rows = idx?.rows ?? [];
        const out: Node[] = [];
        if (this.store.listAggregates(node.vintage).length) out.push({ kind: 'aggregates', vintage: node.vintage });
        const groups = new Set(rows.map((r) => r.group ?? ''));
        if (groups.size <= 1) {
          out.push(...this.seriesNodes(node.vintage, rows));
        } else {
          for (const g of [...groups].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))) {
            out.push({ kind: 'group', vintage: node.vintage, group: g === '' ? 'other' : g });
          }
        }
        return out;
      }
      case 'aggregates':
        return this.store.listAggregates(node.vintage).map((id) => ({ kind: 'aggregate', vintage: node.vintage, id }));
      case 'group': {
        const rows = (this.store.readIndex(node.vintage)?.rows ?? []).filter(
          (r) => (r.group ?? 'other') === node.group,
        );
        return this.seriesNodes(node.vintage, rows);
      }
      default:
        return [];
    }
  }

  private seriesNodes(vintage: string, rows: IndexRow[]): Node[] {
    const drift = this.store.driftForVintage(vintage);
    return rows.map((row) => ({
      kind: 'series',
      vintage,
      id: row.id,
      row,
      changed: !!drift?.[row.id]?.changed?.any,
    }));
  }
}

function iconFor(r: IndexRow): vscode.ThemeIcon {
  if (r.status !== 'ok') return new vscode.ThemeIcon('error', new vscode.ThemeColor('charts.red'));
  if (r.flags.some((f) => ['qs_sa', 'peak_seas', 'm7'].includes(f)))
    return new vscode.ThemeIcon('warning', new vscode.ThemeColor('charts.orange'));
  if (r.flags.length) return new vscode.ThemeIcon('info', new vscode.ThemeColor('charts.yellow'));
  return new vscode.ThemeIcon('pass', new vscode.ThemeColor('charts.green'));
}
