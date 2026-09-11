// Colors from the VS Code / Positron theme so plots match the editor.

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export interface Theme {
  fg: string;
  bg: string;
  muted: string;
  grid: string;
  blue: string;
  orange: string;
  green: string;
  red: string;
  purple: string;
  yellow: string;
  palette: string[];
}

export function theme(): Theme {
  const fg = cssVar('--vscode-editor-foreground', '#333');
  const t: Theme = {
    fg,
    bg: cssVar('--vscode-editor-background', '#fff'),
    muted: cssVar('--vscode-descriptionForeground', '#888'),
    grid: cssVar('--vscode-editorIndentGuide-background', 'rgba(128,128,128,0.25)'),
    blue: cssVar('--vscode-charts-blue', '#3794ff'),
    orange: cssVar('--vscode-charts-orange', '#d18616'),
    green: cssVar('--vscode-charts-green', '#89d185'),
    red: cssVar('--vscode-charts-red', '#f14c4c'),
    purple: cssVar('--vscode-charts-purple', '#b180d7'),
    yellow: cssVar('--vscode-charts-yellow', '#cca700'),
    palette: [],
  };
  t.palette = [t.blue, t.orange, t.green, t.red, t.purple, t.yellow, '#17becf', '#e377c2', '#7f7f7f', '#bcbd22'];
  return t;
}

/** Evenly spaced colours from old (light) to new (dark) for vintage overlays. */
export function ramp(n: number, base: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = n === 1 ? 1 : 0.25 + (0.75 * i) / (n - 1);
    out.push(withAlpha(base, a));
  }
  return out;
}

export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (m) {
    const r = parseInt(m[1].slice(0, 2), 16);
    const g = parseInt(m[1].slice(2, 4), 16);
    const b = parseInt(m[1].slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  const rgb = /^rgba?\(([^)]+)\)/.exec(color.trim());
  if (rgb) {
    const [r, g, b] = rgb[1].split(',').map((x) => x.trim());
    return `rgba(${r},${g},${b},${alpha})`;
  }
  return color;
}
