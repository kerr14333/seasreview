export const CSS = `
:root { color-scheme: light dark; }
body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size, 13px); color: var(--vscode-editor-foreground);
       background: var(--vscode-editor-background); margin: 0; padding: 0 12px 24px; }
a { color: var(--vscode-textLink-foreground); cursor: pointer; }
h1 { font-size: 1.25em; margin: 12px 0 4px; display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
h2 { font-size: 1.05em; margin: 18px 0 6px; }
h3 { font-size: 0.95em; margin: 12px 0 4px; color: var(--vscode-descriptionForeground); }
.muted { color: var(--vscode-descriptionForeground); }
.mono { font-family: var(--vscode-editor-font-family, monospace); }
.row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.grow { flex: 1; }
.tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--vscode-panel-border); margin: 8px 0 10px; flex-wrap: wrap; }
.tab { padding: 6px 12px; cursor: pointer; border-bottom: 2px solid transparent; color: var(--vscode-descriptionForeground); user-select: none; }
.tab:hover { color: var(--vscode-editor-foreground); }
.tab.active { color: var(--vscode-editor-foreground); border-bottom-color: var(--vscode-focusBorder); }
.chip { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 0.85em; margin-right: 4px; white-space: nowrap;
        background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
.chip.warn { background: var(--vscode-charts-orange); color: #000; }
.chip.err { background: var(--vscode-charts-red); color: #fff; }
.chip.ok { background: var(--vscode-charts-green); color: #000; }
.chip.info { background: var(--vscode-charts-yellow); color: #000; }
table.grid { border-collapse: collapse; width: 100%; font-size: 0.92em; }
table.grid th, table.grid td { padding: 3px 8px; border-bottom: 1px solid var(--vscode-panel-border); text-align: left; white-space: nowrap; }
table.grid th { position: sticky; top: 0; background: var(--vscode-editor-background); cursor: pointer; user-select: none; }
table.grid th.num, table.grid td.num { text-align: right; font-variant-numeric: tabular-nums; }
table.grid tr.click { cursor: pointer; }
table.grid tr.click:hover { background: var(--vscode-list-hoverBackground); }
table.grid td.changed { background: rgba(209,134,22,0.25); }
table.grid td.bad { color: var(--vscode-charts-red); font-weight: 600; }
.kv { display: grid; grid-template-columns: max-content 1fr; gap: 2px 14px; font-size: 0.92em; }
.kv .k { color: var(--vscode-descriptionForeground); }
select, input[type=text], button { font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background);
        border: 1px solid var(--vscode-input-border, transparent); padding: 3px 6px; border-radius: 2px; }
button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); cursor: pointer; }
button.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
button:hover { filter: brightness(1.1); }
label.check { display: inline-flex; gap: 4px; align-items: center; cursor: pointer; }
.panel { border: 1px solid var(--vscode-panel-border); border-radius: 4px; padding: 8px 10px; margin: 8px 0; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 12px; }
.scroll { overflow-x: auto; }
iframe.out { width: 100%; height: calc(100vh - 140px); border: 1px solid var(--vscode-panel-border); background: #fff; }
.note { padding: 8px 10px; border-left: 3px solid var(--vscode-charts-blue); background: var(--vscode-textBlockQuote-background); margin: 8px 0; }
.err { color: var(--vscode-charts-red); }
pre { white-space: pre-wrap; font-size: 0.9em; }
`;
