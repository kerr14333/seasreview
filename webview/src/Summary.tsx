import { useMemo, useState } from 'react';
import type { DriftRow, IndexRow, SummaryPayload } from '../../shared/types';
import { FLAG_LABELS } from '../../shared/types';
import { post } from './vscode';
import { Chip, Flags, Grid, type Column } from './ui';
import { fmt, fmtP } from './util';
import { VintageSelect } from './App';

interface Row extends IndexRow {
  drift?: DriftRow;
}

export function Summary({ p }: { p: SummaryPayload }) {
  const [filter, setFilter] = useState('');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [changedOnly, setChangedOnly] = useState(false);

  const rows = useMemo<Row[]>(
    () => p.index.rows.map((r) => ({ ...r, drift: p.drift?.[r.id] })),
    [p.index.rows, p.drift],
  );
  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return rows.filter((r) => {
      if (f && !r.id.toLowerCase().includes(f) && !(r.group ?? '').toLowerCase().includes(f) && !(r.arima ?? '').includes(f)) return false;
      if (flaggedOnly && !r.flags.length) return false;
      if (changedOnly && !r.drift?.changed?.any) return false;
      return true;
    });
  }, [rows, filter, flaggedOnly, changedOnly]);

  const hasDrift = !!p.prevVintage && !!p.drift;
  const nFlag = rows.filter((r) => r.flags.length).length;
  const nErr = rows.filter((r) => r.status !== 'ok').length;
  const nChanged = rows.filter((r) => r.drift?.changed?.any).length;
  const anyX11 = rows.some((r) => r.method === 'x11');
  const anyHist = rows.some((r) => r.has_history);

  const changedCls = (k: keyof NonNullable<DriftRow['changed']>) => (r: Row) => (r.drift?.changed?.[k] ? 'changed' : '');
  const cols: Column<Row>[] = [
    { key: 'id', label: 'series', get: (r) => r.id, render: (r) => <b>{r.id}</b> },
    { key: 'group', label: 'group', get: (r) => r.group ?? '' },
    {
      key: 'status',
      label: 'status',
      get: (r) => r.status,
      render: (r) => (r.status === 'ok' ? 'ok' : <span className="err">{r.status}</span>),
      cls: changedCls('status'),
    },
    { key: 'method', label: 'method', get: (r) => r.method ?? '', cls: changedCls('method') },
    { key: 'transform', label: 'transform', get: (r) => r.transform ?? '', cls: changedCls('transform') },
    { key: 'arima', label: 'ARIMA', get: (r) => r.arima ?? '', render: (r) => <span className="mono">{r.arima ?? ''}</span>, cls: changedCls('arima') },
    { key: 'n_outliers', label: 'outliers', get: (r) => r.n_outliers ?? null, num: true, title: 'number of outlier regressors', cls: changedCls('outliers'),
      render: (r) => <span title={(r.outliers ?? []).join('\n')}>{r.n_outliers ?? ''}</span> },
    { key: 'aicc', label: 'AICc', get: (r) => r.aicc ?? null, num: true, render: (r) => fmt(r.aicc, 1) },
    ...(anyX11
      ? [
          { key: 'm7', label: 'M7', get: (r: Row) => r.m7 ?? null, num: true, render: (r: Row) => fmt(r.m7, 2), cls: (r: Row) => ((r.m7 ?? 0) > 1 ? 'bad' : '') },
          { key: 'q', label: 'Q', get: (r: Row) => r.q ?? null, num: true, render: (r: Row) => fmt(r.q, 2), cls: (r: Row) => ((r.q ?? 0) > 1 ? 'bad' : '') },
        ]
      : []),
    { key: 'qs_sa_p', label: 'QS(SA) p', get: (r) => r.qs_sa_p ?? null, num: true, render: (r) => fmtP(r.qs_sa_p), title: 'QS test for residual seasonality in the adjusted series', cls: (r) => ((r.qs_sa_p ?? 1) < 0.01 ? 'bad' : '') },
    { key: 'peaks_seas', label: 'peaks', get: (r) => `${r.peaks_seas ?? ''}/${r.peaks_td ?? ''}`, title: 'spectral peaks: seasonal / trading day (series where found)' },
    ...(anyHist
      ? [{ key: 'hist', label: 'mean |rev|', get: (r: Row) => r.hist_mean_abs_rev ?? null, num: true, render: (r: Row) => fmt(r.hist_mean_abs_rev, 2), title: 'history spec: mean absolute revision of SA (concurrent to final)' }]
      : []),
    ...(hasDrift
      ? [
          {
            key: 'changed',
            label: `Δ vs ${p.prevVintage}`,
            get: (r: Row) => (r.drift?.changed?.any ? 1 : 0),
            num: true,
            render: (r: Row) => {
              const c = r.drift?.changed;
              if (!c) return <span className="muted">new</span>;
              const what = (Object.entries(c) as [string, unknown][])
                .filter(([k, v]) => v === true && k !== 'any')
                .map(([k]) => k);
              return what.length ? <Chip kind="warn">{what.join(', ')}</Chip> : '';
            },
          },
          { key: 'd_aicc', label: 'ΔAICc', get: (r: Row) => r.drift?.delta?.aicc ?? null, num: true, render: (r: Row) => fmt(r.drift?.delta?.aicc, 1) },
        ]
      : []),
    { key: 'flags', label: 'flags', get: (r) => r.flags.join(','), render: (r) => <Flags flags={r.flags} /> },
  ];

  return (
    <div>
      <h1>
        Summary
        <VintageSelect vintages={p.vintages} value={p.vintage} onChange={(v) => post({ type: 'loadVintage', vintage: v })} />
        <span className="muted">
          {rows.length} series · {nFlag} flagged · {nErr} failed{hasDrift ? ` · ${nChanged} changed vs ${p.prevVintage}` : ''}
        </span>
      </h1>
      <div className="row" style={{ margin: '6px 0 10px' }}>
        <input type="text" placeholder="filter id / group / ARIMA" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label className="check">
          <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} /> flagged only
        </label>
        {hasDrift && (
          <label className="check">
            <input type="checkbox" checked={changedOnly} onChange={(e) => setChangedOnly(e.target.checked)} /> changed only
          </label>
        )}
        <span className="grow" />
        {p.aggregates.map((a) => (
          <button key={a} onClick={() => post({ type: 'openAggregate', vintage: p.vintage, id: a })}>
            Σ {a}
          </button>
        ))}
      </div>
      <Grid rows={visible} cols={cols} rowKey={(r) => r.id} onRow={(r) => post({ type: 'openSeries', vintage: p.vintage, id: r.id })} />
      <h3>Flag legend</h3>
      <div className="row">
        {Object.entries(FLAG_LABELS).map(([k, v]) => (
          <span key={k}>
            <Chip kind={k === 'error' || k === 'spec_unsupported' ? 'err' : ['qs_sa', 'peak_seas', 'm7'].includes(k) ? 'warn' : 'info'}>{k}</Chip>
            <span className="muted" style={{ marginRight: 12 }}>{v}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
