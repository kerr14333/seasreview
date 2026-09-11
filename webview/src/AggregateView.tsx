import { useMemo, useState } from 'react';
import type { Data, Layout } from 'plotly.js';
import type { AggregatePayload, Num, RevisionContrib } from '../../shared/types';
import { post } from './vscode';
import { Plot } from './Plot';
import { theme } from './theme';
import { Flags, KV, Note, Tabs } from './ui';
import { fmt, lastYears, tail } from './util';
import { VintageSelect } from './App';
import { Output } from './tabs/Output';

type Measure = 'mom' | 'mom_pct' | 'seasonal' | 'revision_history' | 'revision_vintage';
type Tab = 'contrib' | 'direct' | 'output';

const MEASURE_LABEL: Record<Measure, string> = {
  mom: 'month-on-month change of SA (level)',
  mom_pct: 'month-on-month change of SA (percentage points of aggregate growth)',
  seasonal: 'seasonal amount (NSA − SA, level)',
  revision_history: 'revision of SA, final − concurrent (history spec, level)',
  revision_vintage: 'revision of SA vs previous vintage (level)',
};

export function AggregateView({ p }: { p: AggregatePayload }) {
  const a = p.aggregate;
  const t = theme();
  const [tab, setTab] = useState<Tab>('contrib');
  const [measure, setMeasure] = useState<Measure>('mom');
  const [years, setYears] = useState(3);
  const [topN, setTopN] = useState(8);

  const range = useMemo(() => (years > 0 ? lastYears(a.dates, years) : undefined), [a.dates, years]);
  const dateLayout = useMemo<Partial<Layout>>(() => ({ xaxis: { type: 'date', range }, yaxis: {} }), [range]);

  const levels = useMemo<Data[]>(
    () => [
      { x: a.dates, y: a.nsa_sum, name: 'NSA sum', type: 'scatter', mode: 'lines', line: { color: t.muted, width: 1 } },
      { x: a.dates, y: a.indirect.sa, name: 'indirect SA (Σ component SA)', type: 'scatter', mode: 'lines', line: { color: t.blue, width: 1.6 } },
      ...(a.direct ? [{ x: a.dates, y: a.direct.sa, name: 'direct SA (seas on the sum)', type: 'scatter', mode: 'lines', line: { color: t.orange, width: 1.4, dash: 'dot' } } as Data] : []),
    ],
    [a, t],
  );
  const diff = useMemo<Data[]>(
    () => [{ x: a.dates, y: a.diff, name: 'direct − indirect', type: 'bar', marker: { color: t.purple } }],
    [a.dates, a.diff, t.purple],
  );

  const contrib = useMemo(() => {
    let dates: string[] = a.dates;
    let comps: Record<string, Num[]>;
    let total: Num[];
    let direct: Num[] | null = null;
    if (measure === 'mom') {
      comps = a.contrib.mom;
      total = a.contrib.mom_total;
      if (a.direct) direct = a.direct.sa.map((v, i) => (i === 0 || v === null || a.direct!.sa[i - 1] === null ? null : v - a.direct!.sa[i - 1]!));
    } else if (measure === 'mom_pct') {
      comps = a.contrib.mom_pct;
      total = a.contrib.mom_total.map((v, i) => (i === 0 || v === null || a.indirect.sa[i - 1] === null ? null : (v / a.indirect.sa[i - 1]!) * 100));
      if (a.direct) direct = a.direct.sa.map((v, i) => (i === 0 || v === null || a.direct!.sa[i - 1] === null ? null : ((v - a.direct!.sa[i - 1]!) / a.direct!.sa[i - 1]!) * 100));
    } else if (measure === 'seasonal') {
      comps = a.contrib.seasonal;
      total = a.contrib.seasonal_total;
      if (a.direct) direct = a.direct.seasonal_amount;
    } else {
      const r: RevisionContrib | null = measure === 'revision_history' ? a.contrib.revision_history : a.contrib.revision_vintage;
      if (!r) return null;
      dates = r.dates;
      comps = r.components;
      total = r.indirect;
      direct = r.direct;
    }
    return { dates, comps, total, direct };
  }, [a, measure]);

  const stacked = useMemo<{ data: Data[]; layout: Partial<Layout> }>(() => {
    if (!contrib) return { data: [], layout: {} };
    const { dates, comps, total, direct } = contrib;
    // Rank components by recent absolute contribution; bucket the rest as "others".
    const recent = tail(dates, 24).length;
    const ranked = Object.entries(comps)
      .map(([id, v]) => ({ id, score: tail(v, recent).reduce<number>((s, x) => s + Math.abs(x ?? 0), 0) }))
      .sort((x, y) => y.score - x.score);
    const keep = ranked.slice(0, topN).map((r) => r.id);
    const rest = ranked.slice(topN).map((r) => r.id);
    const data: Data[] = keep.map((id, i) => ({ x: dates, y: comps[id], name: id, type: 'bar', marker: { color: t.palette[i % t.palette.length] } }));
    if (rest.length) {
      const others = dates.map((_, k) => rest.reduce<number | null>((s, id) => (comps[id][k] === null ? s : (s ?? 0) + (comps[id][k] as number)), null));
      data.push({ x: dates, y: others, name: `others (${rest.length})`, type: 'bar', marker: { color: 'rgba(128,128,128,0.5)' } });
    }
    data.push({ x: dates, y: total, name: 'aggregate (indirect)', type: 'scatter', mode: 'lines+markers', marker: { size: 5, color: t.fg }, line: { color: t.fg, width: 1 } });
    if (direct) data.push({ x: dates, y: direct, name: 'aggregate (direct)', type: 'scatter', mode: 'markers', marker: { size: 6, color: t.orange, symbol: 'diamond-open' } });
    const r = years > 0 ? lastYears(dates, years) : undefined;
    return { data, layout: { barmode: 'relative', xaxis: { type: 'date', range: r }, yaxis: {}, hovermode: 'x unified' } };
  }, [contrib, topN, years, t]);

  const tableRows = useMemo(() => {
    if (!contrib) return [];
    const { dates, comps, total, direct } = contrib;
    const ids = Object.keys(comps);
    const n = Math.min(13, dates.length);
    return dates.slice(-n).map((d, i0) => {
      const i = dates.length - n + i0;
      return { d, vals: ids.map((id) => comps[id][i]), total: total[i], direct: direct ? direct[i] : null };
    }).reverse();
  }, [contrib]);

  if (a.status !== 'ok') {
    return (
      <div>
        <h1>Σ {a.id}</h1>
        <p className="err">{a.error}</p>
      </div>
    );
  }

  return (
    <div>
      <h1>
        Σ {a.id}
        <VintageSelect vintages={p.vintages} value={p.vintage} onChange={(v) => post({ type: 'loadVintage', vintage: v })} />
        <span className="muted">
          {a.components.length} components · {a.dates[0]} to {a.dates[a.dates.length - 1]}
          {a.direct ? ` · direct: ${a.direct.method.toUpperCase()} ${a.direct.arima ?? ''}` : ''}
        </span>
        <span className="grow" />
        <a onClick={() => post({ type: 'openSummary', vintage: p.vintage })}>summary</a>
      </h1>
      <div className="row">
        {a.components.map((c) => (
          <a key={c} onClick={() => post({ type: 'openSeries', vintage: p.vintage, id: c })}>
            {c}
          </a>
        ))}
        {a.missing_components.length > 0 && <span className="err">missing: {a.missing_components.join(', ')}</span>}
        {a.direct && <Flags flags={a.direct.flags} />}
        {a.direct_error && <span className="err">direct run failed: {a.direct_error}</span>}
      </div>
      <Tabs tabs={[{ id: 'contrib', label: 'Contributions' }, { id: 'direct', label: 'Direct vs indirect' }, { id: 'output', label: 'Direct X-13 output' }]} active={tab} onChange={setTab} />

      {tab === 'direct' && (
        <div>
          <div className="row">
            <select value={years} onChange={(e) => setYears(Number(e.target.value))}>
              <option value={0}>full span</option>
              <option value={3}>last 3 years</option>
              <option value={5}>last 5 years</option>
              <option value={10}>last 10 years</option>
            </select>
          </div>
          <h3>Levels</h3>
          <Plot data={levels} layout={dateLayout} height={340} />
          <h3>Direct minus indirect SA</h3>
          <Plot data={diff} layout={dateLayout} height={220} />
          {a.direct && (
            <KV
              items={[
                ['mean |direct − indirect|', fmt(a.diff.filter((x): x is number => x !== null).reduce((s, x) => s + Math.abs(x), 0) / Math.max(1, a.diff.filter((x) => x !== null).length), 3)],
                ['direct method', a.direct.method],
                ['direct ARIMA', a.direct.arima ?? ''],
              ]}
            />
          )}
          <Note>Indirect = Σ component SA; direct = one seas() run on the NSA sum. Large or seasonal-looking gaps mean the components' seasonal patterns do not add up to the aggregate's, usually because of differing transforms, outliers, or calendar effects.</Note>
        </div>
      )}

      {tab === 'contrib' && (
        <div>
          <div className="row">
            <select value={measure} onChange={(e) => setMeasure(e.target.value as Measure)}>
              {(Object.keys(MEASURE_LABEL) as Measure[]).map((m) => (
                <option key={m} value={m} disabled={(m === 'revision_history' && !a.contrib.revision_history) || (m === 'revision_vintage' && !a.contrib.revision_vintage)}>
                  {MEASURE_LABEL[m]}
                </option>
              ))}
            </select>
            <select value={years} onChange={(e) => setYears(Number(e.target.value))}>
              <option value={0}>full span</option>
              <option value={2}>last 2 years</option>
              <option value={3}>last 3 years</option>
              <option value={5}>last 5 years</option>
            </select>
            <select value={topN} onChange={(e) => setTopN(Number(e.target.value))}>
              {[4, 6, 8, 12, 20, 50].map((n) => (
                <option key={n} value={n}>
                  top {n} components
                </option>
              ))}
            </select>
            {measure === 'revision_vintage' && a.contrib.revision_vintage && <span className="muted">vs {a.contrib.revision_vintage.prev_vintage}</span>}
          </div>
          {contrib ? (
            <>
              <Plot data={stacked.data} layout={stacked.layout} height={400} />
              <h3>Last {tableRows.length} periods</h3>
              <div className="scroll">
                <table className="grid">
                  <thead>
                    <tr>
                      <th>period</th>
                      {Object.keys(contrib.comps).map((id) => (
                        <th key={id} className="num">{id}</th>
                      ))}
                      <th className="num">indirect</th>
                      {contrib.direct && <th className="num">direct</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map((r) => (
                      <tr key={r.d}>
                        <td>{r.d}</td>
                        {r.vals.map((v, i) => (
                          <td key={i} className="num">{fmt(v, 2)}</td>
                        ))}
                        <td className="num"><b>{fmt(r.total, 2)}</b></td>
                        {contrib.direct && <td className="num">{fmt(r.direct, 2)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <Note>{measure === 'revision_history' ? 'No history-spec results for the components (run with history on).' : 'No previous vintage to compare against.'}</Note>
          )}
        </div>
      )}

      {tab === 'output' && (a.direct ? <Output vintage={p.vintage} id={`${a.id}.direct`} sub="aggregates" /> : <Note>No direct run.</Note>)}
    </div>
  );
}
