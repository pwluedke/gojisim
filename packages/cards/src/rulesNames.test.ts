import { describe, expect, it } from "vitest";
import { getAllCards, registerCards } from "./allCards";
import { type Card, rulesNameOf, withRulesNames } from "./schema";

const all = () => getAllCards();
/** A print by card number (and printed name, where two prints share a number). */
const print = (cardNumber: string, name?: string) => {
  const card = all().find(
    (c) =>
      c.cardNumber === cardNumber && (name === undefined || c.name === name),
  );
  if (!card) throw new Error(`No print ${cardNumber}`);
  return card;
};

// Rule 6.1.1.4: prints with one card number are one card, so a parallel printed under another
// name has its base print's name for the rules. The printed name stays for display.
describe("rules names of parallel prints (6.1.1.4)", () => {
  it("6.1.1.4: Noriko Shikishima EBP05-062++ has the rules name Gravity Beam, as its text says", () => {
    const noriko = print("EBP05-062++");
    expect(noriko.name).toBe("Noriko Shikishima");
    expect(noriko.text).toContain("treated as \u201cGravity Beam\u201d");
    expect(rulesNameOf(noriko)).toBe("Gravity Beam");
  });

  it.each([
    ["EBP01-020+", "Anguirus", "Anguirus (1968)"],
    ["EBP01-026+", "Jet Jaguar (2024)", "Jet Jaguar (2023)"],
    ["EBP01-027+", "Hedorah", "Hedorah (1971)"],
    ["EBP01-057+", "Mothra (Imago)", "Mothra (Imago) (1992)"],
    [
      "EBP01-076++",
      "The Great Monster's Battle at Mt. Fuji",
      "Destroy All Monsters",
    ],
    ["EBP02-042+", "Gigan (1973)", "Gigan (1972)"],
    ["EBP02-064+", "Gigan", "Gigan (1972)"],
    ["EBP05-053++", "Koichi Shikishima", "Pulse of Destruction"],
    ["EBP05-062++", "Noriko Shikishima", "Gravity Beam"],
  ])(
    "6.1.1.4: %s, printed %s, has the rules name %s",
    (number, printed, rules) => {
      const card = print(number, printed);
      expect(rulesNameOf(card)).toBe(rules);
    },
  );

  it("6.1.1.4: an English print of a Japanese promo keeps its English name (EPR-014), and the Japanese print takes it", () => {
    expect(rulesNameOf(print("EPR-014"))).toBe("Anti-Gravity Beam");
    expect(rulesNameOf(print("PR-014"))).toBe("Anti-Gravity Beam");
    expect(rulesNameOf(print("BP01-037"))).toBe("Godzilla (1995)");
  });

  it("6.1.1.4 guard: every print of one card number has one rules name, its English base print's", () => {
    const byNumber = new Map<string, Set<string>>();
    for (const c of all()) {
      const names = byNumber.get(c.deckCardNumber) ?? new Set<string>();
      names.add(rulesNameOf(c));
      byNumber.set(c.deckCardNumber, names);
    }
    const split = [...byNumber].filter(([, names]) => names.size > 1);
    expect(split).toEqual([]);
    for (const c of all()) {
      if (c.parentId === null || c.type === "Rage") continue;
      const base = all().find(
        (b) => b.deckCardNumber === c.deckCardNumber && b.parentId === null,
      );
      if (base && !/[\u3000-\u9fff\uff00-\uffef]/.test(base.name))
        expect(rulesNameOf(c), c.cardNumber).toBe(base.name);
    }
  });

  it("6.1.1.4: a print already named as its base gets no rules name, and display keeps the printed name", () => {
    expect(print("EBP01-074").rulesName).toBeUndefined();
    expect(print("EBP05-062++").rulesName).toBe("Gravity Beam");
  });

  it("6.1.1.4: a parallel added at runtime takes its base print's rules name", () => {
    const base = print("EBP05-062");
    const parallel: Card = {
      ...base,
      id: 999_901,
      cardNumber: "EBP05-062+++",
      isParallel: true,
      parentId: base.id,
      name: "Someone Else",
    };
    registerCards([parallel]);
    expect(rulesNameOf(print("EBP05-062+++"))).toBe("Gravity Beam");
  });

  it("withRulesNames drops a stale rules name that matches no base", () => {
    const card = { ...print("EBP01-074"), rulesName: "Wrong" };
    expect(withRulesNames([card])[0]?.rulesName).toBeUndefined();
  });
});
