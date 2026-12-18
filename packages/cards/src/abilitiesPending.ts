import { z } from "zod";
import pendingJson from "../data/abilities-pending.json";

/**
 * Cards in the data whose abilities aren't in the game yet (a new set before its ability entries
 * are written). The engine can't play their text, so a deck holding one isn't legal ("Not
 * playable yet") and the bot's deck guess leaves them out. A card leaves the list when its
 * ability entry lands (a test keeps the list matching the data).
 */
export const AbilitiesPendingSchema = z.strictObject({
  source: z.string().min(1),
  deckCardNumbers: z.array(z.string().min(1)),
});

export const ABILITIES_PENDING: ReadonlySet<string> = new Set(
  AbilitiesPendingSchema.parse(pendingJson).deckCardNumbers,
);

/** Whether a card's abilities are still to be written, so it can't be played yet. */
export function isAbilitiesPending(deckCardNumber: string): boolean {
  return ABILITIES_PENDING.has(deckCardNumber);
}
