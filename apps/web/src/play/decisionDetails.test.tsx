import type { Action } from "@gojisim/engine";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Advice } from "../game/useAdvisor";
import { BotThinking, DecisionScores, DecisionWhy } from "./AdvisorPanel";

const pass: Action = { type: "pass", player: "P2" };
const concede: Action = { type: "concede", player: "P2" };
const decision: Advice = {
  actionIndex: 12,
  player: "P2",
  turn: 4,
  trace: {
    pick: pass,
    blundered: false,
    alternatives: [
      { action: pass, visits: 600, winRate: 0.62 },
      { action: concede, visits: 10, winRate: 0.01 },
    ],
    rules: [
      {
        id: "play rule 1",
        effect: "favored",
        actions: [pass],
        text: "A same-rank stack every turn.",
      },
    ],
  },
  plan: [],
  story: "It passes: nothing it holds beats waiting.",
};
const label = (a: Action) => (a.type === "pass" ? "Pass" : "Concede");

describe("#478 gap 2: the shared decision parts", () => {
  it("DecisionWhy and DecisionScores show the story, the alternatives and the rules under their prefix", () => {
    const html = renderToStaticMarkup(
      <>
        <DecisionWhy advice={decision} prefix="classroom-bot" />
        <DecisionScores
          advice={decision}
          labelOf={label}
          prefix="classroom-bot"
        />
      </>,
    );
    expect(html).toContain('data-testid="classroom-bot-why"');
    expect(html).toContain("nothing it holds beats waiting");
    expect(html).toContain('data-testid="classroom-bot-alternatives"');
    expect(html).toContain("62% to win");
    expect(html).toContain("play rule 1");
    // The Advisor's own ids stay as they were (the default prefix).
    expect(renderToStaticMarkup(<DecisionWhy advice={decision} />)).toContain(
      'data-testid="advisor-why"',
    );
  });

  it("BotThinking: the latest decision's turn and move, or a note before the first", () => {
    const html = renderToStaticMarkup(
      <BotThinking decision={decision} labelOf={label} />,
    );
    expect(html).toContain("Turn 4, the bot played:");
    expect(html).toContain('data-testid="bot-thinking-why"');
    expect(
      renderToStaticMarkup(<BotThinking decision={null} labelOf={label} />),
    ).toContain('data-testid="bot-thinking-empty"');
  });
});
