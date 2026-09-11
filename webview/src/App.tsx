import { useEffect, useState } from 'react';
import type { ViewPayload } from '../../shared/types';
import { onMessage, post } from './vscode';
import { Summary } from './Summary';
import { SeriesView } from './SeriesView';
import { AggregateView } from './AggregateView';

export function App() {
  const [payload, setPayload] = useState<ViewPayload | null>(null);

  useEffect(() => {
    const off = onMessage((msg) => {
      if (msg.type === 'init') setPayload(msg.payload);
    });
    post({ type: 'ready' });
    return off;
  }, []);

  if (!payload) return <p className="muted">Loading…</p>;
  switch (payload.view) {
    case 'summary':
      return <Summary key={payload.vintage} p={payload} />;
    case 'series':
      return <SeriesView key={`${payload.bundle.id}`} p={payload} />;
    case 'aggregate':
      return <AggregateView key={`${payload.aggregate.id}:${payload.vintage}`} p={payload} />;
  }
}

export function VintageSelect({ vintages, value, onChange }: { vintages: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} title="vintage">
      {[...vintages].reverse().map((v) => (
        <option key={v} value={v}>
          {v}
        </option>
      ))}
    </select>
  );
}
