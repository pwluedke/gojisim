import type { GameState, PlayerId } from "@gojisim/engine";
import data from "../../data/learned-priors.json";
import { BUCKETS, contextOf, featuresOf } from "./features";

/**
 * Bot-learning item 4B (`learnedPriors`): the learned move prior's score for a move, from the
 * card-free weights trained on deep-search labels (`pnpm teacher-train`). Higher means the deep
 * search gave that move more of its visits in similar positions. Scores are only comparable
 * between the moves of one decision (a softmax over them was fit).
 */
const WEIGHTS = (() => {
  if (data.buckets !== BUCKETS)
    throw new Error("learned-priors.json was fit for another bucket count");
  return Float64Array.from(data.weights as number[]);
})();

export function learnedScore(
  state: GameState,
  mover: PlayerId,
  key: string,
  context: readonly string[] = contextOf(state, mover),
): number {
  let s = 0;
  for (const f of featuresOf(state, mover, key, context)) s += WEIGHTS[f]!;
  return s;
}

/** The most a learned lift moves a new move's starting value (values are in [-1, 1]). */
export const LEARNED_CAP = 0.3;

/**
 * The lift for a newly expanded move: `scale` times its score minus the mean score of the moves
 * open at that node (`mean`, worked out once per node and cached by the caller), capped.
 */
export function learnedLift(
  score: number,
  mean: number,
  scale: number,
): number {
  return Math.max(-LEARNED_CAP, Math.min(LEARNED_CAP, scale * (score - mean)));
}
