// CAT-C (2026-12-28): which category answers may be remembered and reused.
// Only an answer both AI engines gave, or one the operator confirmed. A
// matcher-only guess stays a guess: stored rows of that kind are read as absent.

export interface CategoryTriple { d1: string; d2: string; d3: string }

const TRUSTED_SOURCES: ReadonlySet<string> = new Set(['ai', 'manual']);

export function isTrustedMappingSource(source: string): boolean {
  return TRUSTED_SOURCES.has(source);
}

export function sameTriple(a: CategoryTriple | null | undefined, b: CategoryTriple | null | undefined): boolean {
  return !!a && !!b && !!a.d3 && a.d1 === b.d1 && a.d2 === b.d2 && a.d3 === b.d3;
}
