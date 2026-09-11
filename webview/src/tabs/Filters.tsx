import { useMemo, useState } from 'react';
import type { Data, Layout, Shape } from 'plotly.js';
import type { Bundle, Num } from '../../../shared/types';
import { Plot } from '../Plot';
import { theme } from '../theme';
import { KV, Note } from '../ui';
import { fmt } from '../util';

/**
 * SEATS Wiener-Kolmogorov filters: concurrent (end-of-sample, one-sided) vs
 * symmetric (final, central) weights, their squared gains and the concurrent
 * filters' time shift. Answers "how different is the concurrent estimate's
 * filter from the final one, and at which frequencies".
 */
export function FiltersTab({ b }: { b: Bundle }) {
  const t = theme();
  const f = b.filters;
  const [maxLag, setMaxLag] = useState(36);
  const [what, setWhat] = useState<'sa' | 'trend'>('sa');

  const weights = useMemo<{ data: Data[]; layout: Partial<Layout> }>(() => {
    if (!f) return { data: [], layout: {} };
    const data: Data[] = [];
    if (f.conc) {
      const w = what === 'sa' ? f.conc.sa : f.conc.trend;
      const lags = f.conc.lags.map((l) => -l);
      const keep = lags.map((l, i) => (Math.abs(l) <= maxLag ? i : -1)).filter((i) => i >= 0);
      data.push({ x: keep.map((i) => lags[i]), y: keep.map((i) => w[i]), name: 'concurrent (one-sided)', type: 'bar', marker: { color: t.orange }, opacity: 0.75 });
    }
    if (f.sym) {
      const w = what === 'sa' ? f.sym.sa : f.sym.trend;
      const keep = f.sym.lags.map((l, i) => (Math.abs(l) <= maxLag ? i : -1)).filter((i) => i >= 0);
      data.push({ x: keep.map((i) => f.sym!.lags[i]), y: keep.map((i) => w[i]), name: 'symmetric (final)', type: 'scatter', mode: 'lines+markers', marker: { size: 4, color: t.blue }, line: { color: t.blue, width: 1.5 } });
    }
    return { data, layout: { xaxis: { title: { text: 'lag (months before the estimated period ← 0 → after)' }, zeroline: true }, yaxis: { title: { text: 'weight' } }, barmode: 'overlay', hovermode: 'x' } };
  }, [f, what, maxLag, t]);

  const seasonalLines = (period: number): Partial<Shape>[] => {
    const out: Partial<Shape>[] = [];
    for (let k = 1; k <= period / 2; k++) out.push({ type: 'line', x0: k, x1: k, yref: 'paper', y0: 0, y1: 1, line: { color: t.orange, width: 1, dash: 'dot' } });
    return out;
  };

  const gain = useMemo<{ data: Data[]; layout: Partial<Layout> }>(() => {
    if (!f?.gain) return { data: [], layout: {} };
    const g = f.gain;
    const c = what === 'sa' ? g.sa_conc : g.trend_conc;
    const s = what === 'sa' ? g.sa_sym : g.trend_sym;
    const data: Data[] = [];
    if (s.length) data.push({ x: g.freq, y: s, name: 'symmetric (final)', type: 'scatter', mode: 'lines', line: { color: t.blue, width: 1.6 } });
    if (c.length) data.push({ x: g.freq, y: c, name: 'concurrent', type: 'scatter', mode: 'lines', line: { color: t.orange, width: 1.4 } });
    return { data, layout: { xaxis: { title: { text: 'cycles per year' }, range: [0, f.period / 2] }, yaxis: { title: { text: 'squared gain' } }, shapes: seasonalLines(f.period) } };
  }, [f, what, t]);

  const shift = useMemo<{ data: Data[]; layout: Partial<Layout> }>(() => {
    if (!f?.shift) return { data: [], layout: {} };
    const s = f.shift;
    const y = what === 'sa' ? s.sa_conc : s.trend_conc;
    return {
      data: y.length ? [{ x: s.freq, y, name: 'time shift of concurrent filter', type: 'scatter', mode: 'lines', line: { color: t.purple, width: 1.4 } }] : [],
      layout: { xaxis: { title: { text: 'cycles per year' }, range: [0, f.period / 2] }, yaxis: { title: { text: 'phase shift (months)' } }, shapes: seasonalLines(f.period) },
    };
  }, [f, what, t]);

  const wk = useMemo<Data[]>(() => {
    if (!f?.wk_end) return [];
    const w = f.wk_end;
    const series: [Num[] | null, string, string][] = [
      [w.sa, 'SA', t.blue],
      [w.trend, 'trend-cycle', t.orange],
      [w.seasonal, 'seasonal', t.green],
      [w.irregular, 'irregular', t.purple],
    ];
    return series
      .filter(([y]) => y && y.length)
      .map(([y, name, color]) => ({ x: w.lags, y: y!, name, type: 'scatter', mode: 'lines+markers', marker: { size: 3 }, line: { color } }) as Data);
  }, [f, t]);

  if (!f) {
    return (
      <Note>
        {b.method === 'x11'
          ? 'Filter weights are stored for SEATS runs only (X-13 does not output X-11 filter weights as tables).'
          : 'No filter tables in this run. Re-run: sr_run adds seats.finite = "yes" and the filter save tables automatically.'}
      </Note>
    );
  }

  // Gain at seasonal frequencies: how much of each seasonal frequency the two filters remove.
  const gainRows = useMemo(() => {
    if (!f.gain) return [];
    const rows: { k: number; sym: number | null; conc: number | null; trendSym: number | null; trendConc: number | null }[] = [];
    const at = (arr: (number | null)[], k: number) => {
      if (!arr.length) return null;
      let best = 0;
      for (let i = 1; i < f.gain!.freq.length; i++) if (Math.abs(f.gain!.freq[i] - k) < Math.abs(f.gain!.freq[best] - k)) best = i;
      return arr[best];
    };
    for (let k = 1; k <= f.period / 2; k++) rows.push({ k, sym: at(f.gain.sa_sym, k), conc: at(f.gain.sa_conc, k), trendSym: at(f.gain.trend_sym, k), trendConc: at(f.gain.trend_conc, k) });
    return rows;
  }, [f]);

  return (
    <div>
      <div className="row">
        <select value={what} onChange={(e) => setWhat(e.target.value as 'sa' | 'trend')}>
          <option value="sa">seasonal adjustment filter</option>
          <option value="trend">trend filter</option>
        </select>
        <select value={maxLag} onChange={(e) => setMaxLag(Number(e.target.value))}>
          {[12, 24, 36, 60, 120].map((n) => (
            <option key={n} value={n}>
              ±{n} lags
            </option>
          ))}
        </select>
        <span className="muted">{f.source}</span>
      </div>
      <div className="cols">
        <div>
          <h3>Filter weights: concurrent vs symmetric</h3>
          <Plot data={weights.data} layout={weights.layout} height={320} />
          <KV
            items={[
              ['concurrent weight on the current period', fmt(what === 'sa' ? f.conc?.sa[0] : f.conc?.trend[0], 4)],
              ['symmetric centre weight', fmt(what === 'sa' ? f.sym?.sa[f.sym.centre - 1] : f.sym?.trend[f.sym.centre - 1], 4)],
              ['concurrent effective length (lags with |w| > 1% of max)', String((what === 'sa' ? f.conc?.eff_length.sa : f.conc?.eff_length.trend) ?? '')],
            ]}
          />
        </div>
        <div>
          <h3>Squared gain</h3>
          <Plot data={gain.data} layout={gain.layout} height={320} />
          <p className="muted">1 = passes the frequency untouched, 0 = removes it. Dotted lines mark seasonal frequencies. Concurrent gain above 1 amplifies; the gap between the curves is what gets revised as the symmetric filter takes over.</p>
        </div>
      </div>
      <div className="cols">
        <div>
          <h3>Time shift of the concurrent filter</h3>
          <Plot data={shift.data} layout={shift.layout} height={280} />
          <p className="muted">Negative values delay the signal (turning points show up late in the concurrent estimate).</p>
        </div>
        <div>
          <h3>Wiener-Kolmogorov end filters (infinite sample, lag 0 = current period)</h3>
          <Plot data={wk} layout={{ xaxis: { title: { text: 'lag' } }, yaxis: { title: { text: 'weight' } }, hovermode: 'x unified' }} height={280} />
        </div>
      </div>
      {gainRows.length > 0 && (
        <>
          <h3>Squared gain at seasonal frequencies</h3>
          <table className="grid">
            <thead>
              <tr>
                <th>cycles/year</th>
                <th className="num">SA symmetric</th>
                <th className="num">SA concurrent</th>
                <th className="num">trend symmetric</th>
                <th className="num">trend concurrent</th>
              </tr>
            </thead>
            <tbody>
              {gainRows.map((r) => (
                <tr key={r.k}>
                  <td>{r.k}</td>
                  <td className="num">{fmt(r.sym, 4)}</td>
                  <td className="num">{fmt(r.conc, 4)}</td>
                  <td className="num">{fmt(r.trendSym, 4)}</td>
                  <td className="num">{fmt(r.trendConc, 4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
