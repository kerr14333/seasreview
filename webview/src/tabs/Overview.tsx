import { useMemo, useState } from 'react';
import type { Data, Layout } from 'plotly.js';
import type { Bundle } from '../../../shared/types';
import { Plot } from '../Plot';
import { theme } from '../theme';
import { lastYears } from '../util';

export function Overview({ b }: { b: Bundle }) {
  const [log, setLog] = useState(b.transform === 'log');
  const [years, setYears] = useState<number>(0);
  const t = theme();
  const s = b.series;

  const data = useMemo<Data[]>(() => {
    const out: Data[] = [
      { x: b.dates, y: s.orig, name: 'original (NSA)', type: 'scatter', mode: 'lines', line: { color: t.muted, width: 1 } },
      { x: b.dates, y: s.sa, name: 'seasonally adjusted', type: 'scatter', mode: 'lines', line: { color: t.blue, width: 1.6 } },
      { x: b.dates, y: s.trend, name: 'trend', type: 'scatter', mode: 'lines', line: { color: t.orange, width: 1.4, dash: 'dot' } },
    ];
    if (s.fct) {
      out.push(
        { x: s.fct.dates, y: s.fct.hi, name: 'forecast 95% hi', type: 'scatter', mode: 'lines', line: { width: 0 }, showlegend: false, hoverinfo: 'skip' },
        { x: s.fct.dates, y: s.fct.lo, name: 'forecast 95%', type: 'scatter', mode: 'lines', line: { width: 0 }, fill: 'tonexty', fillcolor: 'rgba(128,128,128,0.18)' },
        { x: s.fct.dates, y: s.fct.fct, name: 'forecast', type: 'scatter', mode: 'lines', line: { color: t.muted, width: 1, dash: 'dash' } },
      );
    }
    return out;
  }, [b, s, t.muted, t.blue, t.orange]);

  const layout = useMemo<Partial<Layout>>(() => {
    const l: Partial<Layout> = { yaxis: { type: log ? 'log' : 'linear' }, xaxis: { type: 'date' } };
    if (years > 0) {
      const all = s.fct ? [...b.dates, ...s.fct.dates] : b.dates;
      const r = lastYears(all, years);
      if (r) l.xaxis = { ...l.xaxis, range: r };
    }
    return l;
  }, [log, years, b.dates, s.fct]);

  const irrData = useMemo<Data[]>(
    () => [
      { x: b.dates, y: s.irregular, name: 'irregular', type: 'scatter', mode: 'lines', line: { color: t.purple, width: 1 } },
    ],
    [b.dates, s.irregular, t.purple],
  );
  const saAmt = useMemo<Data[]>(
    () => [{ x: b.dates, y: s.sa_amount, name: 'seasonal amount (NSA − SA)', type: 'bar', marker: { color: t.green } }],
    [b.dates, s.sa_amount, t.green],
  );

  return (
    <div>
      <div className="row">
        <label className="check">
          <input type="checkbox" checked={log} onChange={(e) => setLog(e.target.checked)} /> log scale
        </label>
        <select value={years} onChange={(e) => setYears(Number(e.target.value))}>
          <option value={0}>full span</option>
          <option value={3}>last 3 years</option>
          <option value={5}>last 5 years</option>
          <option value={10}>last 10 years</option>
        </select>
      </div>
      <Plot data={data} layout={layout} height={380} />
      <div className="cols">
        <div>
          <h3>Irregular ({b.mode === 'mult' ? 'factor' : 'amount'})</h3>
          <Plot data={irrData} layout={{ xaxis: { type: 'date', range: layout.xaxis?.range }, yaxis: {} }} height={220} />
        </div>
        <div>
          <h3>Seasonal amount in levels (NSA − SA)</h3>
          <Plot data={saAmt} layout={{ xaxis: { type: 'date', range: layout.xaxis?.range }, yaxis: {} }} height={220} />
        </div>
      </div>
    </div>
  );
}
