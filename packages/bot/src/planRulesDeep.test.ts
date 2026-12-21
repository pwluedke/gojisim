import { readFileSync } from "node:fs";
import type { Card } from "@gojisim/cards";
import { getAllCards } from "@gojisim/cards/all-cards";
import { parseDeckList } from "@gojisim/cards/deck-lists";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type GameState,
  getLegalActions,
  type PlayerSetup,
  startGame,
} from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { botInput, decklistsOf, seededRng } from "./input";
import {
  actionKey,
  ISMCTS_DEFAULTS,
  ismctsSettings,
  judgePlans,
  MX_PLAN_BIAS,
  type PlanJudgement,
  planLean,
  search,
} from "./ismcts";
import { ENTANGLING_FEAR } from "./mxPlan";

/*
 * `planRulesDeep` (Dec 20): the plans below the root. P1 plays a made-up Tangler list of only
 * Entangling Fear and a rank 3 battle card, so the Tangler plan's rule 1 (no passing while Fear
 * can be played and none is in force) holds at the root and after each battle card.
 */
const real = (number: string): Card =>
  getAllCards().find(
    (c) => c.cardNumber === number && c.parentId === null,
  ) as Card;
function official(file: string): Omit<PlayerSetup, "id"> {
  const url = new URL(`../../cards/data/decks/${file}`, import.meta.url);
  const deck = parseDeckList(readFileSync(url, "utf8")).decks[0];
  if (!deck) throw new Error(file);
  return { monsterDeck: deck.monsterDeck, mainDeck: deck.mainDeck };
}
const FEAR = real(ENTANGLING_FEAR);
const KAMACURAS = real("EBP01-019");
const DECKS: [PlayerSetup, PlayerSetup] = [
  {
    id: "P1",
    monsterDeck: ["EBP03-014", "EBP03-015", "EPR-020", "EBP03-017"].map(real),
    mainDeck: Array.from({ length: 50 }, (_, i) => (i % 2 ? FEAR : KAMACURAS)),
  },
  { id: "P2", ...official("esd01-starter.txt") },
];
const LISTS = decklistsOf(DECKS);
const BUDGET = {
  iterations: 400,
  maxMs: 1e9,
  rules: 1,
  cardRules: 1,
  priorVisits: 5,
};

/** P1's main phase with both monsters in zone 4 and both kinds of card in hand. */
function start(): GameState {
  let s = advanceToDecision(startGame({ seed: "deep", decks: DECKS }));
  while (s.turnPlayer !== "P1" || s.pendingChoice || s.step !== "7.3.2") {
    const who = s.pendingChoice?.player ?? s.turnPlayer;
    const a = getLegalActions(s, who).find((x) => x.type !== "concede");
    if (!a) throw new Error("no action");
    s = advanceToDecision(applyAction(s, a));
  }
  for (const p of s.players) p.monsterPosition = 4;
  return s;
}

const run = (state: GameState, extra: Record<string, number> = {}) => {
  const settings = { ...BUDGET, ...extra };
  return search(
    botInput(state, "P1", LISTS, seededRng("deep"), settings),
    ismctsSettings(settings),
  );
};
type Tree = ReturnType<typeof run>["root"];
/** Every node below the root, with the key that leads to it. */
const below = (node: Tree): { key: string; node: Tree }[] =>
  [...node.children].flatMap(([key, child]) => [
    { key, node: child },
    ...below(child),
  ]);
/** The tree's numbers, for comparing two searches. */
const shape = (node: Tree): unknown => [
  node.visits,
  node.value,
  node.available,
  [...node.children].map(([key, child]) => [key, shape(child)]),
];

describe(
  "planRulesDeep: the plans below the root",
  { timeout: 120_000 },
  () => {
    it("is off by default, and at 0 judges no node: the same search, move for move and value for value", () => {
      expect(ISMCTS_DEFAULTS.planRulesDeep).toBe(0);
      expect(ISMCTS_DEFAULTS.planRulesDeepVisits).toBe(30);
      const state = start();
      const off = run(state, { planRulesDeep: 0 });
      expect(below(off.root).every(({ node }) => node.plan === undefined)).toBe(
        true,
      );
      expect(shape(off.root)).toEqual(shape(run(state).root));
    });

    it("at 1, no pass is searched below the root while Entangling Fear can be played; at 0 it is", () => {
      const state = start();
      // The nodes after P1's battle card: still P1's turn, Fear still in hand.
      const passes = (deep: number) => {
        const { root } = run(state, {
          planRulesDeep: deep,
          planRulesDeepVisits: 1,
        });
        const after = [...root.children].filter(
          ([key, node]) =>
            key.startsWith("playBattle:") && node.children.size > 0,
        );
        expect(after.length).toBeGreaterThan(0);
        return after.filter(([, node]) => node.children.has("pass")).length;
      };
      expect(passes(0)).toBeGreaterThan(0);
      expect(passes(1)).toBe(0);
    });

    it("at 1, only the bot's own decisions below the root are judged", () => {
      const { root } = run(start(), {
        planRulesDeep: 1,
        planRulesDeepVisits: 1,
      });
      expect(root.plan).toBeUndefined();
      const judged = below(root).filter(({ node }) => node.plan);
      expect(judged.length).toBeGreaterThan(0);
      // A node's children carry who chose them: P1 at every judged node.
      for (const { node } of judged)
        for (const child of node.children.values())
          expect(child.player).toBe("P1");
    });

    it("a higher value waits: only nodes searched that many times are judged", () => {
      const { root } = run(start(), {
        planRulesDeep: 1,
        planRulesDeepVisits: 25,
      });
      const nodes = below(root);
      const judged = nodes.filter(({ node }) => node.plan);
      expect(judged.length).toBeGreaterThan(0);
      for (const { node } of judged)
        expect(node.visits - BUDGET.priorVisits).toBeGreaterThan(25);
      const first = below(
        run(start(), { planRulesDeep: 1, planRulesDeepVisits: 1 }).root,
      );
      expect(judged.length).toBeLessThan(
        first.filter(({ node }) => node.plan).length,
      );
    });

    it("judges a position as the root does: the strict pass is ruled out, or leaned against with tanglerFearStrict off", () => {
      const state = start();
      const legal = getLegalActions(state, "P1");
      const key = (a: Action) => actionKey(state, a);
      const judge = (extra: Record<string, number>) =>
        judgePlans(
          state,
          legal,
          "P1",
          ismctsSettings({ ...BUDGET, ...extra }),
          LISTS,
          key,
        );
      const strict = judge({});
      expect(strict.dead.has("pass")).toBe(true);
      const lean = judge({ tanglerFearStrict: 0 });
      expect(lean.dead.has("pass")).toBe(false);
      expect(planLean(lean, "pass")).toBe(0);
      const fear = legal.find((a) => a.type === "activateStrategy")!;
      expect(planLean(lean, key(fear))).toBe(MX_PLAN_BIAS);
      // With the play rules off (Easy and Medium), the plans that need them stay quiet.
      const off = judge({ rules: 0, cardRules: 0 });
      expect(off.dead.size).toBe(0);
      expect(off.against).toEqual([]);
    });

    it("a move no plan speaks of gets no lean, and one plan's lean stands when another argues against the move", () => {
      const quiet: PlanJudgement = { dead: new Set(), against: [] };
      expect(planLean(undefined, "pass")).toBe(0);
      expect(planLean(quiet, "pass")).toBe(0);
      const two: PlanJudgement = {
        dead: new Set(),
        against: [new Set(["pass"]), new Set(["invade:1"])],
      };
      expect(planLean(two, "pass")).toBe(MX_PLAN_BIAS);
      expect(planLean(two, "gainRage:1")).toBe(MX_PLAN_BIAS);
    });
  },
);
