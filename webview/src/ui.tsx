import { useMemo, useState, type ReactNode } from 'react';
import { FLAG_LABELS } from '../../shared/types';

export function Chip({ kind, children, title }: { kind?: 'warn' | 'err' | 'ok' | 'info'; children: ReactNode; title?: string }) {
  return (
    <span className={`chip ${kind ?? ''}`} title={title}>
      {children}
    </span>
  );
}

export function flagKind(flag: string): 'warn' | 'err' | 'info' {
  if (flag === 'error' || flag === 'spec_unsupported') return 'err';
  if (['qs_sa', 'peak_seas', 'm7'].includes(flag)) return 'warn';
  return 'info';
}

export function Flags({ flags }: { flags: string[] | undefined }) {
  if (!flags || !flags.length) return <Chip kind="ok">no flags</Chip>;
  return (
    <>
      {flags.map((f) => (
        <Chip key={f} kind={flagKind(f)} title={FLAG_LABELS[f] ?? f}>
          {f}
        </Chip>
      ))}
    </>
  );
}

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: { id: T; label: string }[]; active: T; onChange: (t: T) => void }) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <div key={t.id} className={`tab ${t.id === active ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          {t.label}
        </div>
      ))}
    </div>
  );
}

export function KV({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="kv">
      {items.map(([k, v]) => (
        <span key={k} style={{ display: 'contents' }}>
          <span className="k">{k}</span>
          <span>{v}</span>
        </span>
      ))}
    </div>
  );
}

export interface Column<R> {
  key: string;
  label: string;
  get: (r: R) => string | number | null | undefined;
  render?: (r: R) => ReactNode;
  num?: boolean;
  cls?: (r: R) => string;
  title?: string;
}

/** Sortable table. Click a header to sort; click again to flip. */
export function Grid<R>({
  rows,
  cols,
  rowKey,
  onRow,
  defaultSort,
  maxHeight,
}: {
  rows: R[];
  cols: Column<R>[];
  rowKey: (r: R) => string;
  onRow?: (r: R) => void;
  defaultSort?: string;
  maxHeight?: number | string;
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: defaultSort ?? cols[0].key, dir: 1 });
  const sorted = useMemo(() => {
    const c = cols.find((x) => x.key === sort.key);
    if (!c) return rows;
    return [...rows].sort((a, b) => {
      const va = c.get(a);
      const vb = c.get(b);
      if (va === vb) return 0;
      if (va === null || va === undefined || va === '') return 1;
      if (vb === null || vb === undefined || vb === '') return -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * sort.dir;
      return String(va).localeCompare(String(vb)) * sort.dir;
    });
  }, [rows, cols, sort]);
  return (
    <div className="scroll" style={{ maxHeight, overflowY: maxHeight ? 'auto' : undefined }}>
      <table className="grid">
        <thead>
          <tr>
            {cols.map((c) => (
              <th
                key={c.key}
                className={c.num ? 'num' : ''}
                title={c.title}
                onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? ((s.dir * -1) as 1 | -1) : 1 }))}
              >
                {c.label}
                {sort.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={rowKey(r)} className={onRow ? 'click' : ''} onClick={onRow ? () => onRow(r) : undefined}>
              {cols.map((c) => (
                <td key={c.key} className={`${c.num ? 'num' : ''} ${c.cls ? c.cls(r) : ''}`}>
                  {c.render ? c.render(r) : c.get(r) ?? ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <div className="note">{children}</div>;
}
