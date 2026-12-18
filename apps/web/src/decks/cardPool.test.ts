import { getAllCards } from "@gojisim/cards/test-decks";
import { describe, expect, it } from "vitest";
import {
  applyFilter,
  buildPool,
  facets,
  filterFromQuery,
  filterToQuery,
  movieOf,
  NO_FILTER,
  NO_MOVIE,
  SPOILER_SETS,
  setOf,
} from "./cardPool";

const pool = buildPool(getAllCards());
/** What the empty filter lists: everything but the spoiler sets (Set 5 until it's ticked). */
const unspoiled = pool.filter((e) => !SPOILER_SETS.includes(setOf(e)));
const byNumber = (n: string) => pool.find((e) => e.deckCardNumber === n);

describe("the Deckbuilder's card pool (#157)", () => {
  it("one entry per deck card number: English monster, battle and strategy prints only, the base print first", () => {
    expect(pool.length).toBeGreaterThan(300);
    expect(new Set(pool.map((e) => e.deckCardNumber)).size).toBe(pool.length);
    for (const e of pool) {
      expect(["Monster", "Battle", "Strategy"]).toContain(e.card.type);
      expect(
        e.prints.every((p) => p.unknownFields["Language"] === undefined),
      ).toBe(true);
      expect(e.prints.every((p) => p.deckCardNumber === e.deckCardNumber)).toBe(
        true,
      );
      expect(e.card.traits.includes("Token")).toBe(false);
    }
    // A card with parallel prints offers them as the art choice.
    const withArt = pool.find((e) => e.prints.length > 1);
    expect(withArt?.prints[0]?.parentId).toBeNull();
    expect(withArt?.prints.slice(1).every((p) => p.parentId !== null)).toBe(
      true,
    );
  });

  it("no filter shows everything; search reads name, text and traits; words combine", () => {
    expect(applyFilter(pool, NO_FILTER)).toHaveLength(unspoiled.length);
    const destoroyah = applyFilter(pool, { ...NO_FILTER, q: "destoroyah" });
    expect(destoroyah.length).toBeGreaterThan(0);
    expect(destoroyah.every((e) => e.search.includes("destoroyah"))).toBe(true);
    const both = applyFilter(pool, { ...NO_FILTER, q: "destoroyah perfect" });
    expect(both.length).toBeLessThanOrEqual(destoroyah.length);
    expect(both.every((e) => e.search.includes("perfect"))).toBe(true);
  });

  it("set, color, type, rank range, trait and keyword each narrow, and they combine", () => {
    const set = applyFilter(pool, { ...NO_FILTER, sets: ["ESD01"] });
    expect(set.length).toBeGreaterThan(0);
    expect(set.every((e) => setOf(e) === "ESD01")).toBe(true);
    const red = applyFilter(pool, { ...NO_FILTER, colors: ["Red"] });
    expect(red.every((e) => e.card.colors.includes("Red"))).toBe(true);
    const monsters = applyFilter(pool, { ...NO_FILTER, types: ["Monster"] });
    expect(monsters.every((e) => e.card.type === "Monster")).toBe(true);
    const ranks = applyFilter(pool, { ...NO_FILTER, rankMin: 2, rankMax: 3 });
    expect(
      ranks.every(
        (e) => e.card.rank !== null && e.card.rank >= 2 && e.card.rank <= 3,
      ),
    ).toBe(true);
    const godzilla = applyFilter(pool, { ...NO_FILTER, trait: "godzilla" });
    expect(godzilla.length).toBeGreaterThan(0);
    // #518: comma-separated traits, every one required; case and spaces ignored.
    const traitsOf = (e: (typeof pool)[number]) =>
      e.card.traits.map((t) => t.toLowerCase());
    const both = applyFilter(pool, {
      ...NO_FILTER,
      trait: " final wars ,WEAPON",
    });
    expect(both.length).toBeGreaterThan(0);
    expect(
      both.every(
        (e) =>
          traitsOf(e).includes("final wars") && traitsOf(e).includes("weapon"),
      ),
    ).toBe(true);
    const finalWars = applyFilter(pool, { ...NO_FILTER, trait: "Final Wars" });
    expect(both.length).toBeLessThan(finalWars.length);
    expect(
      applyFilter(pool, { ...NO_FILTER, trait: "Final Wars," }).length,
    ).toBe(finalWars.length);
    expect(
      filterFromQuery(
        filterToQuery({ ...NO_FILTER, trait: "Final Wars, Weapon" }),
      ).trait,
    ).toBe("Final Wars, Weapon");
    // #447: the invasion icon (1-step, 2-step); #450: every deck card has one (2.8).
    const twoStep = applyFilter(pool, { ...NO_FILTER, invasion: "2" });
    expect(twoStep.length).toBeGreaterThan(0);
    expect(twoStep.every((e) => e.card.invadeZones === 2)).toBe(true);
    const oneStep = applyFilter(pool, { ...NO_FILTER, invasion: "1" });
    expect(oneStep.length).toBeGreaterThan(0);
    expect(oneStep.every((e) => e.card.invadeZones === 1)).toBe(true);
    // Every card but the [overlord] monsters, printed without an invasion icon (2.8, glossary).
    const noIcon = unspoiled.filter(
      (e) => e.card.invadeZones !== 1 && e.card.invadeZones !== 2,
    );
    expect(noIcon.map((e) => e.deckCardNumber).sort()).toEqual([
      "EBP05-005",
      "EBP05-019",
    ]);
    expect(oneStep.length + twoStep.length).toBe(
      unspoiled.length - noIcon.length,
    );
    const burst = applyFilter(pool, { ...NO_FILTER, keyword: "burst" });
    expect(burst.length).toBeGreaterThan(0);
    expect(burst.every((e) => e.keywords.includes("burst"))).toBe(true);
    const all = applyFilter(pool, {
      ...NO_FILTER,
      sets: ["ESD01"],
      types: ["Monster"],
      colors: ["Red"],
    });
    expect(
      all.every(
        (e) =>
          setOf(e) === "ESD01" &&
          e.card.type === "Monster" &&
          e.card.colors.includes("Red"),
      ),
    ).toBe(true);
    expect(all.length).toBeLessThan(set.length);
  });

  it("#158: the Movie filter: a title, case-insensitive, or 'No movie' for cards without one", () => {
    const movies = facets(pool).movies;
    expect(movies.length).toBeGreaterThan(5);
    const title = movies.find((m) => m !== NO_MOVIE) as string;
    const of = applyFilter(pool, { ...NO_FILTER, movie: title.toUpperCase() });
    expect(of.length).toBeGreaterThan(0);
    expect(of.every((e) => movieOf(e) === title)).toBe(true);
    if (movies.includes(NO_MOVIE)) {
      const none = applyFilter(pool, { ...NO_FILTER, movie: NO_MOVIE });
      expect(none.every((e) => e.card.movie === null)).toBe(true);
    }
    // It combines with the others.
    const both = applyFilter(pool, {
      ...NO_FILTER,
      movie: title,
      types: ["Monster"],
    });
    expect(
      both.every((e) => movieOf(e) === title && e.card.type === "Monster"),
    ).toBe(true);
  });

  it("the facets list each filter's values", () => {
    const f = facets(pool);
    expect(f.sets).toEqual(expect.arrayContaining(["ESD01", "ESD02", "EBP01"]));
    expect(f.colors).toContain("Red");
    expect(f.keywords).toEqual(expect.arrayContaining(["burst", "evolution"]));
    expect(f.traits).toContain("Godzilla");
  });

  it("the filter round-trips through the URL; bad values are dropped", () => {
    const f = {
      ...NO_FILTER,
      q: "heat ray",
      sets: ["ESD01", "EBP02"],
      colors: ["Red"],
      types: ["Battle" as const],
      rankMin: 2,
      rankMax: 6,
      trait: "Godzilla",
      keyword: "burst",
      movie: "Godzilla (1954)",
      invasion: "2" as const,
      sort: "rank" as const,
    };
    expect(filterFromQuery(filterToQuery(f))).toEqual(f);
    expect(filterFromQuery("invasion=none").invasion).toBe("");
    expect(filterFromQuery("invasion=3").invasion).toBe("");
    expect(filterFromQuery("sort=name").sort).toBe("");
    expect(filterToQuery(NO_FILTER)).toBe("");
    expect(filterFromQuery("type=Rage,Monster&rankMin=x&rankMax=99")).toEqual({
      ...NO_FILTER,
      types: ["Monster"],
    });
  });

  it("#452: sort by rank, ties by card number; the default keeps card number order", () => {
    const byRank = applyFilter(pool, { ...NO_FILTER, sort: "rank" });
    expect(byRank).toHaveLength(unspoiled.length);
    for (let i = 1; i < byRank.length; i++) {
      const [a, b] = [byRank[i - 1]!, byRank[i]!];
      const ra = a.card.rank ?? Number.POSITIVE_INFINITY;
      const rb = b.card.rank ?? Number.POSITIVE_INFINITY;
      expect(ra).toBeLessThanOrEqual(rb);
      if (ra === rb) expect(pool.indexOf(a)).toBeLessThan(pool.indexOf(b));
    }
    expect(applyFilter(pool, NO_FILTER)).toEqual(unspoiled);
    // It sorts what the other filters leave.
    const red = applyFilter(pool, {
      ...NO_FILTER,
      colors: ["Red"],
      sort: "rank",
    });
    expect(red.every((e) => e.card.colors.includes("Red"))).toBe(true);
  });

  it("searches the card text, not just names", () => {
    const entry = pool.find(
      (e) =>
        /counter phase/i.test(e.search) && !/counter phase/i.test(e.card.name),
    );
    expect(entry).toBeDefined();
    expect(
      applyFilter(pool, { ...NO_FILTER, q: "counter phase" }).some(
        (e) => e.deckCardNumber === entry?.deckCardNumber,
      ),
    ).toBe(true);
    expect(pool.some((e) => e.search.includes("[object object]"))).toBe(false);
  });

  it("finds a known card by number", () => {
    expect(byNumber("ESD01-001")?.card.name).toBeTruthy();
  });

  it("Set 5 (EBP05) is listed by default (Paul, Dec 18), and the URL still shares a view with it on", () => {
    const set5 = pool.filter((e) => setOf(e) === "EBP05");
    expect(set5.length).toBeGreaterThan(0);
    expect(SPOILER_SETS).toEqual([]);
    // Listed by default, and by another filter alone.
    expect(applyFilter(pool, NO_FILTER).some((e) => setOf(e) === "EBP05")).toBe(
      true,
    );
    expect(
      applyFilter(pool, { ...NO_FILTER, colors: ["Red"] }).some(
        (e) => setOf(e) === "EBP05",
      ),
    ).toBe(true);
    // An old link that ticks only other sets still leaves it out.
    expect(
      applyFilter(pool, { ...NO_FILTER, sets: ["EBP04"] }).some(
        (e) => setOf(e) === "EBP05",
      ),
    ).toBe(false);
    // Ticking it lists its cards.
    const on = { ...NO_FILTER, sets: ["EBP05"] };
    expect(applyFilter(pool, on)).toEqual(set5);
    // The shared URL keeps it on, alongside other sets too.
    expect(filterToQuery(on)).toBe("set=EBP05");
    expect(filterFromQuery("?set=EBP05")).toEqual(on);
    const both = filterFromQuery(
      filterToQuery({ ...NO_FILTER, sets: ["EBP04", "EBP05"] }),
    );
    expect(applyFilter(pool, both).map(setOf).sort()).toEqual(
      pool
        .filter((e) => ["EBP04", "EBP05"].includes(setOf(e)))
        .map(setOf)
        .sort(),
    );
    // The Set filter still offers it.
    expect(facets(pool).sets).toContain("EBP05");
  });
});
