import { getCardTraits } from "@gojisim/cards";
import { type Action, sameColumn, type ZoneNumber } from "@gojisim/engine";
import { countersAfter, landingZones } from "../landing";
import { mark } from "../trace";
import { GAM } from "../wranglerPlan";
import { defineRule } from "./defineRule";

const ID = "Wrangler plan GAM landing column";

/** Godzilla (2023): with rage, it destroys the battle cards in its column. */
const COLUMN_CLEAR = "EBP01-010";

type BattlePlay = Extract<Action, { type: "playBattle" }>;

/**
 * #424 (R-98, testers' records 5ac1295d move 77 and 1227f3dc move 60): the bot's counter this turn brings in Godzilla
 * (2023) EBP01-010 on a rank III monster (5.15.1.2), which destroys the battle cards in its column
 * on the next turn. The monster lands in its zone, or the zone behind from zone 6 to 8 (5.15.1.1),
 * after the bot's own pushes this turn: in the record it stood in zone 7, Godzilla Landing pushed it
 * to 8, and the counter sent it to zone 3, in line with the Godzilla Against Mechagodzilla in zone 8.
 * So that card goes into an open zone out of every column the monster can land in (and off the
 * bot's own path) when there is one.
 */
export default defineRule({
  id: ID,
  where: "wrangler",
  order: 30,
  switch: "wranglerGamLanding",
  chose:
    "this zone is out of the column their rank IV Godzilla (2023) lands in after your counter",
  leftOut:
    "after your counter, their rank IV Godzilla (2023) lands in this column and destroys the card there",
  apply({ state, actions, me, theirs, against, rescued, pruned }) {
    if (!pruned || state.pendingChoice || state.turnPlayer !== me) return;
    const player = state.players.find((p) => p.id === me);
    const opponent = state.players.find((p) => p.id !== me);
    const at = opponent?.monsterPosition;
    if (!player || !opponent || !at) return;
    const number = (a: Action) =>
      "cardInstanceId" in a
        ? state.cards[
            player.hand.find((c) => c.instanceId === a.cardInstanceId)
              ?.cardId ?? -1
          ]?.deckCardNumber
        : undefined;
    const plays = actions.filter(
      (a): a is BattlePlay => a.type === "playBattle" && number(a) === GAM,
    );
    if (plays.length === 0) return;
    const top = state.cards[opponent.invadingMonsterZone.at(-1)?.cardId ?? -1];
    if (top?.rank !== 3) return;
    // Their monster deck is hidden: with no decklist, any red Godzilla may be followed by it.
    const comes = theirs
      ? theirs.monsterDeck.some((c) => c.deckCardNumber === COLUMN_CLEAR)
      : top.colors.includes("Red");
    if (!comes || !getCardTraits(top).includes("Godzilla")) return;
    const landings = landingZones(state, actions, me, at);
    const inReach = (zone: ZoneNumber) =>
      landings.some((z) =>
        sameColumn({ player: me, zone }, { player: opponent.id, zone: z }),
      );
    const myAt = player.monsterPosition ?? 0;
    const open = plays.some(
      ({ zone }) =>
        player.zones[zone].length === 0 &&
        !inReach(zone) &&
        !(zone > myAt && zone <= myAt + 2),
    );
    const exposed = plays.filter((a) => inReach(a.zone));
    if (!open || !exposed.some((a) => countersAfter(state, a, me))) return;
    for (const a of exposed) {
      mark(against, a, ID, "against");
      rescued.delete(a);
      pruned.add(a);
    }
  },
});
