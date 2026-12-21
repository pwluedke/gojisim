import { buildTestDeck, getAllCards } from "@gojisim/cards/test-decks";
import {
  advanceToDecision,
  applyAction,
  boardModel,
  type GameState,
  getLegalActions,
  type SeatId,
  startGame,
} from "@gojisim/engine";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  actionLabel,
  choiceHeading,
  choiceSource,
  evolvingCard,
} from "../game/labels";
import { stateFromView } from "../online/shadow";
import { ChoiceModal } from "./ChoiceModal";

/*
 * Paul and Ian, Dec 20: "evolve all" (Guardians Awaken, EBP01-063) asks which card evolves next,
 * and every prompt names and shows the card being evolved, online as in a local game.
 */

const real = (number: string) =>
  getAllCards().find((c) => c.cardNumber === number && c.parentId === null)!;

const FROM = real("EBP01-044");
const INTO = real("EBP01-050");

/** The turn player activates Guardians Awaken with an EBP01-044 in zones 2 and 5. */
function awaken(): { state: GameState; me: SeatId } {
  const state = startGame({
    seed: 3,
    decks: [
      { id: "P1", ...buildTestDeck("ESD01", "evolve-0") },
      { id: "P2", ...buildTestDeck("ESD02", "evolve-1") },
    ],
    chooseEvolveOrder: ["P1", "P2"],
  });
  const me = state.players.find((p) => p.id === state.turnPlayer)!;
  const add = (card: typeof FROM) => {
    state.cards = { ...state.cards, [card.id]: card };
    return {
      instanceId: `c${state.nextInstanceId++}`,
      cardId: card.id,
      owner: me.id,
    };
  };
  me.zones[2] = [[add(FROM)]];
  me.zones[5] = [[add(FROM)]];
  me.deck.push(add(INTO), add(INTO));
  // Far enough on to play a rank 4 strategy card.
  me.monsterPosition = 6;
  const guardians = add(real("EBP01-063"));
  me.hand.push(guardians);
  return {
    state: advanceToDecision(
      applyAction(state, {
        type: "activateStrategy",
        player: me.id,
        cardInstanceId: guardians.instanceId,
        strategyZone: 1,
      }),
    ),
    me: me.id as SeatId,
  };
}

const pick = (state: GameState, me: string, optionId: string) =>
  advanceToDecision(
    applyAction(state, {
      type: "choose",
      player: me,
      choiceId: state.pendingChoice!.id,
      optionId,
    }),
  );

/** The choice window as the player choosing sees it in an online game. */
function online(state: GameState, me: SeatId) {
  const shown = stateFromView(boardModel(state, me).view);
  const name = (id: string) => (id === me ? "You" : "Bo");
  return {
    shown,
    heading: choiceHeading(shown, name),
    html: renderToStaticMarkup(
      <ChoiceModal
        state={shown}
        heading={choiceHeading(shown, name)}
        source={choiceSource(shown)}
        actions={getLegalActions(state, me)}
        manualCards={[]}
        onAction={() => {}}
        labelOf={(a) => actionLabel(shown, a)}
      />,
    ),
  };
}

describe("evolving several cards (5.17, 12.6.2)", () => {
  it("asks which card evolves next, with each card's zone", () => {
    const { state, me } = awaken();
    const { heading, html } = online(state, me);
    expect(heading).toBe("You are choosing which card evolves next");
    expect(html).toContain("Zone 2");
    expect(html).toContain("Zone 5");
    expect(html).not.toContain('data-testid="choice-evolving"');
  });

  it("the search names and shows the card being evolved, and every target has its picture", () => {
    const { state, me } = awaken();
    const mine = state.players.find((p) => p.id === me)!;
    const searching = pick(state, me, mine.zones[5][0]![0]!.instanceId);
    const { heading, html, shown } = online(searching, me);
    expect(evolvingCard(shown)).toMatchObject({
      zone: 5,
      card: { id: FROM.id },
    });
    expect(heading).toBe(
      `You are choosing what ${FROM.name} in zone 5 evolves into`,
    );
    expect(html).toContain('data-testid="choice-evolving"');
    expect(html).toContain(`src="/cards/${FROM.id}-thumb.webp"`);
    expect(html).toContain(`src="/cards/${INTO.id}-thumb.webp"`);
    expect(html).not.toContain("Take c");
  });

  it("the other player isn't told more than before: no card named, no options", () => {
    const { state, me } = awaken();
    const mine = state.players.find((p) => p.id === me)!;
    const searching = pick(state, me, mine.zones[5][0]![0]!.instanceId);
    const other: SeatId = me === "P1" ? "P2" : "P1";
    const shown = stateFromView(boardModel(searching, other).view);
    expect(evolvingCard(shown)).toBeNull();
    expect(shown.pendingChoice?.options).toEqual([]);
  });
});
