import { useEffect, useState } from 'react';
import { onMessage, post } from '../vscode';

/** Raw X-13 HTML output, shown in a sandboxed iframe via a blob URL. */
export function Output({ vintage, id, sub }: { vintage: string; id: string; sub?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const key = `${vintage}/${sub ?? ''}/${id}`;

  useEffect(() => {
    let objectUrl: string | null = null;
    const off = onMessage((msg) => {
      if (msg.type === 'output' && msg.key === key) {
        objectUrl = URL.createObjectURL(new Blob([msg.html], { type: 'text/html' }));
        setUrl(objectUrl);
      }
    });
    post({ type: 'loadOutput', vintage, id, sub, key });
    return () => {
      off();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [key, vintage, id, sub]);

  if (!url) return <p className="muted">Loading X-13 output…</p>;
  return <iframe className="out" src={url} sandbox="allow-same-origin" title="X-13 output" />;
}
