import { type Action, getLegalActions } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { counterPlays } from "../cardRules";
import { counters } from "../rules";
import { add, position, real, WRANGLER } from "../testkit/wrangler";
import { KING, LANDING, wranglerV2Verdict } from "../wranglerPlanV2";

const verdict = (
  state: Parameters<typeof getLegalActions>[0],
  legal: readonly Action[],
  options: Record<string, boolean>,
) => {
  // #841's no-plan rage frees spare rages when there's no battle card to play, and #851's last stand
  // stacks first at rank 4 (the testkit's monster); these pin #789's own verdict.
  const v = wranglerV2Verdict(state, legal, "P1", WRANGLER, undefined, {
    noPlanRage: false,
    lastStand: false,
    ...options,
  });
  return { ...v, pruned: v.pruned ?? new Set<Action>() };
};

describe("#789 (R-113): commit or conserve (7.4.3, 5.13.1)", () => {
  /** P1 (the bot) in zone 3 with a rank 1 GAM to play (a way to the counter); P2's Godzilla in zone 4. */
  function commitBoard(pushed: boolean) {
    const { state, p1, p2 } = position(["EBP01-002"], 3, 4);
    p1.hand.push(add(state, { ...real("EBP01-073"), rank: 1 }, "P1"));
    for (let i = 0; i < 8; i++)
      p1.discard.push(add(state, real("EBP01-002"), "P1"));
    p2.invadingMonsterZone = [add(state, real("EBP01-001"), "P2")];
    if (pushed)
      p1.strategyZones[0] = [
        { card: add(state, real(LANDING), "P1"), placedOnTurn: state.turn },
      ];
    return { state, legal: getLegalActions(state, "P1") };
  }

  it("after this turn's Landing push, with the counter still in reach, the bot doesn't pass", () => {
    const { state, legal } = commitBoard(true);
    expect(counters(state, "P1")).toBe(false);
    expect(counterPlays(state, legal, "P1", true).size).toBeGreaterThan(0);
    const pass = legal.filter((a) => a.type === "pass");
    expect(pass.length).toBeGreaterThan(0);
    const on = verdict(state, legal, {});
    for (const a of pass) expect(on.pruned.has(a)).toBe(true);
  });

  it("without a push this turn, or with the switch off, it changes nothing", () => {
    for (const [b, options] of [
      [commitBoard(false), {}],
      [commitBoard(true), { commitCounter: false }],
    ] as const) {
      const on = verdict(b.state, b.legal, options);
      const off = verdict(b.state, b.legal, {
        ...options,
        commitCounter: false,
      });
      for (const a of b.legal.filter((x) => x.type === "pass"))
        expect(on.pruned.has(a)).toBe(off.pruned.has(a));
    }
  });
});

describe("#789 (R-113): with their monster in zone 8 uncountered, no invasion that ends the turn in zone 7 against a Landing deck (8.6, 11.3, 5.13.1)", () => {
  /** P1 (the bot) in zone 5 with invasion payments; P2's `top` in zone 8 (P1's zone 8 holds a blocker). */
  function board(top = "EBP01-001") {
    // Godzilla (1954) EBP01-002 pays with one icon: zone 6, then zone 7 at the end phase.
    const { state, p1, p2 } = position(["EBP01-002", "EBP01-002"], 5, 8);
    p1.invadingMonsterZone = [add(state, real("EBP01-001"), "P1")];
    p2.invadingMonsterZone = [add(state, real(top), "P2")];
    state.turnFlags = { ...state.turnFlags, invasionUsed: false };
    for (const z of [1, 2, 3, 5] as const)
      p2.zones[z] = [[add(state, real("EBP01-075"), "P2")]];
    const legal = getLegalActions(state, "P1");
    return { state, p1, legal };
  }

  it("an invasion that moves the bot to zone 6 (zone 7 after the end phase) is removed against a red Godzilla", () => {
    const { state, legal } = board();
    expect(counters(state, "P1")).toBe(false);
    const invasions = legal.filter((a) => a.type === "invade");
    expect(invasions.length).toBeGreaterThan(0);
    // #787's mirror rule removes these invasions too; this checks the zone 7 rule alone.
    const v = verdict(state, legal, { mirrorInvade: false });
    for (const a of invasions) expect(v.pruned.has(a)).toBe(true);
    // Switch off, or against Monster X EBP04-031 (no Landing): this rule leaves them.
    for (const w of [
      verdict(state, legal, { noZone7: false, mirrorInvade: false }),
      verdict(board("EBP04-031").state, board("EBP04-031").legal, {
        mirrorInvade: false,
      }),
    ])
      expect(
        [...w.pruned].filter((a) => a.type === "invade").length,
      ).toBeLessThan(invasions.length);
  });
});

describe("#789 (R-113, game 2d78d063 turn 10): in the Wrangler mirror rage is paid only for a result this turn (3.4.5, 7.4.3)", () => {
  /** P1 (the bot) in zone 3 at rage 0 with three monster cards (and `extra`); P2's `top` in zone 5, no counter power. */
  function board(extra: string[] = [], top = "EBP01-001") {
    const { state, p1, p2 } = position(
      ["EBP01-008", "EBP01-009", "ESD03-005", ...extra],
      3,
      5,
    );
    p1.rage = 0;
    p2.invadingMonsterZone = [add(state, real(top), "P2")];
    return { state, legal: getLegalActions(state, "P1") };
  }
  const of = (legal: readonly Action[], t: Action["type"]) =>
    legal.filter((a) => a.type === t);

  it("with a King in hand and rage 3 in reach, every rage discard is freed (Godzilla (2004) too) and passing waits", () => {
    const { state, legal } = board([KING]);
    const v = verdict(state, legal, {});
    expect(of(legal, "gainRage").length).toBe(3);
    for (const a of of(legal, "gainRage")) {
      expect(v.rescued.has(a)).toBe(true);
      expect(v.pruned.has(a)).toBe(false);
    }
    for (const a of of(legal, "pass")) expect(v.pruned.has(a)).toBe(true);
  });

  it("with no result in reach (no King, no Despair, the threat already over their counter power), rage discards are removed and passing is open", () => {
    const { state, legal } = board();
    const v = verdict(state, legal, {});
    for (const a of of(legal, "gainRage")) expect(v.pruned.has(a)).toBe(true);
    for (const a of of(legal, "pass")) expect(v.pruned.has(a)).toBe(false);
  });

  it("against another deck, after this turn's Landing push (the commit rule's turn), or with the switch off, it changes nothing", () => {
    const pushed = board();
    const p1 = pushed.state.players[0]!;
    p1.strategyZones[0] = [
      {
        card: add(pushed.state, real(LANDING), "P1"),
        placedOnTurn: pushed.state.turn,
      },
    ];
    for (const [b, options] of [
      [board([], "EBP04-031"), {}],
      [pushed, { commitCounter: false }],
      [board(), { conserveRage: false }],
    ] as const) {
      const on = verdict(b.state, b.legal, options);
      const off = verdict(b.state, b.legal, {
        ...options,
        conserveRage: false,
      });
      for (const a of [...of(b.legal, "gainRage"), ...of(b.legal, "pass")])
        expect(on.pruned.has(a)).toBe(off.pruned.has(a));
    }
  });
});
