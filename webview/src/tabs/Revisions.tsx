import { useEffect, useMemo, useState } from 'react';
import type { Data, Layout } from 'plotly.js';
import type { DriftRow, History, SeriesPayload, VintageSeriesItem } from '../../../shared/types';
import { onMessage, post } from '../vscode';
import { Plot } from '../Plot';
import { ramp, theme } from '../theme';
import { KV, Note, Chip } from '../ui';
import { fmt, fmtP, lastYears, mean, maxAbs } from '../util';

type Measure = 'sa' | 'chng' | 'sf' | 'trend';
const MEASURES: { id: Measure; label: string; conc: keyof History; fin: keyof History; rev: keyof History }[] = [
  { id: 'sa', label: 'seasonally adjusted', conc: 'sa_conc', fin: 'sa_final', rev: 'sa_rev' },
  { id: 'chng', label: 'month-on-month change of SA', conc: 'chng_conc', fin: 'chng_final', rev: 'chng_rev' },
  { id: 'sf', label: 'seasonal factor', conc: 'sf_conc', fin: 'sf_final', rev: 'sf_rev' },
  { id: 'trend', label: 'trend', conc: 'trend_conc', fin: 'trend_final', rev: 'trend_rev' },
];

export function Revisions({ p }: { p: SeriesPayload }) {
  const b = p.bundle;
  return (
    <div>
      <h2>Within-run revisions (X-13 history spec)</h2>
      {b.history ? <HistoryBlock h={b.history} mode={b.mode} /> : <Note>This run had the history spec off. Re-run with history on to see concurrent-vs-final revisions.</Note>}
      <h2>Across stored vintages</h2>
      <VintageBlock p={p} />
    </div>
  );
}

function HistoryBlock({ h, mode }: { h: History; mode: 'mult' | 'add' }) {
  const t = theme();
  const [measure, setMeasure] = useState<Measure>('sa');
  const m = MEASURES.find((x) => x.id === measure)!;
  const conc = h[m.conc] as (number | null)[];
  const fin = h[m.fin] as (number | null)[];
  const rev = h[m.rev] as (number | null)[];
  const unit = measure === 'sa' || measure === 'trend' ? (h.rev_units === 'pct' ? '% revision' : 'level revision') : measure === 'chng' ? 'pp revision' : 'revision';

  const lines = useMemo<Data[]>(
    () => [
      { x: h.dates, y: conc, name: 'concurrent estimate', type: 'scatter', mode: 'lines+markers', marker: { size: 4 }, line: { color: t.orange, width: 1.2 } },
      { x: h.dates, y: fin, name: 'final (latest) estimate', type: 'scatter', mode: 'lines', line: { color: t.blue, width: 1.6 } },
    ],
    [h.dates, conc, fin, t.orange, t.blue],
  );
  const bars = useMemo<Data[]>(
    () => [{ x: h.dates, y: rev, name: unit, type: 'bar', marker: { color: rev.map((v) => ((v ?? 0) >= 0 ? t.green : t.red)) } }],
    [h.dates, rev, unit, t.green, t.red],
  );
  const layoutX: Partial<Layout> = { xaxis: { type: 'date' }, yaxis: {} };
  const absRev = rev.map((v) => (v === null ? null : Math.abs(v)));

  return (
    <div>
      <div className="row">
        <select value={measure} onChange={(e) => setMeasure(e.target.value as Measure)}>
          {MEASURES.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
        <span className="muted">
          {h.dates[0]} to {h.dates[h.dates.length - 1]} · {h.summary.n} concurrent estimates · units for SA/trend: {h.rev_units === 'pct' ? 'percent' : 'level'} ({mode === 'mult' ? 'multiplicative' : 'additive'} adjustment)
        </span>
      </div>
      <div className="cols">
        <div>
          <h3>Concurrent vs final: {m.label}</h3>
          <Plot data={lines} layout={layoutX} height={300} />
        </div>
        <div>
          <h3>Revision (final − concurrent), {unit}</h3>
          <Plot data={bars} layout={layoutX} height={300} />
        </div>
      </div>
      <KV
        items={[
          ['mean |revision|', fmt(mean(absRev), 3)],
          ['mean revision (bias)', fmt(mean(rev), 3)],
          ['max |revision|', fmt(maxAbs(rev), 3)],
          ['SA: mean |rev| (X-13 units)', fmt(h.summary.mean_abs_rev, 3)],
          ['SA: mean |rev| in levels', fmt(h.summary.mean_abs_rev_level, 3)],
          ['SA change: mean |rev| (pp)', fmt(h.summary.mean_abs_chng_rev, 3)],
        ]}
      />
    </div>
  );
}

function VintageBlock({ p }: { p: SeriesPayload }) {
  const t = theme();
  const id = p.bundle.id;
  const [items, setItems] = useState<VintageSeriesItem[] | null>(null);
  const [mode, setMode] = useState<'overlay' | 'diff'>('overlay');
  const [what, setWhat] = useState<'sa' | 'seasonal' | 'trend'>('sa');
  const [years, setYears] = useState(4);

  useEffect(() => {
    const off = onMessage((msg) => {
      if (msg.type === 'vintageSeries' && msg.id === id) setItems(msg.items);
    });
    post({ type: 'loadVintageSeries', id });
    return off;
  }, [id, p.vintages.length]);

  const data = useMemo<Data[]>(() => {
    if (!items || !items.length) return [];
    const colors = ramp(items.length, t.blue);
    if (mode === 'overlay') {
      return items.map((it, i) => ({
        x: it.dates,
        y: it[what],
        name: it.vintage,
        type: 'scatter',
        mode: 'lines',
        line: { color: colors[i], width: i === items.length - 1 ? 2 : 1 },
      }));
    }
    const latest = items[items.length - 1];
    const lookup = new Map(latest.dates.map((d, i) => [d, latest[what][i]] as const));
    return items.slice(0, -1).map((it, i) => ({
      x: it.dates,
      y: it.dates.map((d, k) => {
        const a = lookup.get(d);
        const b = it[what][k];
        return a === undefined || a === null || b === null ? null : a - b;
      }),
      name: `${latest.vintage} − ${it.vintage}`,
      type: 'scatter',
      mode: 'lines+markers',
      marker: { size: 4 },
      line: { color: colors[i], width: 1.2 },
    }));
  }, [items, mode, what, t.blue]);

  const layout = useMemo<Partial<Layout>>(() => {
    const l: Partial<Layout> = { xaxis: { type: 'date' }, yaxis: {}, hovermode: 'x unified' };
    if (items?.length && years > 0) {
      const r = lastYears(items[items.length - 1].dates, years);
      if (r) l.xaxis = { ...l.xaxis, range: r };
    }
    return l;
  }, [items, years]);

  if (p.vintages.length < 2) return <Note>Only one vintage stored. Run the next month to compare.</Note>;
  return (
    <div>
      <div className="row">
        <select value={what} onChange={(e) => setWhat(e.target.value as typeof what)}>
          <option value="sa">seasonally adjusted</option>
          <option value="seasonal">seasonal component</option>
          <option value="trend">trend</option>
        </select>
        <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="overlay">overlay vintages</option>
          <option value="diff">latest minus each vintage</option>
        </select>
        <select value={years} onChange={(e) => setYears(Number(e.target.value))}>
          <option value={0}>full span</option>
          <option value={2}>last 2 years</option>
          <option value={4}>last 4 years</option>
          <option value={8}>last 8 years</option>
        </select>
        <span className="muted">{items ? `${items.length} vintages` : 'loading…'}</span>
      </div>
      <Plot data={data} layout={layout} height={340} />
      <h3>Model and diagnostics by vintage</h3>
      <DriftTable rows={p.driftRows} current={p.vintage} />
    </div>
  );
}

function DriftTable({ rows, current }: { rows: DriftRow[]; current: string }) {
  if (!rows.length) return <p className="muted">no drift data (run sr_drift)</p>;
  const c = (r: DriftRow, k: keyof NonNullable<DriftRow['changed']>) => (r.changed?.[k] ? 'changed' : '');
  return (
    <div className="scroll">
      <table className="grid">
        <thead>
          <tr>
            <th>vintage</th>
            <th>end</th>
            <th>method</th>
            <th>transform</th>
            <th>ARIMA</th>
            <th>outliers</th>
            <th className="num">AICc</th>
            <th className="num">M7</th>
            <th className="num">Q</th>
            <th className="num">QS(SA) p</th>
            <th className="num">mean |rev|</th>
            <th>flags</th>
            <th>spec</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.vintage} style={r.vintage === current ? { fontWeight: 600 } : undefined}>
              <td>{r.vintage}</td>
              <td>{r.end ?? ''}</td>
              <td className={c(r, 'method')}>{r.method ?? r.status}</td>
              <td className={c(r, 'transform')}>{r.transform ?? ''}</td>
              <td className={`mono ${c(r, 'arima')}`}>{r.arima ?? ''}</td>
              <td className={c(r, 'outliers')} title={(r.outliers ?? []).join('\n')}>
                {r.n_outliers ?? ''}
                {r.changed?.outliers_added?.length ? <Chip kind="warn">+{r.changed.outliers_added.join(' ')}</Chip> : null}
                {r.changed?.outliers_removed?.length ? <Chip kind="info">−{r.changed.outliers_removed.join(' ')}</Chip> : null}
              </td>
              <td className="num">{fmt(r.aicc, 1)}</td>
              <td className="num">{fmt(r.m7, 2)}</td>
              <td className="num">{fmt(r.q, 2)}</td>
              <td className="num">{fmtP(r.qs_sa_p)}</td>
              <td className="num">{fmt(r.hist_mean_abs_rev, 2)}</td>
              <td>{(r.flags ?? []).join(' ')}</td>
              <td className={c(r, 'spec_hash')} title={r.spec_hash}>
                {r.changed?.spec_hash ? 'changed' : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
