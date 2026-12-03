import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBot, weightedBot } from "@gojisim/bot";
import { type GameRecord, replay } from "@gojisim/engine";
import { describe, expect, it } from "vitest";
import { playMatchGame } from "../src/match";
import { matchupArgs, type Plan } from "../src/plan";

/** A record to cut, from a quick random-vs-weighted game on the official starters. */
function aRecord(): GameRecord {
  const dir = mkdtempSync(join(tmpdir(), "position-"));
  playMatchGame(
    { bot: randomBot },
    { bot: weightedBot },
    "pos",
    0,
    "official",
    60,
    {
      recordDir: dir,
    },
  );
  return JSON.parse(
    readFileSync(join(dir, "game-0.json"), "utf8"),
  ) as GameRecord;
}

describe("position checks (Paul, Dec 2): games played on from a recorded position", () => {
  const record = aRecord();
  const at = Math.min(20, record.actions.length - 1);
  const cut = replay(record, at);
  const decider = cut.pendingChoice?.player ?? cut.turnPlayer;
  const play = (game: number) =>
    playMatchGame(
      { bot: randomBot },
      { bot: randomBot },
      "pos-check",
      game,
      "official",
      60,
      {
        position: { record, at },
      },
    );

  it("bot a sits in the seat that decides at the position, in every game (no seat swap), and its first move is kept", () => {
    const games = [0, 1, 2, 3].map(play);
    for (const g of games) {
      expect(g.aSeat).toBe(decider);
      expect(g.first).toBeDefined();
      expect(g.decks).toEqual(["position P1", "position P2"]);
    }
  }, 60_000);

  it("the same seed plays the same game; other seeds play other futures", () => {
    const same = [play(5), play(5)].map((g) =>
      JSON.stringify([g.winner, g.turns, g.first]),
    );
    expect(same[0]).toBe(same[1]);
    const outcomes = new Set(
      Array.from({ length: 12 }, (_, k) => {
        const g = play(k);
        return JSON.stringify([g.winner, g.turns, g.first]);
      }),
    );
    expect(outcomes.size).toBeGreaterThan(1);
  }, 120_000);

  it("a plan's position entry runs `--position <record> --at N` instead of decks", () => {
    const plan: Plan = {
      name: "on",
      defaults: { seed: "s", deterministic: true },
      matchups: [{ id: "r506-a", position: "/p/r.json", at: 22, games: 40 }],
    };
    const args = matchupArgs(plan, plan.matchups[0] as Plan["matchups"][0]);
    expect(args.join(" ")).toContain("--position /p/r.json --at 22");
    expect(args).not.toContain("--a-deck");
    expect(args).not.toContain("--decks");
  });
});
