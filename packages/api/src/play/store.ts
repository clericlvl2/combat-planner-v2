import type { CombatId, DisplayName, PlayerId } from '@combat-planner/domain';
import { and, eq, sql } from 'drizzle-orm';
import type { LinkToken, Locale } from '../client.ts';
import { localeSchema } from '../client.ts';
import type { Executor } from '../combats/store.ts';
import { combats, players, user } from '../db/schema.ts';
import { verifyLink } from '../link/token.ts';

export const dmLanguage = (db: Executor, ownerId: string): Locale => {
  const stored = db
    .select({ language: user.language })
    .from(user)
    .where(eq(user.id, ownerId))
    .get();
  const parsed = localeSchema.safeParse(stored?.language);
  return parsed.success ? parsed.data : 'en';
};

export const linkedCombatTitle = (
  db: Executor,
  linkSecret: string,
  combatId: string,
  token: LinkToken,
): string | null => {
  const claims = verifyLink(token, linkSecret);
  if (!claims || claims.combatId !== combatId) return null;
  const row = db
    .select({ title: combats.title })
    .from(combats)
    .where(
      and(
        eq(combats.id, claims.combatId),
        sql`json_extract(${combats.document}, '$.linkGeneration') = ${claims.generation}`,
      ),
    )
    .get();
  return row?.title ?? null;
};

export const recordPlayer = (
  db: Executor,
  combatId: CombatId,
  playerId: PlayerId,
  displayName: DisplayName,
): void => {
  db.insert(players)
    .values({ combatId, playerId, displayName })
    .onConflictDoUpdate({ target: [players.combatId, players.playerId], set: { displayName } })
    .run();
};
