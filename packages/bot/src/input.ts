import {
  type GameState,
  getLegalActions as engineLegalActions,
  getPlayerView,
  type Action,
  type PlayerId,
  type PlayerSetup,
  type PlayerView,
} from "@gojisim/engine";
import { landingWinsNow, withoutLandingPay } from "./legal";
import type { BotInput, BotSettings, Decklist, Knowledge } from "./types";

/** mulberry32 seeded from a string or number: uniform in [0, 1). */
export function seededRng(seed: string | number): () => number {
  let state =
    typeof seed === "number"
      ? seed >>> 0
      : [...seed].reduce(
          (h, ch) => Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0,
          0x811c9dc5,
        );
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Both decklists, keyed by player; `botInput` keeps only the bot's own (Q42). */
export function decklistsOf(
  decks: readonly PlayerSetup[],
): Record<PlayerId, Decklist> {
  return Object.fromEntries(
    decks.map((d) => [
      d.id,
      { monsterDeck: d.monsterDeck, mainDeck: d.mainDeck },
    ]),
  );
}

/**
 * Everything a bot gets for one decision, built only from what `botId` may see: its view, its
 * legal actions (concede left out), its own decklist and the public log. The opponent's decklist
 * is dropped here (Q42: presented, never shown, 6.3.1.1), so no caller can pass it on; only the
 * tools' `knowsDecklists: true` setting keeps it, for comparisons. #192: the tools'
 * `fullInformation: true` also marks the opponent's hand as revealed, so a determinization keeps
 * it and only the decks' order stays hidden (a diagnostic of what hidden information costs). `asOf` is the game's date (the
 * restriction list a guessed deck follows). The real state is used only to compute these; the
 * bot never receives it.
 */
export function botInput(
  state: GameState,
  botId: PlayerId,
  decks: Record<PlayerId, Decklist>,
  rng: () => number,
  settings: BotSettings = {},
  asOf?: string,
): BotInput {
  // `true` from code, "true" from a command line's `key=value` settings.
  const on = (key: string) =>
    settings[key] === true || settings[key] === "true";
  const full = on("fullInformation");
  const seen = full
    ? {
        ...state,
        revealed: [
          ...state.revealed,
          ...state.players
            .filter((p) => p.id !== botId)
            .flatMap((p) => p.hand.map((c) => c.instanceId)),
        ],
      }
    : state;
  const view = getPlayerView(seen, botId);
  const own = decks[botId];
  const knows = full || on("knowsDecklists");
  const knowledge: Knowledge = {
    decks: knows ? decks : own ? { [botId]: own } : {},
    log: view.log,
    ...(asOf ? { asOf } : {}),
  };
  // #819: the engine's list; the Landing-paid invasions go, but those whose win is guaranteed
  // on this real state (Paul's exception).
  const all = engineLegalActions(state, botId);
  const landingWins = landingWinsNow(state, all);
  return {
    view,
    legalActions: withoutLandingPay(
      state,
      all,
      Number(settings["noLandingPay"] ?? 1) > 0,
      landingWins,
    ).filter((a) => a.type !== "concede"),
    landingWins,
    knowledge,
    rng,
    settings,
  };
}

/**
 * #478 phase 4: a bot's input from a seat's own view, as a head to head browser has it (the
 * server sends the seat's `PlayerView` and legal actions; the player knows their own deck). For
 * the Advisor in a casual game against a person: it sees only what the advised player sees,
 * their hand, the board, the public zones and their own deck's contents (never its order), the
 * same as `botInput` builds from the whole state (a test checks they match).
 */
export function botInputFromView(
  view: PlayerView,
  legal: readonly Action[],
  own: Decklist | undefined,
  rng: () => number,
  settings: BotSettings = {},
  asOf?: string,
): BotInput {
  const me = view.viewer as PlayerId;
  const knowledge: Knowledge = {
    decks: own ? { [me]: own } : {},
    log: view.log,
    ...(asOf ? { asOf } : {}),
  };
  return {
    view,
    legalActions: legal.filter((a) => a.type !== "concede"),
    knowledge,
    rng,
    settings,
  };
}
