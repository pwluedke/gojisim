import {
  type Action,
  advanceToDecision,
  applyAction,
  type GameState,
  type PlayerId,
} from "@gojisim/engine";

/**
 * The play rule for Engineered Future (ESD05-005, Nov 5, 2026), part of the Hard rules layer:
 * activating it is dead unless resolving it would play a target: Mecha-King Ghidorah
 * (EBP02-068), King Ghidorah (2024) (EBP01-074; it turns on Gravity Beam, EPR-019), Godzilla, King
 * of the Monsters (EBP01-075), M.O.G.U.E.R.A. (EBP02-067) or GAM (EBP01-073; the engine plays GAM
 * only with its own condition met, 8+ monster cards in the discard pile). By rank the engine's
 * highest playable card already follows the rule's order. And (Nov 5, later) with a target there, it
 * is played: the main phase doesn't end (`pass`) while it could be. What it would play is read
 * from the engine's resolution, choices answered with their first option, not guessed from the
 * discard pile.
 */
export const ENGINEERED_FUTURE = "ESD05-005";
const ABILITY = "ESD05-005#engineered-future";
export const WORTH_IT = new Set([
  "EBP02-068",
  "EBP01-074",
  "EBP01-075",
  "EBP02-067",
  "EBP01-073",
]);
/**
 * #818 (`mechaKingEbp05`): `WORTH_IT` with Mecha-King Ghidorah's EBP05 print, EBP05-049 (rank 23,
 * the same play rule as EBP02-068).
 */
export const WORTH_IT_EBP05: ReadonlySet<string> = new Set([
  ...WORTH_IT,
  "EBP05-049",
]);
/** The worth-it list for the `mechaKingEbp05` setting. */
export const worthIt = (ebp05 = true): ReadonlySet<string> =>
  ebp05 ? WORTH_IT_EBP05 : WORTH_IT;
/** Choices a simulated resolution may answer before it gives up (then the play is kept). */
const MAX_CHOICES = 30;

/** The deck card number Engineered Future's resolution plays, `null` for none, `undefined` if unknown. */
export function constructedFuturePlays(
  state: GameState,
  action: Action,
): string | null | undefined {
  return simulateConstructedFuture(state, action).plays;
}

/**
 * Engineered Future's resolution in the engine, choices answered with their first option: what
 * it plays (`null` for none, `undefined` if the simulation can't follow it) and the state then.
 */
export function simulateConstructedFuture(
  state: GameState,
  action: Action,
): { plays: string | null | undefined; after: GameState | null } {
  try {
    let s = advanceToDecision(applyAction(state, action));
    for (let i = 0; i < MAX_CHOICES; i++) {
      const placed = s.log
        .slice(state.log.length)
        .find(
          (e) =>
            e.type === "place" &&
            e.payload["abilityId"] === ABILITY &&
            e.payload["played"],
        );
      if (placed)
        return {
          plays:
            s.cards[placed.payload["cardId"] as number]?.deckCardNumber ?? null,
          after: s,
        };
      const choice = s.pendingChoice;
      if (!choice) return { plays: null, after: s };
      const option =
        choice.options.find((o) => o.id !== "done") ?? choice.options[0];
      if (!option) return { plays: undefined, after: null };
      s = advanceToDecision(
        applyAction(s, {
          type: "choose",
          player: choice.player,
          choiceId: choice.id,
          optionId: option.id,
        }),
      );
    }
  } catch {
    // A resolution the simulation can't follow: keep the play.
  }
  return { plays: undefined, after: null };
}

/** The Engineered Future activations the play rule rules out. */
export function constructedFutureDead(
  state: GameState,
  actions: readonly Action[],
  player: PlayerId,
  worth: ReadonlySet<string> = WORTH_IT_EBP05,
): Set<Action> {
  const dead = new Set<Action>();
  const me = state.players.find((p) => p.id === player);
  if (!me) return dead;
  for (const action of actions) {
    if (action.type !== "activateStrategy") continue;
    const card = me.hand.find((c) => c.instanceId === action.cardInstanceId);
    if (!card || state.cards[card.cardId]?.deckCardNumber !== ENGINEERED_FUTURE)
      continue;
    const plays = constructedFuturePlays(state, action);
    if (plays !== undefined && (plays === null || !worth.has(plays)))
      dead.add(action);
  }
  return dead;
}

/**
 * The rule "if it can bring back a target, play it" (Nov 5, 2026): in the player's main phase, with
 * a Engineered Future activation that would bring back a target, ending the main phase (`pass`)
 * is dead. Other plays stay, so a card that makes it resolvable (a third battle card) can go first.
 */
export function constructedFuturePassDead(
  state: GameState,
  actions: readonly Action[],
  player: PlayerId,
  worth: ReadonlySet<string> = WORTH_IT_EBP05,
): Set<Action> {
  const dead = new Set<Action>();
  if (
    state.turnPlayer !== player ||
    state.pendingChoice ||
    state.step !== "7.3.2"
  )
    return dead;
  const me = state.players.find((p) => p.id === player);
  if (!me) return dead;
  const ready = actions.some((action) => {
    if (action.type !== "activateStrategy") return false;
    const card = me.hand.find((c) => c.instanceId === action.cardInstanceId);
    if (!card || state.cards[card.cardId]?.deckCardNumber !== ENGINEERED_FUTURE)
      return false;
    const plays = constructedFuturePlays(state, action);
    return plays !== undefined && plays !== null && worth.has(plays);
  });
  if (ready) for (const a of actions) if (a.type === "pass") dead.add(a);
  return dead;
}
