import type { HostMessage, WebviewMessage } from '../../shared/types';

interface VsCodeApi {
  postMessage(msg: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const api: VsCodeApi = acquireVsCodeApi();

export function post(msg: WebviewMessage): void {
  api.postMessage(msg);
}

type Handler = (msg: HostMessage) => void;
const handlers = new Set<Handler>();

window.addEventListener('message', (ev: MessageEvent<HostMessage>) => {
  for (const h of handlers) h(ev.data);
});

/** Subscribe to host messages; returns an unsubscribe function. */
export function onMessage(h: Handler): () => void {
  handlers.add(h);
  return () => handlers.delete(h);
}

export function getState<T>(): T | undefined {
  return api.getState() as T | undefined;
}

export function setState(state: unknown): void {
  api.setState(state);
}
