import { readdirSync, readFileSync } from "node:fs";
import type { Action, GameState } from "@gojisim/engine";
import { describe, expect, it, vi } from "vitest";
import { RULE_PHRASES } from "../rulePhrases";
import { mark } from "../trace";
import type { Rule } from "../rules/defineRule";
import { SWITCHES } from "../switches";
import "./rules";
import { cardRuleRemovals, runPlanRules } from "./run";
import { allRules, registerRule } from "./store";

const RULES_DIR = new URL("../rules/", import.meta.url).pathname;
const REGISTRY = new URL("./rules.ts", import.meta.url).pathname;

// Stand-in moves: the runner only reads their `type` and their identity.
const pass = { type: "pass", player: "P1" } as Action;
const rage = { type: "gainRage", player: "P1" } as unknown as Action;
const concede = { type: "concede", player: "P1" } as Action;
const actions = [pass, rage, concede];
const ctx = {
  state: {} as GameState,
  actions,
  me: "P1" as const,
  own: undefined,
  theirs: undefined,
};
const fresh = () => ({
  against: new Set<Action>(),
  rescued: new Set<Action>(),
  pruned: new Set<Action>(),
});
// A real switch name, so `ruleOn` finds its option key.
const SWITCH = SWITCHES.find((s) => s.group === "wrangler")!;
const OPTION: string = (SWITCH as { option?: string }).option ?? SWITCH.name;
// A stand-in rule, not registered (`defineRule` would add it to the store the plans read).
const defineRule = <R extends Rule>(rule: R): R => rule;
/** The rule files in src/rules/, by name. */
const ruleFiles = () =>
  readdirSync(RULES_DIR)
    .filter((f) => f.endsWith(".ts") && !f.includes(".test."))
    .map((f) => f.replace(/\.ts$/, ""))
    .filter((n) => n !== "defineRule");

describe("the rule registry (Paul, Dec 2: a rule in its own file, no conflicts)", () => {
  it("every rule file in src/rules/ is imported and registered, each id once, with a real switch and its own phrases", async () => {
    const registry = readFileSync(REGISTRY, "utf8");
    const ids: string[] = [];
    for (const name of ruleFiles()) {
      expect(registry).toContain(`import "../rules/${name}";`);
      const rule = ((await import(`../rules/${name}.ts`)) as { default: Rule })
        .default;
      ids.push(rule.id);
      expect(allRules()).toContain(rule);
    }
    // No two files share an id (a second registration of an id would be dropped).
    expect(new Set(ids).size).toBe(ids.length);
    expect(allRules().length).toBe(ids.length);
    for (const r of allRules()) {
      expect(SWITCHES.map((s) => s.name)).toContain(r.switch);
      // Its phrases live in its file, not also in the shared table.
      expect(RULE_PHRASES[r.id]).toBeUndefined();
      for (const p of [r.chose, r.leftOut]) {
        expect(p).toMatch(/^[a-z0-9]/);
        expect(p).not.toMatch(/\.$/);
      }
    }
  });

  it("the registry is import lines alone, so a line-by-line merge can only add whole lines", () => {
    for (const line of readFileSync(REGISTRY, "utf8").split("\n"))
      if (line !== "")
        expect(line).toMatch(/^\/\/ |^import "\.\.\/rules\/[A-Za-z0-9]+";$/);
  });

  it("a registration that comes in twice (a duplicated import line) changes nothing", () => {
    const before = allRules();
    for (const r of before) registerRule({ ...r, order: r.order + 100 });
    expect(allRules()).toEqual(before);
    expect(allRules().map((r) => r.order)).toEqual(before.map((r) => r.order));
  });

  it("the run order comes from each rule's order, never from import order (Monarch, Dec 3)", async () => {
    // The real rules plus two for one place, whose order is the reverse of their ids'.
    const seen: string[] = [];
    const extra: Rule[] = [
      ["a", 2],
      ["b", 1],
    ].map(([x, order]) =>
      defineRule({
        id: `test rule ${x}`,
        where: "spaceg",
        order: order as number,
        switch: SWITCH.name,
        chose: String(x),
        leftOut: String(x),
        apply: () => void seen.push(String(x)),
      }),
    );
    const rules = [...allRules(), ...extra];
    // Registered into a fresh store in `list`'s order, as shuffled import lines would.
    const runIn = async (list: Rule[]) => {
      vi.resetModules();
      const store = await import("./store");
      for (const r of list) store.registerRule(r);
      const run = await import("./run");
      seen.length = 0;
      run.runPlanRules("spaceg", fresh(), ctx, {});
      return { ids: store.allRules().map((r) => r.id), seen: [...seen] };
    };
    const first = await runIn(rules);
    expect(first.seen).toEqual(["b", "a"]);
    let seed = 7;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let k = 0; k < 6; k++) {
      const shuffled = rules
        .map((r) => [rand(), r] as const)
        .sort((x, y) => x[0] - y[0])
        .map(([, r]) => r);
      const again = await runIn(k === 0 ? [...rules].reverse() : shuffled);
      expect(again.ids).toEqual(first.ids);
      expect(again.seen).toEqual(["b", "a"]);
    }
    vi.resetModules();
  });

  it("a plan's rules run after its body, lowest order first, only with their switch on", () => {
    const seen: string[] = [];
    const rules: Rule[] = [
      defineRule({
        id: "test rule b",
        where: "wrangler",
        order: 2,
        switch: SWITCH.name,
        chose: "b",
        leftOut: "b",
        apply: ({ against }) => {
          seen.push("b");
          mark(against, pass, "test rule b", "against");
        },
      }),
      defineRule({
        id: "test rule a",
        where: "wrangler",
        order: 1,
        switch: SWITCH.name,
        chose: "a",
        leftOut: "a",
        apply: () => void seen.push("a"),
      }),
      defineRule({
        id: "test rule tangler",
        where: "tangler",
        order: 0,
        switch: SWITCH.name,
        chose: "t",
        leftOut: "t",
        apply: () => void seen.push("t"),
      }),
    ];
    const v = runPlanRules("wrangler", fresh(), ctx, {}, rules);
    expect(seen).toEqual(["a", "b"]);
    expect(v.against.has(pass)).toBe(true);
    // The switch off: nothing runs.
    seen.length = 0;
    const off = runPlanRules(
      "wrangler",
      fresh(),
      ctx,
      { [OPTION]: false },
      rules,
    );
    expect(seen).toEqual([]);
    expect(off.against.size).toBe(0);
  });

  it("a plan's guards hold after its rules: never against, nor pruning, every move but conceding", () => {
    const all = defineRule({
      id: "test rule all",
      where: "wrangler",
      order: 0,
      switch: SWITCH.name,
      chose: "x",
      leftOut: "x",
      apply: ({ against, pruned }) => {
        for (const a of [pass, rage]) {
          against.add(a);
          pruned?.add(a);
        }
      },
    });
    const v = runPlanRules("wrangler", fresh(), ctx, {}, [all]);
    expect(v.against.size).toBe(0);
    expect(v.pruned.size).toBe(0);
  });

  it("with no rules registered for a place, the verdict comes back untouched", () => {
    const v = fresh();
    v.against.add(pass);
    expect(runPlanRules("spaceg", v, ctx, {}, [])).toBe(v);
    expect([...v.against]).toEqual([pass]);
    expect(cardRuleRemovals(ctx, {}, [])).toEqual([]);
  });

  it("a card rule returns the moves it removes, under its id, only with its switch on", () => {
    const rule = defineRule({
      id: "test card rule",
      where: "cardRulesDead",
      order: 0,
      switch: SWITCH.name,
      chose: "c",
      leftOut: "c",
      apply: ({ actions: list }) => list.filter((a) => a.type === "pass"),
    });
    expect(cardRuleRemovals(ctx, {}, [rule])).toEqual([
      ["test card rule", [pass], false, false],
    ]);
    expect(cardRuleRemovals(ctx, { [OPTION]: false }, [rule])).toEqual([]);
  });
});
