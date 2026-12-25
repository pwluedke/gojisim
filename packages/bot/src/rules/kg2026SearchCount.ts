import type { GameState, PlayerId } from "@gojisim/engine";
import { defineRule } from "./defineRule";

/** King Ghidorah (2026) EBP05-014: its rank II [enter] searches a King Ghidorah card into the discard pile. */
const KG_2026 = "EBP05-014";
/** Mecha-King Ghidorah (23dorah): EBP02-068 and EBP05-049, cheaper by 2 per non-rank-23 King Ghidorah card in the discard pile. */
const MECHA_KING = new Set(["EBP02-068", "EBP05-049"]);
/** Their monster this far into your zones races toward 7 and 8 (one invasion of 2 zones from them). */
const RACE_ZONE = 5;
/** 23dorah's printed rank: cards of this rank don't lower it. */
const RANK_23 = 23;

const isKg = (state: GameState, cardId: number | null | undefined) =>
  cardId !== null &&
  cardId !== undefined &&
  !!state.cards[cardId]?.traits.includes("King Ghidorah");

/** 23dorah in your hand or still in your deck. */
function mechaKingAhead(state: GameState, me: PlayerId): boolean {
  const player = state.players.find((p) => p.id === me);
  if (!player) return false;
  return [...player.hand, ...player.deck].some((c) =>
    MECHA_KING.has(state.cards[c.cardId]?.deckCardNumber ?? ""),
  );
}

/**
 * #811 (from the study deck's loss study, Dec 23): when their monster races toward your zones 7
 * and 8, King Ghidorah (2026) EBP05-014's search picks a card that lowers 23dorah's rank: a
 * non-rank-23 King Ghidorah card (8.2.1, EBP02-068's play rule), so 23dorah gets to rank 7 for a
 * zone 8 blocker or the column lock (4.4.5.4) sooner. With 23dorah in hand or in the deck, the
 * answers that don't raise the count (a rank 23 card, or finding nothing) are removed while one
 * that does is there.
 */
export default defineRule({
  id: "card rule 56",
  where: "cardRulesDead",
  order: 56,
  switch: "kg2026SearchCount",
  chose:
    "with their monster racing toward zones 7 and 8, King Ghidorah (2026)'s search takes a card that brings 23dorah's rank down",
  leftOut:
    "with their monster racing toward zones 7 and 8, this search answer doesn't bring 23dorah's rank down",
  *apply({ state, actions, me }) {
    const choice = state.pendingChoice;
    if (!choice || choice.player !== me || choice.kind !== "target") return;
    const source = state.resolution
      ? state.cards[state.resolution.standby.sourceCardId]
      : undefined;
    if (source?.deckCardNumber !== KG_2026) return;
    const opponent = state.players.find((p) => p.id !== me);
    if ((opponent?.monsterPosition ?? 0) < RACE_ZONE) return;
    if (!mechaKingAhead(state, me)) return;
    const cardOf = new Map(choice.options.map((o) => [o.id, o.cardId]));
    const raises = (optionId: string) => {
      const cardId = cardOf.get(optionId);
      return isKg(state, cardId) && state.cards[cardId!]?.rank !== RANK_23;
    };
    const answers = actions.filter((a) => a.type === "choose");
    if (!answers.some((a) => a.type === "choose" && raises(a.optionId))) return;
    for (const a of answers)
      if (a.type === "choose" && !raises(a.optionId)) yield a;
  },
});
