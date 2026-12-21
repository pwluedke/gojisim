import type { Card } from "@gojisim/cards";
import {
  type Action,
  type CardInstance,
  getLegalActions,
  type PlayerSetup,
  type ZoneNumber,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { difficultySettings, PRESETS } from "./difficulty";
import { decide, decklistsOf } from "./index";
import { botInput, seededRng } from "./input";
import { clearsColumn, exposedPlays } from "./safeColumn";
import { STARTERS } from "./testkit/cards";
import { add, position, real, WRANGLER } from "./testkit/wrangler";
import { traceSink } from "./trace";

const GAM = "EBP01-073"; // rank 7, 10,000
const CLEAR = "EBP01-010"; // Godzilla (2023): destroys its column
const CHEAP = "EBP01-016"; // rank 1, 1,000
const PLAIN = "ESD01-002";

/** P1 in `myAt` with one battle card in hand, P2's `top` in `oppAt`; the zones leaned against. */
function leans({
  card = GAM,
  top = CLEAR,
  oppAt = 7 as ZoneNumber,
  myAt = 3 as ZoneNumber,
  filled = [] as ZoneNumber[],
  kings = [] as ZoneNumber[],
  theirs = undefined as typeof WRANGLER | undefined,
} = {}) {
  const { state, p1, p2 } = position([card], myAt, oppAt, 15);
  p1.invadingMonsterZone = [add(state, real(CLEAR), "P1")];
  p1.discard = Array.from({ length: 8 }, () =>
    add(state, real("EBP01-002"), "P1"),
  );
  const put = (n: string): CardInstance[][] => [[add(state, real(n), "P1")]];
  for (const z of filled) p1.zones[z] = put("ESD01-012");
  for (const z of kings) p1.zones[z] = put("EBP01-075");
  p1.rage = kings.length > 0 ? 3 : p1.rage;
  p2.invadingMonsterZone = [add(state, real(top), "P2")];
  p2.rage = 0;
  const legal = getLegalActions(state, "P1");
  const { known, possible } = exposedPlays(
    state,
    legal,
    "P1",
    undefined,
    theirs,
  );
  const zones = (list: Action[]) =>
    [
      ...new Set(
        list.flatMap((a) => (a.type === "playBattle" ? [a.zone] : [])),
      ),
    ].sort();
  return {
    known: zones(known),
    possible: zones(possible),
    playable: zones(legal),
  };
}

describe("card rule 50 (R-99 #761, `safeColumn`): important battle cards stay out of the column their removal can hit next turn (4.4.5.4)", () => {
  it("reads column removal from ability data, with its rank limit and timing", () => {
    expect(clearsColumn(real(CLEAR), 7, false)).toBe(true);
    // Godzilla (1974): rank 5 or lower.
    expect(clearsColumn(real("EBP01-006"), 5, false)).toBe(true);
    expect(clearsColumn(real("EBP01-006"), 6, false)).toBe(false);
    // Godzilla (2023) ESD01-007 destroys on entering: only while it's still to arrive.
    expect(clearsColumn(real("ESD01-007"), 7, true)).toBe(true);
    expect(clearsColumn(real("ESD01-007"), 7, false)).toBe(false);
    // Heat Ray, and a monster without any.
    expect(clearsColumn(real("ESD01-016"), 7, true)).toBe(true);
    expect(clearsColumn(real(PLAIN), 1, true)).toBe(false);
  });

  it("their Godzilla (2023) in zone 7: GAM is leaned out of your zone 2 as known removal, and nowhere else", () => {
    const { known, possible, playable } = leans();
    expect(playable).toEqual(expect.arrayContaining([1, 2, 6, 7]));
    expect(known).toEqual([2]);
    expect(possible).toEqual([]);
  });

  it("a monster with no removal: only a possible Heat Ray, and none when their known decklist has none", () => {
    const { known, possible } = leans({ top: PLAIN });
    expect(known).toEqual([]);
    expect(possible).toEqual([2]);
    const theirs = {
      ...WRANGLER,
      mainDeck: WRANGLER.mainDeck.filter((c) => c.type !== "Strategy"),
    };
    expect(leans({ top: PLAIN, theirs }).possible).toEqual([]);
  });

  it("5.15.1.1: when your counter brings Godzilla (2023) in, the column it lands in is the known one", () => {
    // Their red rank III in zone 7 lands in zone 4: your zone 2.
    const { known } = leans({
      top: "EBP01-008",
      kings: [1, 2],
    });
    expect(known).toContain(2);
    expect(known).not.toContain(4);
  });

  it("only while another good zone is open", () => {
    const all = leans().playable;
    const { known, playable } = leans({ filled: all.filter((z) => z !== 2) });
    expect(playable).toContain(2);
    expect(known).toEqual([]);
  });

  it("leaves cheap cards, and cards that work in their monster's column, alone", () => {
    // Mechagodzilla (1993), rank 7, gains counter power in their monster's column.
    for (const card of [CHEAP, "ESD02-012"]) {
      const { known, possible, playable } = leans({ card });
      expect(playable).toContain(2);
      expect([...known, ...possible]).toEqual([]);
    }
  });

  it("5.13.1.1.2: a zone 8 block stays when their invasion can win next turn", () => {
    // Their zone 8 is your zone 3 and 8.
    const { known, playable } = leans({ oppAt: 8, myAt: 1 });
    expect(playable).toEqual(expect.arrayContaining([3, 8]));
    expect(known).toContain(3);
    expect(known).not.toContain(8);
  });
});

describe("card rule 50 in the search (`safeColumn`)", () => {
  it("is reported as a lean against, removes no move, and is off at 0", () => {
    const { state, p1, p2 } = position([GAM], 3, 7, 15);
    p1.discard = Array.from({ length: 8 }, () =>
      add(state, real("EBP01-002"), "P1"),
    );
    // The starting monster stays under the one on top, as the log says it left the monster deck.
    const [d1, d2] = STARTERS();
    const stack = (start: Card, owner: string) => [
      add(state, start, owner),
      add(state, real(CLEAR), owner),
    ];
    p1.invadingMonsterZone = stack(d1.monsterDeck[0]!, "P1");
    p2.invadingMonsterZone = stack(d2.monsterDeck[0]!, "P2");
    // Each list is the cards the position holds.
    const lists = decklistsOf(
      [p1, p2].map((p) => {
        const cards = (list: readonly CardInstance[]) =>
          list.map((c) => state.cards[c.cardId]!);
        const [start, ...over] = p.invadingMonsterZone;
        return {
          id: p.id,
          monsterDeck: cards([start!, ...p.monsterDeck]),
          mainDeck: cards([...p.deck, ...p.hand, ...p.discard, ...over]),
        };
      }) as [PlayerSetup, PlayerSetup],
    );
    const notes = (safeColumn: number) => {
      const trace = traceSink();
      const input = botInput(state, "P1", lists, seededRng("r50"), {
        ...difficultySettings(PRESETS.hard),
        iterations: 30,
        maxMs: 1e9,
        safeColumn,
      });
      decide({ ...input, trace });
      return trace.notes.filter((n) => n.id === "card rule 50");
    };
    const on = notes(1);
    expect(on.map((n) => n.effect)).toEqual(["against"]);
    expect(
      on[0]!.actions.map((a) => (a.type === "playBattle" ? a.zone : 0)),
    ).toEqual([2]);
    expect(notes(0)).toEqual([]);
  });
});
