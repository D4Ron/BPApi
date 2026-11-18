import { type SQL, sql } from 'drizzle-orm';
import { tenders } from './schema.ts';

export type TenderPhase = 'open' | 'evaluating' | 'closed' | 'awarded' | 'cancelled';

/**
 * `open` moves to `evaluating` once the deadline passes (CLAUDE.md §4.2). A job persists that at
 * the deadline, but reads compute it too, so a late job never shows a stale "open".
 */
export function effectivePhase(t: { phase: TenderPhase; deadline: Date | null }, now = new Date()): TenderPhase {
  return t.phase === 'open' && t.deadline !== null && t.deadline <= now ? 'evaluating' : t.phase;
}

export const effectivePhaseSql: SQL<TenderPhase> = sql<TenderPhase>`(CASE WHEN ${tenders.phase} = 'open' AND ${tenders.deadline} IS NOT NULL AND ${tenders.deadline} <= now() THEN 'evaluating' ELSE ${tenders.phase} END)`;
