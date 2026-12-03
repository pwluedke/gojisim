import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { archetypeWeights } from "@gojisim/bot";
import type { Card } from "@gojisim/cards";
import { getAllCards } from "@gojisim/cards/test-decks";
import {
  counterPowerOf,
  type GameRecord,
  type GameState,
  getCounterPower,
  getThreat,
  isBattle,
  type PlayerSetup,
  replayAll,
} from "@gojisim/engine";

/**
 * `pnpm counter-scale [--records DIR] [--bot-records DIR] [--every N]` (#517, R-59): measures the
 * two anchors for the Level 100 score's counterEdge scale, per archetype, from game records.
 *
 * 1. The highest counter power a single battle card reached on the board (`getCounterPower`, its
 *    own text and what boosts it), with the card.
 * 2. Counter power swings: for each turn, the change in the turn player's margin (its counter
 *    power minus the opponent's threat, 7.4.3) from the turn's start to the next turn's start.
 *    Reported as the 90th percentile of the positive swings, with the 90th percentile of the
 *    margin itself.
 *
 * Tester records (`--records`, every one) and kept bot games (`--bot-records`, one in `--every`)
 * are read. Decks are grouped by the recognizer's archetype (catalog names), so no deck list or
 * player name is printed. Rerun it when a new card set enters the pool, and set the scale again.
 */
const { values } = parseArgs({
  options: {
    records: { type: "string" },
    "bot-records": { type: "string" },
    every: { type: "string", default: "20" },
    json: { type: "boolean", default: false },
  },
});

/** Every `.json` file under `dir`, recursively. */
function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (name.endsWith(".json")) out.push(path);
  }
  return out;
}

const cardsByNumber = new Map<string, Card>(
  getAllCards()
    .filter((c) => c.parentId === null)
    .map((c) => [c.cardNumber, c]),
);

/** A deck's archetype name from its rank I monster and main deck ("other" outside the catalog). */
function archetypeOf(deck: PlayerSetup): string {
  const asCard = (c: { deckCardNumber?: string; cardNumber?: string }) =>
    cardsByNumber.get(c.deckCardNumber ?? c.cardNumber ?? "");
  const main = deck.mainDeck.map(asCard).filter((c): c is Card => !!c);
  const rankOne = deck.monsterDeck
    .map(asCard)
    .find((c): c is Card => c?.rank === 1);
  const best = archetypeWeights(main, rankOne, new Date()).reduce((a, b) =>
    b.weight > a.weight ? b : a,
  );
  return best.archetype?.name ?? "other";
}

interface Tally {
  games: number;
  bestCard: { power: number; name: string };
  swings: number[];
  margins: number[];
}
const tallies = new Map<string, Tally>();
const tallyOf = (name: string): Tally => {
  let t = tallies.get(name);
  if (!t) {
    t = { games: 0, bestCard: { power: 0, name: "" }, swings: [], margins: [] };
    tallies.set(name, t);
  }
  return t;
};

const margin = (s: GameState, id: string) => {
  const me = s.players.find((p) => p.id === id);
  const them = s.players.find((p) => p.id !== id);
  return me && them ? counterPowerOf(s, me) - getThreat(s, them.id) : 0;
};

function measure(record: GameRecord): void {
  let states: GameState[];
  try {
    states = replayAll(record);
  } catch {
    return;
  }
  const label: Record<string, string> = {};
  for (const deck of record.decks) label[deck.id] = archetypeOf(deck);
  for (const id of Object.keys(label)) tallyOf(label[id] as string).games++;
  // 1. The best single card, per its owner's archetype.
  for (const s of states)
    for (const p of s.players) {
      const t = tallyOf(label[p.id] as string);
      for (const stacks of Object.values(p.zones))
        for (const stack of stacks) {
          const top = stack[stack.length - 1];
          if (!top || !isBattle(s.cards[top.cardId])) continue;
          const power = getCounterPower(s, top);
          if (power > t.bestCard.power)
            t.bestCard = { power, name: s.cards[top.cardId]?.name ?? "?" };
        }
    }
  // 2. Each turn's swing in the turn player's margin, start of turn to start of the next.
  const starts = states.filter(
    (s, i) => i === 0 || s.turn !== states[i - 1]?.turn,
  );
  for (let i = 0; i + 1 < starts.length; i++) {
    const a = starts[i] as GameState;
    const b = starts[i + 1] as GameState;
    const t = tallyOf(label[a.turnPlayer] as string);
    t.swings.push(margin(b, a.turnPlayer) - margin(a, a.turnPlayer));
    t.margins.push(Math.abs(margin(b, a.turnPlayer)));
  }
}

const p90 = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((x, y) => x - y);
  return sorted[
    Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))
  ] as number;
};

let read = 0;
if (values.records)
  for (const f of files(values.records)) {
    measure(JSON.parse(readFileSync(f, "utf8")) as GameRecord);
    read++;
  }
if (values["bot-records"]) {
  const every = Math.max(1, Number(values.every));
  files(values["bot-records"])
    .filter((f) => f.includes("/records/"))
    .filter((_, i) => i % every === 0)
    .forEach((f) => {
      measure(JSON.parse(readFileSync(f, "utf8")) as GameRecord);
      read++;
    });
}

const rows = [...tallies.entries()]
  .map(([name, t]) => ({
    archetype: name,
    decks: t.games,
    bestCard: t.bestCard.power,
    bestCardName: t.bestCard.name,
    swingP90: p90(t.swings.filter((x) => x > 0)),
    marginP90: p90(t.margins),
  }))
  .sort((a, b) => b.decks - a.decks);
const all = [...tallies.values()];
const overall = {
  records: read,
  bestCard: Math.max(...all.map((t) => t.bestCard.power)),
  swingP90: p90(all.flatMap((t) => t.swings.filter((x) => x > 0))),
  marginP90: p90(all.flatMap((t) => t.margins)),
};
if (values.json) console.log(JSON.stringify({ overall, rows }, null, 2));
else {
  console.log(`${read} records`);
  for (const r of rows)
    console.log(
      `${r.archetype}: ${r.decks} decks, best single card ${r.bestCard} (${r.bestCardName}), swing p90 ${r.swingP90}, margin p90 ${r.marginP90}`,
    );
  console.log(
    `overall: best single card ${overall.bestCard}, swing p90 ${overall.swingP90}, margin p90 ${overall.marginP90}`,
  );
}
