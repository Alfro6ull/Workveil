import type { Snapshot } from './snapshot';

export type Mode = 'original' | 'light' | 'deep';
const actions = ['status', 'toggle', 'light', 'cover', 'collapse', 'unmute', 'deep', 'select',
  'keep-page', 'hide-page', 'keep-site', 'hide-site', 'undo-rule', 'auto-light', 'auto-deep', 'capture'] as const;
export type Action = typeof actions[number];

export type ActionResponse =
  | { ok: true; mode: Mode; covered: boolean; mutedByWorkveil?: boolean; notice?: string; snapshot?: Snapshot }
  | { ok: false; error: string; unavailable?: boolean };

export function isAction(value: unknown): value is Action {
  return typeof value === 'string' && (actions as readonly string[]).includes(value);
}
