import { useMemo, useState } from 'react';
import type { Data, Layout, Shape } from 'plotly.js';
import type { Num, ParamHistory, SeriesPayload } from '../../../shared/types';
import { post } from '../vscode';
import { Plot } from '../Plot';
import { theme, withAlpha } from '../theme';
import { KV, Note } from '../ui';
import { fmt } from '../util';

/**
 * How the model's parameters move as data accumulate, with the model held
 * fixed. Three sources: X-13's history spec (ARMA, trading-day, likelihood
 * and out-of-sample forecast errors on expanding spans, always available when
 * history is on), an on-demand full re-estimation (every coefficient with
 * standard errors, expanding or rolling windows), and the full-sample
 * estimates stored per vintage.
 */
export function Parameters({ p }: { p: SeriesPayload }) {
  const [changePoint, setChangePoint] = useState('');
  const b = p.bundle;
  const hp = b.history?.params ?? null;
  return (
    <div>
      <div className="row">
        <label className="check">
          change point
          <input type="text" placeholder="YYYY-MM" value={changePoint} onChange={(e) => setChangePoint(e.target.value.trim())} style={{ width: 80 }} />
        </label>
        <span className="muted">a vertical marker on every chart; the full re-estimation table then compares windows ending before and after it</span>
      </div>

      <h2>Full re-estimation of the frozen model</h2>
      <FullReestimation p={p} changePoint={changePoint} />

      <h2>X-13 history spec: expanding spans</h2>
      {hp ? <X13Paths hp={hp} dates={b.history!.dates} changePoint={changePoint} mode={b.mode} /> : <Note>Run with history on to get X-13's ARMA / trading-day / likelihood / forecast-error paths.</Note>}

      <h2>Full-sample estimates by vintage</h2>
      <VintageCoefs p={p} />
    </div>
  );
}

function vline(x: string | undefined, color: string): Partial<Shape>[] {
  if (!x || !/^\d{4}-\d{2}$/.test(x)) return [];
  return [{ type: 'line', x0: x, x1: x, yref: 'paper', y0: 0, y1: 1, line: { color, width: 1.5, dash: 'dash' } }];
}

// ---- X-13 history paths ----------------------------------------------------------

function X13Paths({ hp, dates, changePoint, mode }: { hp: NonNullable<SeriesPayload['bundle']['history']>['params'] & object; dates: string[]; changePoint: string; mode: string }) {
  const t = theme();
  const shapes = vline(changePoint, t.red);
  const lines = (obj: Record<string, Num[]> | null, title: string) => {
    if (!obj || !Object.keys(obj).length) return null;
    const data: Data[] = Object.entries(obj).map(([name, y], i) => ({ x: dates, y, name, type: 'scatter', mode: 'lines', line: { color: t.palette[i % t.palette.length], width: 1.5 } }));
    return (
      <div>
        <h3>{title}</h3>
        <Plot data={data} layout={{ xaxis: { type: 'date' }, yaxis: {}, shapes }} height={260} />
      </div>
    );
  };
  const lk: Data[] = [];
  if (hp.aicc) lk.push({ x: dates, y: hp.aicc, name: 'AICc', type: 'scatter', mode: 'lines', line: { color: t.blue } });
  const fc = hp.fcst ? Object.values(hp.fcst) : [];
  const fcData: Data[] = fc.filter((f) => f.error).map((f, i) => ({ x: dates, y: f.error!, name: `${f.lead}-step ahead forecast error`, type: 'bar', marker: { color: withAlpha(i === 0 ? t.orange : t.purple, 0.7) } }));
  const fcStats = fc.filter((f) => f.error).map((f) => {
    const e = f.error!.filter((v): v is number => v !== null);
    const rmse = e.length ? Math.sqrt(e.reduce((s, v) => s + v * v, 0) / e.length) : null;
    const last = e.slice(-12);
    const rmseLast = last.length ? Math.sqrt(last.reduce((s, v) => s + v * v, 0) / last.length) : null;
    return [`${f.lead}-step RMSE all / last 12`, `${fmt(rmse, 3)} / ${fmt(rmseLast, 3)}`] as [string, string];
  });
  return (
    <div>
      <div className="cols">
        {lines(hp.arma, 'ARMA coefficients')}
        {lines(hp.td, 'Trading-day coefficients')}
      </div>
      <div className="cols">
        {fcData.length > 0 && (
          <div>
            <h3>Out-of-sample forecast errors (actual − forecast made at each span end{mode === 'mult' ? ', log scale' : ''})</h3>
            <Plot data={fcData} layout={{ xaxis: { type: 'date' }, yaxis: {}, shapes, barmode: 'group' }} height={260} />
            <KV items={fcStats} />
            <p className="muted">A run of same-signed errors after a date, or errors growing while the ARMA coefficients drift, is the signature of a model that stopped fitting.</p>
          </div>
        )}
        {lk.length > 0 && (
          <div>
            <h3>AICc of the model fitted on each span</h3>
            <Plot data={lk} layout={{ xaxis: { type: 'date' }, yaxis: {}, shapes }} height={260} />
          </div>
        )}
      </div>
    </div>
  );
}

// ---- full re-estimation -----------------------------------------------------------

function FullReestimation({ p, changePoint }: { p: SeriesPayload; changePoint: string }) {
  const t = theme();
  const ph = p.params;
  const [n, setN] = useState(60);
  const [step, setStep] = useState(1);
  const [window, setWindow] = useState<'expanding' | 'rolling'>('expanding');
  const [width, setWidth] = useState(120);
  const [selected, setSelected] = useState<string>('');

  const names = useMemo(() => (ph ? Object.keys(ph.coef) : []), [ph]);
  const current = selected && names.includes(selected) ? selected : names[0];

  const coefPlot = useMemo<{ data: Data[]; layout: Partial<Layout> } | null>(() => {
    if (!ph || !current) return null;
    const c = ph.coef[current];
    const hi = c.est.map((e, i) => (e === null || c.se[i] === null ? null : e + 2 * c.se[i]!));
    const lo = c.est.map((e, i) => (e === null || c.se[i] === null ? null : e - 2 * c.se[i]!));
    const data: Data[] = [
      { x: ph.dates, y: hi, type: 'scatter', mode: 'lines', line: { width: 0 }, showlegend: false, hoverinfo: 'skip' },
      { x: ph.dates, y: lo, type: 'scatter', mode: 'lines', line: { width: 0 }, fill: 'tonexty', fillcolor: withAlpha(t.blue, 0.18), name: '±2 s.e.' },
      { x: ph.dates, y: c.est, type: 'scatter', mode: 'lines+markers', marker: { size: 4 }, line: { color: t.blue, width: 1.6 }, name: current },
    ];
    // The full-sample value as a reference line.
    const last = [...c.est].reverse().find((v) => v !== null);
    const shapes = vline(changePoint, t.red);
    if (last !== undefined && last !== null) shapes.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: last, y1: last, line: { color: t.muted, width: 1, dash: 'dot' } });
    return { data, layout: { xaxis: { type: 'date', title: { text: 'window end' } }, yaxis: {}, shapes } };
  }, [ph, current, changePoint, t]);

  const fitPlot = useMemo<Data[]>(() => {
    if (!ph) return [];
    return [
      { x: ph.dates, y: ph.resid_sd, name: 'residual s.d.', type: 'scatter', mode: 'lines+markers', marker: { size: 4 }, line: { color: t.purple } },
      { x: ph.dates, y: ph.lbq_p, name: 'Ljung-Box p (lag 24)', type: 'scatter', mode: 'lines+markers', marker: { size: 4 }, line: { color: t.green }, yaxis: 'y2' },
    ];
  }, [ph, t]);

  const table = useMemo(() => {
    if (!ph) return [];
    const cp = /^\d{4}-\d{2}$/.test(changePoint) ? changePoint : null;
    const idxBefore = cp ? ph.dates.map((d, i) => (d < cp ? i : -1)).filter((i) => i >= 0) : [];
    const idxAfter = cp ? ph.dates.map((d, i) => (d >= cp ? i : -1)).filter((i) => i >= 0) : [];
    const mean = (xs: Num[], idx: number[]) => {
      const v = idx.map((i) => xs[i]).filter((x): x is number => x !== null);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    return names.map((name) => {
      const c = ph.coef[name];
      const lastI = [...c.est.keys()].reverse().find((i) => c.est[i] !== null);
      const firstI = c.est.findIndex((v) => v !== null);
      const est = lastI === undefined ? null : c.est[lastI];
      const se = lastI === undefined ? null : c.se[lastI];
      const range = c.est.filter((v): v is number => v !== null);
      const before = mean(c.est, idxBefore);
      const after = mean(c.est, idxAfter);
      return {
        name,
        est,
        se,
        first: firstI >= 0 ? c.est[firstI] : null,
        min: range.length ? Math.min(...range) : null,
        max: range.length ? Math.max(...range) : null,
        before,
        after,
        shiftSe: before !== null && after !== null && se ? (after - before) / se : null,
      };
    });
  }, [ph, names, changePoint]);

  return (
    <div>
      <div className="row">
        <select value={window} onChange={(e) => setWindow(e.target.value as 'expanding' | 'rolling')}>
          <option value="expanding">expanding windows (from the first observation)</option>
          <option value="rolling">rolling windows (fixed length)</option>
        </select>
        {window === 'rolling' && (
          <label className="check">
            width
            <input type="text" value={width} onChange={(e) => setWidth(Number(e.target.value) || 120)} style={{ width: 50 }} />
          </label>
        )}
        <label className="check">
          windows
          <input type="text" value={n} onChange={(e) => setN(Number(e.target.value) || 60)} style={{ width: 50 }} />
        </label>
        <label className="check">
          every
          <input type="text" value={step} onChange={(e) => setStep(Number(e.target.value) || 1)} style={{ width: 40 }} /> periods
        </label>
        <button className="primary" disabled={!!p.paramsRunning} onClick={() => post({ type: 'runParams', id: p.bundle.id, vintage: p.vintage, n, step, window, width })}>
          {p.paramsRunning ? 'running…' : ph ? 'Re-estimate' : 'Estimate parameter history'}
        </button>
        {ph && (
          <span className="muted">
            {ph.window}
            {ph.window === 'rolling' ? ` (${ph.width})` : ''} · every {ph.step} · {ph.dates.length} windows · model {ph.model} · run {ph.run_at}
          </span>
        )}
      </div>
      {!ph ? (
        <Note>
          Nothing computed yet for this series and vintage. The button freezes the model at its full-sample form (ARIMA orders, regressors including detected outliers, transformation) and re-estimates it on the chosen windows in R (about half a second per window, spread over the worker cluster).
        </Note>
      ) : (
        <>
          {ph.errors.some((e) => e) && <p className="err">{ph.errors.filter((e) => e).length} window(s) failed: {ph.errors.find((e) => e)?.slice(0, 160)}</p>}
          <div className="row">
            <select value={current} onChange={(e) => setSelected(e.target.value)}>
              {names.map((nm) => (
                <option key={nm} value={nm}>
                  {nm}
                </option>
              ))}
            </select>
          </div>
          <div className="cols">
            <div>
              <h3>{current}: estimate by window end, ±2 s.e. (dotted: full-sample value)</h3>
              {coefPlot && <Plot data={coefPlot.data} layout={coefPlot.layout} height={300} />}
            </div>
            <div>
              <h3>Fit by window: residual s.d. and Ljung-Box p</h3>
              <Plot data={fitPlot} layout={{ xaxis: { type: 'date' }, yaxis: { title: { text: 'residual s.d.' } }, yaxis2: { title: { text: 'p' }, overlaying: 'y', side: 'right', range: [0, 1] }, shapes: vline(changePoint, t.red) }} height={300} />
            </div>
          </div>
          <table className="grid">
            <thead>
              <tr>
                <th>coefficient</th>
                <th className="num">latest</th>
                <th className="num">s.e.</th>
                <th className="num">first window</th>
                <th className="num">min</th>
                <th className="num">max</th>
                {changePoint && <th className="num">mean before</th>}
                {changePoint && <th className="num">mean after</th>}
                {changePoint && <th className="num">shift / s.e.</th>}
              </tr>
            </thead>
            <tbody>
              {table.map((r) => (
                <tr key={r.name}>
                  <td className="mono">{r.name}</td>
                  <td className="num">{fmt(r.est, 4)}</td>
                  <td className="num">{fmt(r.se, 4)}</td>
                  <td className="num">{fmt(r.first, 4)}</td>
                  <td className="num">{fmt(r.min, 4)}</td>
                  <td className="num">{fmt(r.max, 4)}</td>
                  {changePoint && <td className="num">{fmt(r.before, 4)}</td>}
                  {changePoint && <td className="num">{fmt(r.after, 4)}</td>}
                  {changePoint && <td className={`num ${Math.abs(r.shiftSe ?? 0) > 2 ? 'bad' : ''}`}>{fmt(r.shiftSe, 2)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">
            "shift / s.e." compares the mean estimate over windows ending after the change point with those ending before, in units of the latest standard error. Values beyond ±2 mean the parameter moved more than its uncertainty. With rolling windows the two groups do not share data.
          </p>
        </>
      )}
    </div>
  );
}

// ---- by vintage --------------------------------------------------------------------

function VintageCoefs({ p }: { p: SeriesPayload }) {
  const t = theme();
  const vc = p.vintageCoefs;
  const names = useMemo(() => {
    const s = new Set<string>();
    for (const v of vc) for (const k of Object.keys(v.coef)) s.add(k);
    return [...s];
  }, [vc]);
  const [selected, setSelected] = useState('');
  const current = selected && names.includes(selected) ? selected : names[0];
  const data = useMemo<Data[]>(() => {
    if (!current) return [];
    const est = vc.map((v) => v.coef[current]?.est ?? null);
    const se = vc.map((v) => v.coef[current]?.se ?? null);
    return [
      {
        x: vc.map((v) => v.vintage),
        y: est,
        type: 'scatter',
        mode: 'lines+markers',
        name: current,
        line: { color: t.orange },
        error_y: { type: 'data', array: se.map((s) => (s === null ? 0 : 2 * s)), visible: true, color: withAlpha(t.orange, 0.6) },
      },
    ];
  }, [vc, current, t]);
  if (vc.length < 2) return <Note>Only one vintage stored; run the next month to see estimates move as data come in.</Note>;
  const modelChanged = new Set(vc.map((v) => v.arima)).size > 1;
  return (
    <div>
      <div className="row">
        <select value={current} onChange={(e) => setSelected(e.target.value)}>
          {names.map((nm) => (
            <option key={nm} value={nm}>
              {nm}
            </option>
          ))}
        </select>
        {modelChanged && <span className="err">ARIMA orders differ across vintages ({[...new Set(vc.map((v) => v.arima))].join(' / ')}), so these are not like-for-like.</span>}
      </div>
      <Plot data={data} layout={{ xaxis: { type: 'category', title: { text: 'vintage' } }, yaxis: {} }} height={260} />
      <div className="scroll">
        <table className="grid">
          <thead>
            <tr>
              <th>coefficient</th>
              {vc.map((v) => (
                <th key={v.vintage} className="num">{v.vintage}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {names.map((nm) => (
              <tr key={nm}>
                <td className="mono">{nm}</td>
                {vc.map((v) => (
                  <td key={v.vintage} className="num" title={`s.e. ${fmt(v.coef[nm]?.se, 4)}`}>
                    {fmt(v.coef[nm]?.est, 4)}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <td>ARIMA</td>
              {vc.map((v) => (
                <td key={v.vintage} className="num mono">{v.arima}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="muted">Hover a cell for its standard error. Bars on the chart are ±2 s.e.</p>
    </div>
  );
}
