import { useMemo } from 'react';
import type { Data, Layout } from 'plotly.js';
import type { Bundle } from '../../../shared/types';
import { Plot } from '../Plot';
import { theme } from '../theme';
import { monthOf, periodLabel, yearOf } from '../util';

/**
 * Seasonal factors over time, then the SI-ratio "monthplot": for each
 * calendar month, SI values (dots) with the seasonal factor (line) and its mean.
 */
export function Seasonal({ b }: { b: Bundle }) {
  const t = theme();
  const s = b.series;
  const period = b.period;
  const neutral = b.mode === 'mult' ? 1 : 0;

  const factorData = useMemo<Data[]>(
    () => [
      { x: b.dates, y: s.seasonal, name: `seasonal ${b.mode === 'mult' ? 'factor' : 'effect'}`, type: 'scatter', mode: 'lines', line: { color: t.blue, width: 1.4 } },
      { x: b.dates, y: s.si, name: `SI (${b.si_source === 'd8' ? 'D8' : 'seasonal × irregular'})`, type: 'scatter', mode: 'markers', marker: { color: t.muted, size: 3 } },
    ],
    [b, s, t.blue, t.muted],
  );

  const monthplot = useMemo<{ data: Data[]; layout: Partial<Layout> }>(() => {
    const data: Data[] = [];
    const years = b.dates.map(yearOf);
    const y0 = Math.min(...years);
    const y1 = Math.max(...years);
    const span = Math.max(1, y1 - y0);
    const tickvals: number[] = [];
    const ticktext: string[] = [];
    const seen = { si: false, sf: false, mean: false };
    for (let m = 1; m <= 12; m += period === 12 ? 1 : 3) {
      const idx = b.dates.map((d, i) => (monthOf(d) === m ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) continue;
      const slot = period === 12 ? m : (m - 1) / 3 + 1;
      const xs = idx.map((i) => slot + 0.1 + (0.8 * (years[i] - y0)) / span);
      const sf = idx.map((i) => s.seasonal[i]);
      const si = idx.map((i) => s.si[i]);
      const vals = sf.filter((v): v is number => v !== null);
      const mean = vals.length ? vals.reduce((a, c) => a + c, 0) / vals.length : null;
      tickvals.push(slot + 0.5);
      ticktext.push(periodLabel(m, period));
      data.push({ x: xs, y: si, type: 'scatter', mode: 'markers', name: 'SI', marker: { color: t.muted, size: 4 }, showlegend: !seen.si, legendgroup: 'si', hovertemplate: '%{y:.4f}<extra>SI</extra>' });
      data.push({ x: xs, y: sf, type: 'scatter', mode: 'lines', name: 'seasonal', line: { color: t.blue, width: 1.5 }, showlegend: !seen.sf, legendgroup: 'sf', hovertemplate: '%{y:.4f}<extra>seasonal</extra>' });
      if (mean !== null) {
        data.push({ x: [slot + 0.05, slot + 0.95], y: [mean, mean], type: 'scatter', mode: 'lines', name: 'mean', line: { color: t.orange, width: 1, dash: 'dot' }, showlegend: !seen.mean, legendgroup: 'mean', hoverinfo: 'skip' });
      }
      seen.si = seen.sf = seen.mean = true;
    }
    const layout: Partial<Layout> = {
      xaxis: { tickvals, ticktext, showgrid: false, zeroline: false },
      yaxis: {},
      hovermode: 'closest',
      shapes: [{ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: neutral, y1: neutral, line: { color: t.grid, width: 1 } }],
    };
    return { data, layout };
  }, [b, s, period, t, neutral]);

  return (
    <div>
      <h3>Seasonal component and SI over time</h3>
      <Plot data={factorData} layout={{ xaxis: { type: 'date' }, yaxis: {} }} height={280} />
      <h3>SI ratios by {period === 12 ? 'month' : 'quarter'} (dots: SI, line: seasonal, dotted: mean)</h3>
      <Plot data={monthplot.data} layout={monthplot.layout} height={360} />
      <p className="muted">
        Within each {period === 12 ? 'month' : 'quarter'}, points run from the first year (left) to the last (right). A seasonal line that does not
        track its SI points, or that crosses the dotted mean, is where the filter is struggling.
      </p>
    </div>
  );
}
