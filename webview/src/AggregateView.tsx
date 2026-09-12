import { useMemo, useState } from 'react';
import type { Data, Layout } from 'plotly.js';
import type { Aggregate, AggregatePayload, Num, ResidualSeasonality, RevisionContrib } from '../../shared/types';
import { Chip } from './ui';
import { fmtP } from './util';
import { post } from './vscode';
import { Plot } from './Plot';
import { theme } from './theme';
import { Flags, KV, Note, Tabs } from './ui';
import { fmt, lastMonths, lastYears, tail } from './util';
import { VintageSelect } from './App';
import { Output } from './tabs/Output';

type Measure = 'mom' | 'mom_pct' | 'seasonal' | 'revision_history' | 'revision_vintage';
type Tab = 'contrib' | 'direct' | 'residual' | 'output';

const MEASURE_LABEL: Record<Measure, string> = {
  mom: 'month-on-month change of SA (level)',
  mom_pct: 'month-on-month change of SA (percentage points of aggregate growth)',
  seasonal: 'seasonal amount (NSA − SA, level)',
  revision_history: 'revision of SA, final − concurrent (history spec, level)',
  revision_vintage: 'revision of SA vs previous vintage (level)',
};

/**
 * Is there seasonality left in the aggregate? X-13 was run on the indirect SA
 * (and the direct SA, and the NSA sum for reference) as if each were an input
 * series; the QS test, spectral peaks and X-11 F-tests of those runs are the
 * verdict.
 */
function ResidualSeasonalityTab({ a }: { a: Aggregate }) {
  const t = theme();
  const rs = a.residual_seasonality;
  if (!rs) return <Note>No residual-seasonality diagnostics stored (re-run this vintage with the current package).</Note>;
  const cols: { key: string; label: string; r: ResidualSeasonality | null }[] = [
    { key: 'indirect', label: 'indirect SA (Σ components)', r: rs.indirect },
    { key: 'direct', label: 'direct SA', r: rs.direct },
    { key: 'nsa', label: 'NSA sum (reference: seasonal)', r: rs.nsa },
  ];
  const specData: Data[] = cols
    .filter((c) => c.r?.spectrum)
    .map((c, i) => ({ x: c.r!.spectrum!.freq, y: c.r!.spectrum!.db, name: c.label, type: 'scatter', mode: 'lines', line: { color: [t.blue, t.orange, t.muted][i], width: c.key === 'nsa' ? 1 : 1.6 } }));
  const shapes = [1, 2, 3, 4, 5, 6].map((k) => ({ type: 'line' as const, x0: k / 12, x1: k / 12, yref: 'paper' as const, y0: 0, y1: 1, line: { color: t.orange, width: 1, dash: 'dot' as const } }));
  const pcell = (v: [Num, Num] | null | undefined) => (v ? <span className={(v[1] ?? 1) < 0.01 ? 'bad' : ''}>{fmt(v[0], 2)} (p {fmtP(v[1])})</span> : '');
  const fcell = (v: Num[] | null | undefined) => (v && v.length >= 2 ? `${fmt(v[0], 2)} (${fmt(v[1], 1)}%)` : v && v.length ? fmt(v[0], 2) : '');
  return (
    <div>
      <div className="row">
        {cols.filter((c) => c.r && !c.r.error).map((c) => (
          <Chip key={c.key} kind={c.key === 'nsa' ? undefined : c.r!.flag ? 'warn' : 'ok'}>
            {c.label}: {c.r!.flag ? 'seasonality detected' : 'no residual seasonality'}
          </Chip>
        ))}
      </div>
      <div className="scroll">
        <table className="grid">
          <thead>
            <tr>
              <th>test</th>
              {cols.map((c) => (
                <th key={c.key} className="num">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cols.some((c) => c.r?.error) && (
              <tr>
                <td>X-13 run</td>
                {cols.map((c) => (
                  <td key={c.key} className="num err">{c.r?.error ?? ''}</td>
                ))}
              </tr>
            )}
            <tr>
              <td title="QS statistic on the series itself; p < 0.01 = seasonality">QS (series)</td>
              {cols.map((c) => (
                <td key={c.key} className="num">{pcell(c.r?.qs?.series)}</td>
              ))}
            </tr>
            <tr>
              <td>QS (series, extreme-value adjusted)</td>
              {cols.map((c) => (
                <td key={c.key} className="num">{pcell(c.r?.qs?.series_evadj)}</td>
              ))}
            </tr>
            <tr>
              <td>QS (regARIMA residuals)</td>
              {cols.map((c) => (
                <td key={c.key} className="num">{pcell(c.r?.qs?.residuals)}</td>
              ))}
            </tr>
            <tr>
              <td title="X-13 visually significant peaks at seasonal frequencies; 'ori' = in the series">spectral seasonal peaks</td>
              {cols.map((c) => (
                <td key={c.key} className={`num ${/\bori\b/.test((c.r?.peaks_seas ?? []).join(' ')) ? 'bad' : ''}`}>{(c.r?.peaks_seas ?? []).join(' ') || ''}</td>
              ))}
            </tr>
            <tr>
              <td title="X-11 F-test for stable seasonality on the SI ratios (F, % significance)">F stable seasonality</td>
              {cols.map((c) => (
                <td key={c.key} className="num">{fcell(c.r?.f_stable)}</td>
              ))}
            </tr>
            <tr>
              <td>F moving seasonality</td>
              {cols.map((c) => (
                <td key={c.key} className="num">{fcell(c.r?.f_moving)}</td>
              ))}
            </tr>
            <tr>
              <td>Kruskal-Wallis</td>
              {cols.map((c) => (
                <td key={c.key} className="num">{fcell(c.r?.kruskal_wallis)}</td>
              ))}
            </tr>
            <tr>
              <td title="X-11's combined verdict on identifiable seasonality">identifiable seasonality</td>
              {cols.map((c) => (
                <td key={c.key} className={`num ${c.r?.idseasonal === 'yes' ? 'bad' : ''}`}>{c.r?.idseasonal ?? ''}</td>
              ))}
            </tr>
            <tr>
              <td>M7</td>
              {cols.map((c) => (
                <td key={c.key} className="num">{fmt(c.r?.m7, 2)}</td>
              ))}
            </tr>
            <tr>
              <td>regARIMA model used</td>
              {cols.map((c) => (
                <td key={c.key} className="num mono">{c.r?.arima ?? ''}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <h3>Periodogram of each series (dotted: seasonal frequencies)</h3>
      <Plot data={specData} layout={{ xaxis: { title: { text: 'cycles per month' }, range: [0, 0.5] }, yaxis: { title: { text: 'decibels' } }, shapes }} height={340} />
      <Note>
        A clean indirect adjustment shows no peaks at the dotted frequencies, QS p-values well above 0.01 and "identifiable seasonality: no", while the NSA column shows all of those. If the indirect SA fails but the direct SA passes, residual seasonality is entering through components whose own adjustment leaves seasonality (check their QS flags in the Summary) or through offsetting seasonal patterns that do not cancel in the sum.
      </Note>
    </div>
  );
}

export function AggregateView({ p }: { p: AggregatePayload }) {
  const a = p.aggregate;
  const t = theme();
  const [tab, setTab] = useState<Tab>('contrib');
  const [measure, setMeasure] = useState<Measure>('mom');
  const [years, setYears] = useState(3);
  const [revMonths, setRevMonths] = useState(4);
  const [topN, setTopN] = useState(8);
  const isRevision = measure === 'revision_history' || measure === 'revision_vintage';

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
    const r = isRevision ? (revMonths > 0 ? lastMonths(dates, revMonths) : undefined) : years > 0 ? lastYears(dates, years) : undefined;
    return { data, layout: { barmode: 'relative', xaxis: { type: 'date', range: r }, yaxis: {}, hovermode: 'x unified' } };
  }, [contrib, topN, years, revMonths, isRevision, t]);

  const tableRows = useMemo(() => {
    if (!contrib) return [];
    const { dates, comps, total, direct } = contrib;
    const ids = Object.keys(comps);
    const n = Math.min(isRevision && revMonths > 0 ? revMonths : 13, dates.length);
    return dates.slice(-n).map((d, i0) => {
      const i = dates.length - n + i0;
      return { d, vals: ids.map((id) => comps[id][i]), total: total[i], direct: direct ? direct[i] : null };
    }).reverse();
  }, [contrib, isRevision, revMonths]);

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
      <Tabs
        tabs={[
          { id: 'contrib', label: 'Contributions' },
          { id: 'direct', label: 'Direct vs indirect' },
          { id: 'residual', label: 'Residual seasonality' },
          { id: 'output', label: 'Direct X-13 output' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'residual' && <ResidualSeasonalityTab a={a} />}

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
            {isRevision ? (
              <select value={revMonths} onChange={(e) => setRevMonths(Number(e.target.value))}>
                {[3, 4, 6, 12, 24, 0].map((m) => (
                  <option key={m} value={m}>
                    {m > 0 ? `last ${m} months` : 'full span'}
                  </option>
                ))}
              </select>
            ) : (
              <select value={years} onChange={(e) => setYears(Number(e.target.value))}>
                <option value={0}>full span</option>
                <option value={2}>last 2 years</option>
                <option value={3}>last 3 years</option>
                <option value={5}>last 5 years</option>
              </select>
            )}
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
