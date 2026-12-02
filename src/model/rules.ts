export type RuleKind = 'keep' | 'hide';
export type RuleScope = 'page' | 'site';

export const ruleAttribute = 'data-workveil-rule';
export const ruleKeyPrefix = 'workveil:rule:';

export interface Rule {
  scope: RuleScope;
  target: string;
  selector: string;
  kind: RuleKind;
  createdAt: number;
}

export function ruleTarget(url: URL, scope: RuleScope) {
  return scope === 'site' ? url.origin : url.origin + url.pathname + url.search;
}

export function isRule(value: unknown): value is Rule {
  if (!value || typeof value !== 'object') return false;
  const rule = value as Partial<Rule>;
  return (rule.scope === 'page' || rule.scope === 'site') &&
    (rule.kind === 'keep' || rule.kind === 'hide') &&
    typeof rule.target === 'string' && typeof rule.selector === 'string' &&
    typeof rule.createdAt === 'number' && Number.isFinite(rule.createdAt);
}

export function rulePriority(rule: Rule) {
  return Number(rule.scope === 'page') * 2 + Number(rule.kind === 'keep');
}
