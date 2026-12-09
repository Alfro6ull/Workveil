import type { Snapshot } from './snapshot';

export type PageMode = 'light' | 'compact';
export type WorkMode = PageMode | 'deep';
export type Mode = 'original' | WorkMode;
export type SiteMode = 'off' | WorkMode;

export function isWorkMode(value: unknown): value is WorkMode {
  return value === 'light' || value === 'compact' || value === 'deep';
}

const actions = ['status', 'toggle', 'light', 'compact', 'cover', 'collapse', 'unmute', 'deep', 'select',
  'keep-page', 'hide-page', 'keep-site', 'hide-site', 'undo-rule', 'auto-light', 'auto-compact', 'auto-deep', 'capture'] as const;
export type Action = typeof actions[number];

export type ActionResponse =
  | { ok: true; mode: Mode; covered: boolean; mutedByWorkveil?: boolean; notice?: string; snapshot?: Snapshot }
  | { ok: false; error: string; unavailable?: boolean };

export function isAction(value: unknown): value is Action {
  return typeof value === 'string' && (actions as readonly string[]).includes(value);
}
