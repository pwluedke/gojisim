import { CARDS_PACKAGE } from "@gojisim/cards";

// Built-in custom effect handlers register themselves (format.md piece CU).
import "./customHandlers";

export const ENGINE_PACKAGE = "@gojisim/engine";

export const ENGINE_DEPENDENCIES: readonly string[] = [CARDS_PACKAGE];

export { applyAction, getLegalActions, handPlayRankOver } from "./actions";
// A token counts as a battle card (Q39, 9.1.4.1).
export { destroyProtected, isBattle } from "./rules";
// #693 (EBP05-058): every card in a strategy area, including stacks under a strategy card.
export { strategyAreaCards } from "./state";
export {
  type AdvanceOptions,
  advanceMonster,
  advanceMonsterTo,
  retreatMonster,
  retreatMonsterTo,
} from "./movement";
export * from "./geometry";
export { nextMonsterCandidates } from "./counter";
export {
  activeMonster,
  type CardChange,
  cardChanges,
  counterPowerOf,
  counterProofAgainst,
  getCounterPower,
  getRank,
  getThreat,
  hasFlag,
  RAGE_THREAT,
} from "./stats";
export {
  abilitiesOf,
  fuelsBoardCard,
  hasAbilityData,
  REPLACEMENT_ORDER_IN_RULE_ACTION,
  resolvingEffect,
} from "./interpreter";
export {
  advance,
  advanceToDecision,
  cloneState,
  cloneStateGeneric,
  END_PHASE_HAND_SIZE,
  isAtPlayTiming,
  isWaiting,
  stepPhase,
} from "./phases";
export {
  buildLoopReport,
  checkInvariants,
  type LoopReport,
} from "./invariants";
export {
  canonicalState,
  LOOP_STEP_LIMIT,
  type LoopInfo,
  stateHash,
} from "./loop";
export {
  type DeckLegality,
  deckLegalityFor,
  type GameRecord,
  type MatchMode,
  replay,
  type SeatRecord,
  replayAll,
  startGame,
  type UndoEntry,
  type CommunityPost,
  type FeedbackEntry,
  type BugReport,
  type IdeaEntry,
  type CrashEntry,
  type ClassroomRating,
  type AdviceAnswer,
  type AdviceReason,
  type ClassroomAdvice,
  type ClassroomTurn,
} from "./record";
export {
  canUndo,
  KNOWLEDGE_BOUNDARIES,
  type UndoBoundary,
  undoBoundary,
  undoLast,
} from "./undo";
export { freezeShared, isFreezeGuardOn, setFreezeGuard } from "./freeze";
// The view-leak check (Dec 18): tests and stress turn it on; production never does.
export { isLeakCheckOn, setLeakCheck } from "./choices";
export { normalizeSeed } from "./rng";
export { reseedHidden } from "./reseed";
export {
  type CreateGameOptions,
  createGame,
  type PlayerSetup,
  STARTING_HAND_SIZE,
} from "./setup";
export * from "./types";
export * from "./view";
export * from "./boardModel";
export * from "./combos";
export * from "./classroom";
export {
  matchesMove,
  playScript,
  resolveStep,
  ScriptError,
  scriptDecks,
  scriptFirstPick,
  scriptStart,
  type ScriptMove,
  type ScriptStep,
  type TutorialScript,
} from "./tutorial";
