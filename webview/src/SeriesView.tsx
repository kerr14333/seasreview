import { useEffect, useState } from 'react';
import type { SeriesPayload, SeriesTab } from '../../shared/types';
import { post } from './vscode';
import { Flags, Tabs, Chip } from './ui';
import { VintageSelect } from './App';
import { Overview } from './tabs/Overview';
import { Seasonal } from './tabs/Seasonal';
import { SpectrumTab } from './tabs/Spectrum';
import { FiltersTab } from './tabs/Filters';
import { DiagnosticsTab } from './tabs/Diagnostics';
import { ModelTab } from './tabs/Model';
import { Parameters } from './tabs/Parameters';
import { Revisions } from './tabs/Revisions';
import { Output } from './tabs/Output';

const TABS: { id: SeriesTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'seasonal', label: 'Seasonal / SI' },
  { id: 'spectrum', label: 'Spectrum' },
  { id: 'filters', label: 'Filters' },
  { id: 'diagnostics', label: 'Diagnostics' },
  { id: 'model', label: 'Model' },
  { id: 'parameters', label: 'Parameters' },
  { id: 'revisions', label: 'Revisions' },
  { id: 'output', label: 'X-13 output' },
];

export function SeriesView({ p }: { p: SeriesPayload }) {
  const [tab, setTab] = useState<SeriesTab>(p.tab ?? 'overview');
  useEffect(() => {
    if (p.tab) setTab(p.tab);
  }, [p.tab, p.vintage]);
  const b = p.bundle;

  return (
    <div>
      <h1>
        {b.id}
        <VintageSelect vintages={p.vintages} value={p.vintage} onChange={(v) => post({ type: 'loadVintage', vintage: v })} />
        {b.status === 'ok' ? (
          <span className="muted">
            {b.method.toUpperCase()} · {b.transform} · <span className="mono">{b.model.arima}</span> · {b.dates[0]} to {b.dates[b.dates.length - 1]} ({b.n})
            {b.group ? ` · ${b.group}` : ''}
          </span>
        ) : (
          <Chip kind="err">{b.status}</Chip>
        )}
        <span className="grow" />
        <a onClick={() => post({ type: 'openSummary', vintage: p.vintage })}>summary</a>
        <button onClick={() => post({ type: 'runSeries', vintage: p.vintage, id: b.id })} title="re-run this series in R">
          re-run
        </button>
      </h1>
      {b.status === 'ok' && (
        <div className="row">
          <Flags flags={b.diagnostics.flags} />
          {b.warnings.length > 0 && <span className="muted" title={b.warnings.join('\n')}>{b.warnings.length} warning(s)</span>}
        </div>
      )}
      {b.status !== 'ok' ? (
        <div>
          <p className="err">{b.error}</p>
          <pre className="mono">{b.spec_call}</pre>
        </div>
      ) : (
        <>
          <Tabs tabs={TABS} active={tab} onChange={setTab} />
          {tab === 'overview' && <Overview b={b} />}
          {tab === 'seasonal' && <Seasonal b={b} />}
          {tab === 'spectrum' && <SpectrumTab b={b} />}
          {tab === 'filters' && <FiltersTab b={b} />}
          {tab === 'diagnostics' && <DiagnosticsTab b={b} />}
          {tab === 'model' && <ModelTab b={b} />}
          {tab === 'parameters' && <Parameters p={p} />}
          {tab === 'revisions' && <Revisions p={p} />}
          {tab === 'output' && <Output vintage={p.vintage} id={b.id} />}
        </>
      )}
    </div>
  );
}
