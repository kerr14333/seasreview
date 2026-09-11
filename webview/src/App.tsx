import { useEffect, useState } from 'react';
import type { ViewPayload } from '../../shared/types';
import { onMessage, post } from './vscode';
import { Summary } from './Summary';
import { SeriesView } from './SeriesView';
import { AggregateView } from './AggregateView';

export function App() {
  const [payload, setPayload] = useState<ViewPayload | null>(null);

  useEffect(() => {
    const errors: string[] = [];
    const onErr = (e: ErrorEvent) => errors.push(String(e.message));
    const onRej = (e: PromiseRejectionEvent) => errors.push(String(e.reason));
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    const off = onMessage((msg) => {
      if (msg.type === 'init') {
        setPayload(msg.payload);
        // Report what got drawn, so a headless check can confirm rendering.
        setTimeout(() => {
          const w = window as unknown as { __seasreviewPlots?: number };
          post({ type: 'rendered', view: msg.payload.view, plots: w.__seasreviewPlots ?? 0, errors: errors.slice() });
        }, 2500);
      }
    });
    post({ type: 'ready' });
    return () => {
      off();
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
    };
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
