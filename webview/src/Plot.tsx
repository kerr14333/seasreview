import { useEffect, useMemo, useRef } from 'react';
import Plotly from 'plotly.js-dist-min';
import type { Config, Data, Layout } from 'plotly.js';
import { theme } from './theme';

export interface PlotProps {
  data: Data[];
  layout?: Partial<Layout>;
  config?: Partial<Config>;
  height?: number;
  onClick?: (ev: Plotly.PlotMouseEvent) => void;
}

export function baseLayout(): Partial<Layout> {
  const t = theme();
  return {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: { color: t.fg, size: 11, family: 'var(--vscode-font-family), system-ui, sans-serif' },
    margin: { l: 56, r: 16, t: 28, b: 40 },
    xaxis: { gridcolor: t.grid, zerolinecolor: t.grid, linecolor: t.grid },
    yaxis: { gridcolor: t.grid, zerolinecolor: t.grid, linecolor: t.grid },
    legend: { orientation: 'h', y: 1.08, x: 0, font: { size: 10 } },
    hovermode: 'x unified',
    colorway: t.palette,
  };
}

function mergeLayout(a: Partial<Layout>, b: Partial<Layout>): Partial<Layout> {
  const out: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const cur = out[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && cur && typeof cur === 'object' && !Array.isArray(cur)) {
      out[k] = { ...(cur as object), ...(v as object) };
    } else {
      out[k] = v;
    }
  }
  return out as Partial<Layout>;
}

/** Thin Plotly wrapper: theme-aware, resizes with its container, purges on unmount. */
export function Plot({ data, layout, config, height = 340, onClick }: PlotProps) {
  const ref = useRef<HTMLDivElement>(null);
  const merged = useMemo(() => mergeLayout(baseLayout(), layout ?? {}), [layout]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    void Plotly.react(el, data, merged, { responsive: true, displaylogo: false, displayModeBar: 'hover', ...config }).then(() => {
      const w = window as unknown as { __seasreviewPlots?: number };
      w.__seasreviewPlots = (w.__seasreviewPlots ?? 0) + 1;
    });
  }, [data, merged, config]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (onClick) (el as unknown as Plotly.PlotlyHTMLElement).on('plotly_click', onClick);
    const ro = new ResizeObserver(() => void Plotly.Plots.resize(el));
    ro.observe(el);
    return () => {
      ro.disconnect();
      Plotly.purge(el);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={ref} style={{ width: '100%', height }} />;
}
