import { rulesNameOf } from "@gojisim/cards";
import type { GameState } from "@gojisim/engine";

export { rulesNameOf };

/**
 * The rules name of a card in the game by its card id (6.1.1.4: a parallel printed under another
 * name has its base print's name), or undefined for an unknown id.
 */
export function rulesNameOfId(
  state: GameState,
  cardId: number,
): string | undefined {
  const data = state.cards[cardId];
  return data ? rulesNameOf(data) : undefined;
}
