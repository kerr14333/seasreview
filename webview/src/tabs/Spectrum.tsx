import { useMemo } from 'react';
import type { Data, Layout, Shape } from 'plotly.js';
import type { Bundle } from '../../../shared/types';
import { Plot } from '../Plot';
import { theme } from '../theme';
import { Chip, KV, Note } from '../ui';
import { fmt } from '../util';

const TD_FREQ_MONTHLY = [0.348, 0.432];

export function SpectrumTab({ b }: { b: Bundle }) {
  const t = theme();
  const sp = b.spectrum;

  const { data, layout } = useMemo<{ data: Data[]; layout: Partial<Layout> }>(() => {
    if (!sp) return { data: [], layout: {} };
    const data: Data[] = [];
    if (sp.orig) data.push({ x: sp.freq, y: sp.orig, name: 'original (differenced)', type: 'scatter', mode: 'lines', line: { color: t.muted, width: 1.2 } });
    if (sp.sa) data.push({ x: sp.freq, y: sp.sa, name: 'seasonally adjusted', type: 'scatter', mode: 'lines', line: { color: t.blue, width: 1.6 } });
    if (sp.irr) data.push({ x: sp.freq, y: sp.irr, name: 'irregular', type: 'scatter', mode: 'lines', line: { color: t.purple, width: 1.2 } });
    const shapes: Partial<Shape>[] = [];
    const k = Math.floor(b.period / 2);
    for (let i = 1; i <= k; i++) {
      shapes.push({ type: 'line', x0: i / b.period, x1: i / b.period, yref: 'paper', y0: 0, y1: 1, line: { color: t.orange, width: 1, dash: 'dot' } });
    }
    if (b.period === 12) {
      for (const f of TD_FREQ_MONTHLY) {
        shapes.push({ type: 'line', x0: f, x1: f, yref: 'paper', y0: 0, y1: 1, line: { color: t.green, width: 1, dash: 'dash' } });
      }
    }
    const layout: Partial<Layout> = {
      xaxis: { title: { text: `cycles per ${b.period === 12 ? 'month' : 'quarter'}` }, range: [0, 0.5] },
      yaxis: { title: { text: 'decibels' } },
      shapes,
      hovermode: 'x unified',
    };
    return { data, layout };
  }, [sp, b.period, t]);

  if (!sp) return <Note>No spectrum tables in this run (X-13 skips the spectrum for short series).</Note>;

  const peakChip = (label: string, where: string[]) => {
    const w = where.join(' ');
    const bad = /\b(sa|irr)\b/i.test(w);
    return (
      <Chip kind={bad ? 'warn' : w && w !== 'none' ? 'info' : 'ok'} title={`series with a visually significant ${label} peak`}>
        {label}: {w || 'none'}
      </Chip>
    );
  };
  const spc = b.diagnostics.spc;
  const statRow = (key: string) => {
    const d = spc[key];
    if (!d) return null;
    const g = (k: string) => (Array.isArray(d[k]) ? (d[k] as unknown[]).join(' ') : fmt(d[k] as number, 2));
    return (
      <tr key={key}>
        <td>{key.replace('spc', '')}</td>
        <td className="num">{g('t1')}</td>
        <td className="num">{g('t2')}</td>
        {[1, 2, 3, 4, 5].map((i) => (
          <td key={i} className="num">{g(`s${i}`)}</td>
        ))}
        <td>{String(d['dom'] ?? '')}</td>
      </tr>
    );
  };

  return (
    <div>
      <div className="row">
        {peakChip('seasonal peaks', sp.peaks.seas)}
        {peakChip('trading-day peaks', sp.peaks.td)}
        <span className="muted">Tukey: seasonal {sp.peaks.tukey_seas.join(' ') || 'none'} · TD {sp.peaks.tukey_td.join(' ') || 'none'}</span>
      </div>
      <Plot data={data} layout={layout} height={380} />
      <p className="muted">Dotted orange lines: seasonal frequencies k/{b.period}. Dashed green: trading-day frequencies (0.348, 0.432). A peak in the SA or irregular spectrum at those frequencies means residual seasonality / calendar effects.</p>
      <h3>X-13 peak statistics (t = trading day, s = seasonal; values are peak heights in stars/6 dB units as reported in udg)</h3>
      <div className="scroll">
        <table className="grid">
          <thead>
            <tr>
              <th>spectrum</th>
              <th className="num">t1</th>
              <th className="num">t2</th>
              {[1, 2, 3, 4, 5].map((i) => (
                <th key={i} className="num">s{i}</th>
              ))}
              <th>dom</th>
            </tr>
          </thead>
          <tbody>{['spcori', 'spcsa', 'spcirr', 'spcrsd'].map(statRow)}</tbody>
        </table>
      </div>
      <KV items={[['spectrum type', String(b.udg['spectype'] ?? '')], ['start', String(b.udg['startspec'] ?? '')], ['n frequencies', String(b.udg['nspecfreq'] ?? '')]]} />
    </div>
  );
}
