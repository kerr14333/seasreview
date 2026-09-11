import * as vscode from 'vscode';
import { tryAcquirePositronApi, type PositronApi } from '@posit-dev/positron';

let cached: PositronApi | undefined | null = null;

/** The Positron API, or undefined when running in plain VS Code. */
export function positronApi(): PositronApi | undefined {
  if (cached === null) cached = tryAcquirePositronApi();
  return cached ?? undefined;
}

/** Like positronApi() but tells the user why nothing happened. */
export function requirePositron(): PositronApi | undefined {
  const api = positronApi();
  if (!api) {
    void vscode.window.showErrorMessage(
      'Seasonal Review needs Positron: running seasonal() uses the Positron R console. Viewing stored results works without it.',
    );
  }
  return api;
}
