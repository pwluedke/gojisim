import { parseDeckList } from "@gojisim/cards/deck-lists";
import type { AccountDeck } from "../game/accountSync";
import { starterLabel } from "../game/decks";
import type { DeckChoice } from "./client";

/** One entry in the Online screen's "Your deck" picker. */
export interface DeckOption {
  key: string;
  label: string;
  tags: string[];
  choice: DeckChoice;
}

export const STARTERS: DeckOption[] = (
  ["ESD01", "ESD02", "ESD03", "ESD04", "ESD05"] as const
).map((set) => ({
  key: `official:${set}`,
  label: starterLabel(set),
  tags: [],
  choice: { source: "official", set },
}));

/**
 * The player's account decks as picker entries, by name (#513): each one's tags come from its
 * list's tag line, never from the list itself, so an entry reads "name (tag, tag)".
 */
export function accountDeckOptions(
  decks: readonly AccountDeck[],
): DeckOption[] {
  return decks
    .filter((d) => !d.deleted)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((d) => ({
      key: `mine:${d.id}`,
      label: d.name,
      tags: parseDeckList(d.list).decks[0]?.tags ?? [],
      choice: { source: "mine", id: d.id },
    }));
}

/** An entry's text in the picker: its name, then its tags in parentheses when it has any. */
export const optionText = (o: DeckOption) =>
  o.tags.length ? `${o.label} (${o.tags.join(", ")})` : o.label;
