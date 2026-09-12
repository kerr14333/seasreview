// @vitest-environment jsdom
// Renders every webview view and tab with the real bundles produced by
// example/ (run examples/synthetic/make_data.R + sr_run first). Plotly is mocked; the
// point is that the data wiring never throws and the expected text shows up.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { AggregatePayload, Bundle, Drift, HostMessage, SeriesPayload, SummaryPayload, VintageIndex, WebviewMessage } from '../shared/types';

const posted: WebviewMessage[] = [];
const plotCalls: unknown[][] = [];

vi.mock('plotly.js-dist-min', () => ({
  default: {
    react: vi.fn((...args: unknown[]) => {
      plotCalls.push(args);
      return Promise.resolve();
    }),
    purge: vi.fn(),
    Plots: { resize: vi.fn() },
  },
}));

const g = globalThis as unknown as Record<string, unknown>;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.acquireVsCodeApi = () => ({ postMessage: (m: WebviewMessage) => posted.push(m), getState: () => undefined, setState: () => undefined });
g.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
URL.createObjectURL = () => 'blob:test';
URL.revokeObjectURL = () => undefined;

const EX = path.join(__dirname, '..', 'examples', 'synthetic', '.seasreview');
const VINTAGE = '2026-08';
const hasExample = fs.existsSync(path.join(EX, 'vintages', VINTAGE, 'index.json'));
const read = <T,>(...p: string[]): T => JSON.parse(fs.readFileSync(path.join(EX, ...p), 'utf8')) as T;

function send(msg: HostMessage) {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: msg }));
  });
}

async function mount(): Promise<{ root: Root; el: HTMLElement }> {
  const { App } = await import('../webview/src/App');
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(<App />));
  return { root, el };
}

function clickTab(el: HTMLElement, label: string) {
  const tab = [...el.querySelectorAll('.tab')].find((t) => t.textContent === label) as HTMLElement | undefined;
  if (!tab) throw new Error(`tab ${label} not found`);
  act(() => tab.click());
}

describe.skipIf(!hasExample)('webview renders the example bundles', () => {
  let index: VintageIndex;
  let drift: Drift;
  beforeAll(() => {
    index = read<VintageIndex>('vintages', VINTAGE, 'index.json');
    drift = read<Drift>('drift.json');
  });

  it('Summary lists every series and opens one on click', async () => {
    const { root, el } = await mount();
    expect(posted.some((m) => m.type === 'ready')).toBe(true);
    const driftRows: SummaryPayload['drift'] = {};
    for (const [id, rows] of Object.entries(drift.series)) {
      const r = rows.find((x) => x.vintage === VINTAGE);
      if (r) driftRows[id] = r;
    }
    const payload: SummaryPayload = { view: 'summary', vintage: VINTAGE, vintages: drift.vintages, index, prevVintage: '2026-07', drift: driftRows, aggregates: ['total'] };
    send({ type: 'init', payload });
    const text = el.textContent ?? '';
    for (const r of index.rows) expect(text).toContain(r.id);
    expect(text).toContain('Σ total');
    const row = [...el.querySelectorAll('tr.click')][0] as HTMLElement;
    act(() => row.click());
    expect(posted.some((m) => m.type === 'openSeries')).toBe(true);
    act(() => root.unmount());
  });

  for (const id of ['mfg', 'noisy']) {
    it(`Series view renders every tab for ${id}`, async () => {
      const bundle = read<Bundle>('vintages', VINTAGE, `${id}.json`);
      expect(bundle.status).toBe('ok');
      const { root, el } = await mount();
      const paramsFile = path.join(EX, 'vintages', VINTAGE, 'params', `${id}.json`);
      const params = fs.existsSync(paramsFile) ? read<SeriesPayload['params']>('vintages', VINTAGE, 'params', `${id}.json`) : null;
      const vintageCoefs = drift.vintages.map((v) => {
        const b = read<Bundle>('vintages', v, `${id}.json`);
        const coef: Record<string, { est: number | null; se: number | null }> = {};
        for (const c of b.model.coef) coef[c.name] = { est: c.est, se: c.se };
        return { vintage: v, arima: b.model.arima, end: b.dates[b.dates.length - 1], coef };
      });
      const payload: SeriesPayload = { view: 'series', vintage: VINTAGE, vintages: drift.vintages, bundle, driftRows: drift.series[id] ?? [], params, vintageCoefs };
      send({ type: 'init', payload });
      expect(el.textContent).toContain(id);
      const before = plotCalls.length;
      clickTab(el, 'Seasonal / SI');
      expect(el.textContent).toContain('SI ratios');
      clickTab(el, 'Spectrum');
      expect(el.textContent).toContain('peaks');
      clickTab(el, 'Filters');
      if (bundle.method === 'seats') expect(el.textContent).toContain('Squared gain');
      else expect(el.textContent).toContain('SEATS runs only');
      clickTab(el, 'Diagnostics');
      expect(el.textContent).toContain('QS test');
      if (bundle.method === 'x11') expect(el.textContent).toContain('M7');
      else expect(el.textContent).toContain('SEATS');
      clickTab(el, 'Model');
      expect(el.textContent).toContain(bundle.model.arima ?? 'ARIMA');
      clickTab(el, 'Parameters');
      expect(el.textContent).toContain('Full re-estimation');
      if (params) {
        expect(el.textContent).toContain('estimate by window end');
        const cp = el.querySelector('input[placeholder="YYYY-MM"]') as HTMLInputElement;
        act(() => {
          // React tracks the value setter; go through the native one so the change is seen.
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(cp, '2020-04');
          cp.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(el.textContent).toContain('mean before');
      } else {
        expect(el.textContent).toContain('Nothing computed yet');
        const btn = [...el.querySelectorAll('button')].find((x) => x.textContent?.includes('Estimate parameter history')) as HTMLButtonElement;
        act(() => btn.click());
        expect(posted.some((m) => m.type === 'runParams' && m.id === id)).toBe(true);
      }
      if (bundle.history?.params) expect(el.textContent).toContain('forecast error');
      expect(el.textContent).toContain('Full-sample estimates by vintage');
      clickTab(el, 'Revisions');
      if (bundle.history) expect(el.textContent).toContain('Concurrent vs final');
      expect(posted.some((m) => m.type === 'loadVintageSeries')).toBe(true);
      send({
        type: 'vintageSeries',
        id,
        items: drift.vintages.map((v) => {
          const b = read<Bundle>('vintages', v, `${id}.json`);
          return { vintage: v, dates: b.dates, sa: b.series.sa, seasonal: b.series.seasonal, trend: b.series.trend, arima: b.model.arima };
        }),
      });
      expect(el.textContent).toContain('2 vintages');
      expect(el.textContent).toContain('Model and diagnostics by vintage');
      clickTab(el, 'X-13 output');
      const req = [...posted].reverse().find((m) => m.type === 'loadOutput') as Extract<WebviewMessage, { type: 'loadOutput' }> | undefined;
      expect(req?.id).toBe(id);
      send({ type: 'output', key: req!.key, html: '<html><body>X-13 says hi</body></html>' });
      expect(el.querySelector('iframe.out')).not.toBeNull();
      expect(plotCalls.length).toBeGreaterThan(before);
      act(() => root.unmount());
    });
  }

  it('Aggregate view renders contributions, direct vs indirect and output', async () => {
    const aggregate = read<AggregatePayload['aggregate']>('vintages', VINTAGE, 'aggregates', 'total.json');
    const direct = read<Bundle>('vintages', VINTAGE, 'aggregates', 'total.direct.json');
    const { root, el } = await mount();
    const payload: AggregatePayload = { view: 'aggregate', vintage: VINTAGE, vintages: drift.vintages, aggregate, direct };
    send({ type: 'init', payload });
    expect(el.textContent).toContain('Σ total');
    for (const c of aggregate.components) expect(el.textContent).toContain(c);
    expect(el.textContent).toContain('Last 13 periods');
    const select = el.querySelector('select') as HTMLSelectElement;
    for (const measure of ['mom_pct', 'seasonal', 'revision_history', 'revision_vintage']) {
      act(() => {
        select.value = measure;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(el.querySelector('table.grid')).not.toBeNull();
    }
    clickTab(el, 'Direct vs indirect');
    expect(el.textContent).toContain('Direct minus indirect');
    clickTab(el, 'Residual seasonality');
    expect(el.textContent).toContain('QS (series)');
    expect(el.textContent).toContain('no residual seasonality');
    clickTab(el, 'Direct X-13 output');
    expect(posted.some((m) => m.type === 'loadOutput' && m.sub === 'aggregates')).toBe(true);
    act(() => root.unmount());
  });
});
