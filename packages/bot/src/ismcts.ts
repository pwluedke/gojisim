import { contextOf } from "./learned/features";
import { learnedLift, learnedScore } from "./learned/prior";
import { registeredSwitches } from "./registry/switches";
import { keepPayoffDead } from "./keepPayoff";
import {
  type Action,
  advanceToDecision,
  applyAction,
  type CardInstance,
  type GameState,
  getLegalActions,
  type PlayerId,
} from "@gojisim/engine";
import {
  type Alternative,
  type DecisionTrace,
  type RuleNote,
  ruleInfo,
  report,
  type TraceSink,
  withTrace,
} from "./trace";
import {
  pickWith,
  plausiblePick,
  stateBoard,
  tacticalPick,
  weightedPick,
} from "./baseline";
import { constructedFutureDead } from "./cfPlay";
import { cfPlanDead } from "./cfPlan";
import { cfTargetDead } from "./cfTarget";
import {
  groupOptions,
  registeredOptions,
  SWITCH_DEFAULTS,
  type SwitchSettings,
} from "./switches/settings";
import { determinize } from "./determinize";
import { seededRng } from "./input";
import { finalWarsDead, mxPlanVerdict } from "./mxPlan";
import { type MxPlanOptions, mxPlanV2Verdict } from "./mxPlanV2";
import {
  DEFAULT_WEIGHTS,
  type EvalOptions,
  evaluate,
  type Weights,
} from "./evaluate";
import { deadKeys, strategyZoneDuplicateKeys, zeroInvadeKeys } from "./prune";
import {
  type CardRulesOptions,
  cardRulesDead,
  finalCounterPlays,
  landingIntoCounter,
  pushesIntoCounter,
  winsNow,
  removalBelowPrice,
  removalOptions,
  removalBestPicks,
  rescuedPlays,
} from "./cardRules";
import { type FestOptions, festVerdict } from "./festPlan";
import { hasPlan, noPlanVerdict } from "./noPlan";
import { comboVerdict } from "./comboVerdict";
import {
  type SpaceGOptions,
  spacegCostDead,
  spacegKeepGodDead,
  spacegVerdict,
} from "./spacegPlan";
import {
  type TanglerOptions,
  tanglerFearStrictPasses,
  tanglerVerdict,
} from "./tanglerPlan";
import { wranglerVerdict } from "./wranglerPlan";
import { type WranglerOptions, wranglerV2Verdict } from "./wranglerPlanV2";
import {
  applyRules,
  GAM,
  type PlayRuleOptions,
  type RageOrStack,
  stackFirstRage,
  RULE_BONUS,
} from "./rules";
import { counterWithin, playOut } from "./counterReach";
import type { Bot, BotInput, BotSettings, Decklist } from "./types";

/**
 * Single-observer information-set MCTS (M6c). Each iteration samples a determinization (M6a) and
 * walks one shared tree from the root, using only the actions legal in that determinization.
 * Selection is UCB1 with availability counts: a child's "parent visits" are the times it was
 * available. Opponent decisions are tree nodes too, valued from the opponent's side. Leaves get a
 * short rollout, then `evaluate` from the bot's side.
 */

/** The search's own settings; the switches' settings come from their files (#402). */
export interface SearchSettings {
  /** Iteration budget. */
  iterations: number;
  /** Time budget in milliseconds; whichever budget runs out first ends the search. */
  maxMs: number;
  /** UCB1 exploration constant (values are in [-1, 1]). */
  exploration: number;
  rollout: "none" | "weighted" | "greedy" | "tactical";
  /** Opponent turns a rollout plays to the end of (1: until the end of the opponent's next turn). */
  rolloutTurns: number;
  /** Decisions a rollout may take before it stops. */
  rolloutDecisions: number;
  /** 0: play the most visited action; above 0, sample from visits ^ (1 / temperature). */
  temperature: number;
  /** Chance to blunder instead of searching: a plausible pick (`plausiblePick`, #132). */
  blunder: number;
  /** 1: a blunder is a uniformly random legal action, as before #132 (for comparisons). */
  uniformBlunder: number;
  /** M13a: 1 leaves dead strategy activations (`prune.ts`) out of the root's actions. */
  prune: number;
  /**
   * M13c (#75): virtual visits a new node starts with at its static evaluation (progressive
   * bias), so a clear static preference isn't erased by play-out noise. 0 is off.
   */
  priorVisits: number;
}

export type IsmctsSettings = SearchSettings & SwitchSettings;
export const ISMCTS_DEFAULTS: IsmctsSettings = {
  iterations: 1000,
  maxMs: 1000,
  exploration: 0.7,
  rollout: "weighted",
  rolloutTurns: 1,
  rolloutDecisions: 60,
  temperature: 0,
  blunder: 0,
  uniformBlunder: 0,
  prune: 0,
  priorVisits: 0,
  // #402: every switch's default, from its file in `switches/`.
  ...SWITCH_DEFAULTS,
};

/** #191 and `recognizerRankOne` (Dec 8): how determinizations use the deck recognizer. */
function recognizerOptions(settings: IsmctsSettings) {
  return {
    recognizer: settings.recognizer > 0,
    ...(settings.recognizerRankOne > 0 ? { rankOneMore: true } : {}),
  };
}

/** Reads ISMCTS settings from a bot's settings, with defaults. */
export function ismctsSettings(settings: BotSettings): IsmctsSettings {
  const out = { ...ISMCTS_DEFAULTS } as Record<string, number | string>;
  for (const key of Object.keys(ISMCTS_DEFAULTS)) {
    const value = settings[key];
    if (value === undefined) continue;
    out[key] =
      key === "rollout" || key === "cfTarget" ? String(value) : Number(value);
  }
  // A registered (private) switch's setting (`registry/switches.ts`): kept, so its plan reads it.
  for (const sw of registeredSwitches()) {
    const value = settings[sw.name];
    if (value !== undefined) out[sw.name] = Number(value);
  }
  const overrides = Object.fromEntries(
    Object.entries(settings)
      .filter(([key]) => key.startsWith("w."))
      .map(([key, value]) => [key.slice(2), Number(value)]),
  );
  return {
    ...(out as unknown as IsmctsSettings),
    ...(Object.keys(overrides).length > 0 ? { overrides } : {}),
  };
}

/**
 * The plans' kills at the root (Engineered Future, the Final Wars ruling), kept apart from the
 * general rules' so they can win a conflict (`combineDead`).
 */
/** How many guesses of the opponent's hand play rule 3's rage test reads (the first is the search's own). */
export const RULE3_GUESSES = 8;

/**
 * Play rule 3's rage test (Nov 19): across guesses of the opponent's hidden cards, whether
 * discarding `rage` for rage stops the opponent's counter next turn (7.4.2) in at least half of
 * them: with the turn ended as it is they make it (their board, or up to 3 battle card plays,
 * `counterWithin`), with the rage first they don't.
 */
export function rageStopsCounter(
  guesses: readonly GameState[],
  rage: Action,
  me: PlayerId,
): boolean {
  const pass: Action = { type: "pass", player: me };
  let flips = 0;
  for (const g of guesses) {
    const opponent = g.players.find((p) => p.id !== me)?.id;
    if (!opponent) continue;
    const without = playOut(g, pass, me);
    const raged = playOut(g, rage, me);
    const withRage = raged && playOut(raged, pass, me);
    if (!without || !withRage) continue;
    if (counterWithin(without, opponent) && !counterWithin(withRage, opponent))
      flips++;
  }
  return guesses.length > 0 && flips * 2 >= guesses.length;
}

/** Play rule 3's new form for the search's root: the first guess and `RULE3_GUESSES - 1` more. */
function rageOrStack(
  first: GameState,
  input: BotInput,
  settings: IsmctsSettings,
  me: PlayerId,
): RageOrStack {
  let guesses: GameState[] | null = null;
  return {
    rageStopsCounter: (a) => {
      // Drawn only when a card one rank up is in hand, on their own seed (the search's stays put).
      if (!guesses) {
        const rng = seededRng(`rule3-${input.view.turn}`);
        guesses = [
          first,
          ...Array.from({ length: RULE3_GUESSES - 1 }, () =>
            determinize(
              input.view,
              input.knowledge,
              rng,
              recognizerOptions(settings),
            ),
          ),
        ];
      }
      return rageStopsCounter(guesses, a, me);
    },
  };
}

/** Stack first's GAM exception applies: a GAM deck with `stackFirstGam` off (R-85 #665). */
function gamException(options: PlayRuleOptions): boolean {
  return (options.gam ?? false) && !(options.stackFirstGam ?? false);
}

/** The play rules' switches and the deck facts they read (rule 1's GAM exception). */
function playRuleOptions(
  settings: IsmctsSettings,
  own: Decklist | undefined,
): PlayRuleOptions {
  return {
    stackEveryTurn: settings.stackEveryTurn > 0,
    rageHoldLoose: settings.rageHoldLoose > 0,
    stackFirst: settings.stackFirst > 0,
    stackFirstGam: settings.stackFirstGam > 0,
    heatRayHold: settings.heatRayHold > 0,
    placeByJob: settings.placeByJob > 0,
    gam: own?.mainDeck.some((c) => c.deckCardNumber === GAM) ?? false,
  };
}

function planDead(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  settings: IsmctsSettings,
  /** The bot's own decklist (the SpaceG plan's rule 5 reads it). */
  own: Decklist | undefined,
): Set<Action> {
  // The Engineered Future rules (all cfTarget modes): play it only for a target; with
  // cfPlan on (the default), the plan (cfPlan.ts).
  const cf = [
    ...constructedFutureDead(state, actions, me),
    ...(settings.cfPlan > 0 ? cfPlanDead(state, actions, me) : []),
    ...cfTargetDead(state, actions, me, settings.cfTarget),
  ];
  // The Final Wars ruling (Nov 7): its picks for the highest total counter power.
  const finalWars = [...finalWarsDead(state, actions, me)];
  // The SpaceG plan's rule 5: God of Destruction's Counterattack stays out of costs.
  const keepGod =
    settings.spacegPlan > 0 &&
    (groupOptions(settings, "spaceg") as SpaceGOptions).keepGod !== false
      ? spacegKeepGodDead(state, actions, me, own)
      : [];
  report("SpaceG plan 5", "removed", keepGod);
  // #503b (`keepPayoff`): every deck keeps its payoff cards out of costs.
  const keepPayoff =
    settings.keepPayoff > 0 ? keepPayoffDead(state, actions, me, own) : [];
  report("card rule 43", "removed", keepPayoff);
  // The SpaceG plan's rules 6 and 7 (#497): costs paid with monster cards first.
  const spaceg = groupOptions(settings, "spaceg") as SpaceGOptions;
  const costs =
    settings.spacegPlan > 0
      ? spacegCostDead(state, actions, me, own, {
          monsterCost: spaceg.monsterCost !== false,
          crystalCost: spaceg.crystalCost !== false,
        })
      : { invasions: [], crystals: [] };
  report("SpaceG plan 6", "removed", costs.invasions);
  report("SpaceG plan 7", "removed", costs.crystals);
  report("Engineered Future plan", "removed", cf);
  report("Final Wars ruling", "removed", finalWars);
  return new Set<Action>([
    ...cf,
    ...finalWars,
    ...keepGod,
    ...keepPayoff,
    ...costs.invasions,
    ...costs.crystals,
  ]);
}

/**
 * The lasting bias on a root action the Monster X plan favors (#223), in value units ([-1, 1], a
 * win is 1). The plan's move keeps it in the root's UCB scores and its prior, so the search picks
 * another move only when that move's value is higher by more: 0.2 is 10 points of win chance,
 * about 2 standard errors of a move's mean after 100 play-outs.
 */
export const MX_PLAN_BIAS = 0.2;

/** #682: the after-search override's bar: the argued-against move's value over the pick's. */
export const OVERRIDE_GAP = 0.1;
/** #682: the argued-against move's visits the override needs, so its value is a real estimate. */
export const OVERRIDE_VISITS = 30;

/** #682: the plan lines whose "against" the override may set aside, by switch. */
function overrideLines(settings: IsmctsSettings): Set<string> {
  const ids = new Set<string>();
  if (settings.passOverrideLine1 > 0) ids.add("Wrangler plan Line 1");
  if (settings.passOverrideHold2001 > 0) ids.add("Wrangler plan hold 2001");
  if (settings.passOverrideNoPlan > 0) ids.add("No-plan play 2");
  return ids;
}

/**
 * #682 (misplay study 2's pass spots): a plan line argues against a move before the search, by
 * lifting the others, and can't see the search's values. After the search, if a move one of the
 * enabled lines (`lines`) argued against beats the pick's value by `OVERRIDE_GAP` or more with
 * `OVERRIDE_VISITS` visits or more, it's played instead (the best such move). The plans' lift
 * stays as it is (#681: the Wrangler plan needs it).
 */
export function passOverride(
  pick: Action,
  legal: readonly Action[],
  keys: readonly string[],
  avoid: ReadonlySet<number>,
  root: { children: Map<string, { visits: number; value: number }> },
  against: ReadonlyMap<string, ReadonlySet<string>>,
  lines: ReadonlySet<string>,
): Action {
  if (lines.size === 0) return pick;
  const mean = (key: string) => {
    const node = root.children.get(key);
    return node && node.visits > 0 ? node.value / node.visits : null;
  };
  const pickKey = keys[legal.indexOf(pick)] ?? "";
  const base = mean(pickKey);
  if (base === null) return pick;
  let best = pick;
  let bestMean = base + OVERRIDE_GAP;
  legal.forEach((a, i) => {
    const key = keys[i] ?? "";
    if (avoid.has(i) || key === pickKey) return;
    if (![...(against.get(key) ?? [])].some((id) => lines.has(id))) return;
    const node = root.children.get(key);
    const m = mean(key);
    if (!node || node.visits < OVERRIDE_VISITS || m === null) return;
    if (m >= bestMean) {
      best = a;
      bestMean = m;
    }
  });
  return best;
}

/** Every search's iterations so far in this process, for the bot tools' logs (a running total). */
let totalIterations = 0;
/**
 * The searches (iterations) run so far in this process; read-only. A caller takes the difference
 * across a decision, which counts 0 for a decision with no search.
 */
export function searchIterationsTotal(): number {
  return totalIterations;
}

/**
 * The root actions the Monster X plan favors, by key: the moves it doesn't argue against, while it
 * argues against some and leaves a move that isn't conceding. `version` 2 is v2, 1 is v1.
 */
export function mxPlanFavored(
  state: GameState,
  actions: readonly Action[],
  player: PlayerId,
  keyOf: (a: Action) => string,
  version = 2,
  /** The plan's switches (#402: `groupOptions(settings, "mxPlan")`). */
  options: MxPlanOptions = {},
): Map<string, number> {
  const against =
    version >= 2
      ? mxPlanV2Verdict(state, actions, player, options)
      : mxPlanVerdict(state, actions, player);
  const keep = actions.filter((a) => a.type !== "concede" && !against.has(a));
  if (against.size === 0 || keep.length === 0) return new Map();
  return new Map(keep.map((a) => [keyOf(a), MX_PLAN_BIAS]));
}

/**
 * The root's dead actions from the prune (`prune.ts`), the general play rules (`rules.ts`) and the
 * plans (Engineered Future, the Final Wars ruling): all of them while they leave an action that
 * isn't conceding (#189, the search never concedes). When the general rules and a plan together
 * leave none, the plan wins: its kills stay and the general rules' go. `null` keeps only the prune.
 */
export function combineDead(
  actions: readonly Action[],
  keyOf: (a: Action) => string,
  prune: ReadonlySet<string>,
  general: { dead: ReadonlySet<string>; killed: ReadonlySet<Action> },
  plans: ReadonlySet<Action>,
): { dead: Set<string>; killed: Set<Action> } | null {
  const leaves = (keys: Set<string>) =>
    actions.some((a) => a.type !== "concede" && !keys.has(keyOf(a)));
  const planKeys = [...plans].map(keyOf);
  const all = new Set([...prune, ...general.dead, ...planKeys]);
  if (leaves(all))
    return { dead: all, killed: new Set([...general.killed, ...plans]) };
  const planOnly = new Set([...prune, ...planKeys]);
  if (leaves(planOnly)) return { dead: planOnly, killed: new Set(plans) };
  return null;
}

/** The card behind an instance id, wherever it is in the state. */
function cardIdOf(state: GameState, instanceId: string): number | null {
  for (const p of state.players)
    for (const list of [
      p.hand,
      p.deck,
      p.discard,
      p.monsterDeck,
      p.invadingMonsterZone,
    ]) {
      const found = list.find((c: CardInstance) => c.instanceId === instanceId);
      if (found) return found.cardId;
    }
  return null;
}

/**
 * A key for an action that does not depend on hidden instance ids: type + card id + zone or
 * strategy zone, and for choices the kind and the option's card id (or its id when it names no
 * card: a zone, yes/no, done). Determinizations then share tree nodes. #358 (`byZone`, the
 * `targetKey` switch): an option naming a card on the field adds where it is (`@P2:8`), public
 * information, so copies of one card in different zones are different moves.
 */
export function actionKey(
  state: GameState,
  action: Action,
  byZone = true,
): string {
  switch (action.type) {
    case "playBattle":
      // A play on top of the card there (M2, EBP03-051) is a different move, and so is each
      // card that pays a play cost (M2, EBP04-045).
      return `playBattle:${cardIdOf(state, action.cardInstanceId)}:${action.zone}${action.onTop ? ":onTop" : ""}${action.costCardInstanceId ? `:cost${cardIdOf(state, action.costCardInstanceId)}` : ""}`;
    case "activateStrategy":
      return `activateStrategy:${cardIdOf(state, action.cardInstanceId)}:${action.strategyZone}`;
    case "playMonster":
      // M2 (Q22): each monster deck card that may go under the monster is its own move.
      return `playMonster:${cardIdOf(state, action.cardInstanceId)}${action.underInstanceId ? `:under${cardIdOf(state, action.underInstanceId)}` : ""}`;
    case "gainRage":
    case "invade":
      return `${action.type}:${cardIdOf(state, action.cardInstanceId)}`;
    case "choose": {
      const choice = state.pendingChoice;
      const option = choice?.options.find((o) => o.id === action.optionId);
      const named =
        option?.cardId !== null && option?.cardId !== undefined
          ? `card${option.cardId}${byZone ? fieldAt(state, action.optionId) : ""}`
          : action.optionId;
      return `choose:${choice?.kind}:${option?.abilityId ?? ""}:${named}`;
    }
    default:
      return action.type;
  }
}

/** The exported key, for the search's own `actionKey` (which follows `targetKey`). */
const keyAction = (state: GameState, action: Action, byZone: boolean) =>
  actionKey(state, action, byZone);

/** #358: where a field card is, as `@<player>:<zone>`, or "" off the field (hand, deck, pile). */
function fieldAt(state: GameState, instanceId: string): string {
  for (const p of state.players)
    for (const zone of [1, 2, 3, 4, 5, 6, 7, 8] as const)
      if (
        p.zones[zone].some((stack) =>
          stack.some((c) => c.instanceId === instanceId),
        )
      )
        return `@${p.id}:${zone}`;
  return "";
}

interface Node {
  /** The player who chose the action leading here (values are from their side). */
  player: PlayerId | null;
  visits: number;
  /** Times this node was available to be chosen, for UCB1 (ISMCTS). */
  available: number;
  value: number;
  children: Map<string, Node>;
  /** `learnedPriors`: the mean learned score of the moves open here, once worked out. */
  learnedMean?: number;
  /** `planRulesDeep`: the plans' judgement of the moves here, once worked out (never at the root). */
  plan?: PlanJudgement;
}

/** `planRulesDeep`: what the plans say of the moves at one position, by action key. */
export interface PlanJudgement {
  /** The moves the plans rule out. */
  dead: ReadonlySet<string>;
  /** Per plan that argues against something: the moves it argues against. */
  against: readonly ReadonlySet<string>[];
}

/** The lean a judgement gives a move: a plan that argues against others, but not against it. */
export const planLean = (plan: PlanJudgement | undefined, key: string) =>
  plan?.against.some((keys) => !keys.has(key)) ? MX_PLAN_BIAS : 0;

/**
 * `planRulesDeep` (Dec 20): the plans the root applies (`search`), at one of the bot's own
 * decisions below it, with the same switches. Only the plans: the prune, the general play rules
 * and the card rules stay at the root. A plan added to the root belongs here too.
 */
export function judgePlans(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  settings: IsmctsSettings,
  decks: BotInput["knowledge"]["decks"],
  keyOf: (a: Action) => string,
): PlanJudgement {
  const own = decks[me];
  const theirs = decks[state.players.find((p) => p.id !== me)?.id ?? ""];
  const moves = actions.filter((a) => a.type !== "concede");
  const against: Set<string>[] = [];
  /** The keys whose every move is in `set`, as at the root (a key is favored if any copy is). */
  const keysOf = (set: ReadonlySet<Action>) => {
    const free = new Set(moves.filter((a) => !set.has(a)).map(keyOf));
    return new Set(
      moves
        .filter((a) => set.has(a))
        .map(keyOf)
        .filter((k) => !free.has(k)),
    );
  };
  const argue = (set: ReadonlySet<Action>) => {
    if (set.size === 0) return;
    const keys = keysOf(set);
    if (keys.size > 0) against.push(keys);
  };
  const dead = new Set<string>();
  /** Rules moves out, while another move is left. */
  const remove = (set: ReadonlySet<Action>) => {
    if (set.size === 0) return;
    if (moves.some((a) => !set.has(a) && !dead.has(keyOf(a))))
      for (const a of set) dead.add(keyOf(a));
  };
  const rules = settings.rules > 0;
  if (rules) {
    remove(planDead(state, actions, me, settings, own));
    if (settings.mxPlan > 0) {
      const favored = mxPlanFavored(
        state,
        actions,
        me,
        keyOf,
        settings.mxPlan,
        groupOptions(settings, "mxPlan") as MxPlanOptions,
      );
      if (favored.size > 0)
        argue(new Set(moves.filter((a) => !favored.has(keyOf(a)))));
    }
  }
  const wranglerV2 = settings.wranglerPlan >= 2;
  if (
    settings.wranglerPlan > 0 &&
    (wranglerV2 ? settings.cardRules > 0 : rules)
  ) {
    const verdict = wranglerV2
      ? wranglerV2Verdict(
          state,
          actions,
          me,
          own,
          theirs,
          groupOptions(settings, "wrangler") as WranglerOptions,
        )
      : wranglerVerdict(state, actions, me, own, theirs);
    for (const a of verdict.rescued) dead.delete(keyOf(a));
    if ("pruned" in verdict && verdict.pruned) remove(verdict.pruned);
    argue(verdict.against);
  }
  if (rules && settings.tanglerPlan > 0) {
    const options = groupOptions(settings, "tangler") as TanglerOptions;
    argue(tanglerVerdict(state, actions, me, own, options).against);
    if (settings.tanglerFearStrict > 0 && options.fear !== false)
      remove(new Set(tanglerFearStrictPasses(state, actions, me, own)));
  }
  if (rules && settings.spacegPlan > 0)
    argue(
      spacegVerdict(
        state,
        actions,
        me,
        own,
        groupOptions(settings, "spaceg") as SpaceGOptions,
      ).against,
    );
  if (rules && settings.festPlan > 0)
    argue(
      festVerdict(
        state,
        actions,
        me,
        own,
        theirs,
        groupOptions(settings, "fest") as FestOptions,
      ).against,
    );
  if (rules && (settings.noPlanUse > 0 || settings.noPlanInvade > 0))
    argue(
      noPlanVerdict(state, actions, me, own, {
        use: settings.noPlanUse > 0,
        invade: settings.noPlanInvade > 0,
        festPlan: settings.festPlan > 0,
        spacegPlan: settings.spacegPlan > 0,
      }),
    );
  if (rules)
    argue(
      comboVerdict(
        state,
        actions,
        me,
        own,
        theirs,
        registeredOptions(settings),
      ),
    );
  return { dead, against };
}

/** `learnedPriors`: the learned lift for a newly expanded move at `node` (0 with the switch off). */
function learnedLiftFor(
  node: Node,
  state: GameState,
  mover: PlayerId,
  key: string,
  keyed: readonly { key: string }[],
  settings: IsmctsSettings,
): number {
  const scale = Number(settings.learnedPriors);
  if (!(scale > 0)) return 0;
  const context = contextOf(state, mover);
  if (node.learnedMean === undefined) {
    let sum = 0;
    for (const k of keyed) sum += learnedScore(state, mover, k.key, context);
    node.learnedMean = sum / Math.max(keyed.length, 1);
  }
  return learnedLift(
    learnedScore(state, mover, key, context),
    node.learnedMean,
    scale,
  );
}

/** `learnedOrder`: the untried move with the best learned score (the first on a tie). */
function bestLearned<T extends { key: string }>(
  state: GameState,
  mover: PlayerId,
  untried: readonly T[],
): T | undefined {
  const context = contextOf(state, mover);
  let best: T | undefined;
  let top = Number.NEGATIVE_INFINITY;
  for (const u of untried) {
    const s = learnedScore(state, mover, u.key, context);
    if (s > top) {
      top = s;
      best = u;
    }
  }
  return best;
}

const newNode = (player: PlayerId | null): Node => ({
  player,
  visits: 0,
  available: 0,
  value: 0,
  children: new Map(),
});

const decider = (state: GameState): PlayerId =>
  state.pendingChoice?.player ?? state.turnPlayer;

const playable = (state: GameState): Action[] =>
  getLegalActions(state, decider(state)).filter((a) => a.type !== "concede");

/**
 * The evaluation weights, with any single weights overridden by `w.<feature>` settings (M13a
 * tuning, e.g. `w.position=0.8`).
 */
/** The score's options from the search's switches (#516's `blockerThreat`, #517's `counterEdgeMeasured`). */
function evalOptionsOf(settings: IsmctsSettings): EvalOptions {
  return {
    blockerThreat: Number(settings.blockerThreat) > 0,
    counterEdgeMeasured: Number(settings.counterEdgeMeasured) > 0,
  };
}

function weightsOf(settings: IsmctsSettings): Weights {
  const weights = DEFAULT_WEIGHTS;
  const overrides = (settings as unknown as { overrides?: Partial<Weights> })
    .overrides;
  return overrides ? { ...weights, ...overrides } : weights;
}

/** Plays a rollout from `start` and returns its value for `me`. */
function rollout(
  start: GameState,
  me: PlayerId,
  settings: IsmctsSettings,
  input: BotInput,
): number {
  const weights = weightsOf(settings);
  const evalOptions = evalOptionsOf(settings);
  if (settings.rollout === "none" || start.result !== null)
    return evaluate(start, me, weights, evalOptions);
  const pick = pickWith(input.rng);
  let state = start;
  let opponentTurnsEnded = 0;
  for (let n = 0; n < settings.rolloutDecisions && state.result === null; n++) {
    const options = playable(state);
    if (options.length === 0) break;
    let action: Action;
    if (settings.rollout === "greedy") {
      // Greedy reads the full simulated state directly (it is already a determinization).
      const scores = options.map((a) =>
        evaluate(
          advanceToDecision(applyAction(state, a)),
          decider(state),
          weights,
          evalOptions,
        ),
      );
      const best = Math.max(...scores);
      action = options[scores.indexOf(best)] as Action;
    } else if (settings.rollout === "tactical")
      action = tacticalPick(state, options, pick);
    else action = weightedPick(stateBoard(state), options, pick);
    const turnBefore = state.turn;
    const turnPlayerBefore = state.turnPlayer;
    state = advanceToDecision(applyAction(state, action));
    if (state.turn !== turnBefore && turnPlayerBefore !== me) {
      opponentTurnsEnded++;
      if (opponentTurnsEnded >= settings.rolloutTurns) break;
    }
  }
  return evaluate(state, me, weights, evalOptions);
}

/** UCB1 with availability counts, from the deciding player's side. */
function ucb(child: Node, exploration: number): number {
  if (child.visits === 0) return Infinity;
  return (
    child.value / child.visits +
    exploration *
      Math.sqrt(Math.log(Math.max(1, child.available)) / child.visits)
  );
}

/** Runs the search; returns root children by key, and the root keys of the real legal actions. */
export function search(input: BotInput, settings: IsmctsSettings) {
  // #358: every key in this search follows `targetKey`.
  const actionKey = (state: GameState, action: Action) =>
    keyAction(state, action, settings.targetKey > 0);
  const { view, knowledge, rng } = input;
  const me = view.viewer as PlayerId;
  const root = newNode(null);
  const started = Date.now();
  let rootKeys: string[] = [];
  // #682: which plan lines argued against which root moves (their ids, by key), for the
  // after-search override (`passOverride*`). The trace still hears every note.
  const againstLines = new Map<string, Set<string>>();
  const captureAgainst = (first: GameState): TraceSink => ({
    rule(id, effect, actions) {
      const list = [...actions];
      input.trace?.rule(id, effect, list);
      if (effect !== "against") return;
      for (const a of list) {
        const k = actionKey(first, a);
        againstLines.set(k, new Set([...(againstLines.get(k) ?? []), id]));
      }
    },
  });
  // #189: legal actions the rules rule out whose key survives (a held copy): never the pick.
  let avoid = new Set<number>();
  // M13a: root actions whose only effect is moving a card out of the hand (`prune.ts`), judged
  // once on the first determinization from public information (the bot's own hand, both boards).
  let dead = new Set<string>();
  // #175: the play rules' prior bonuses for root actions, by key.
  let bonus = new Map<string, number>();
  // The Monster X plan (mxPlan.ts, #223): the root actions it favors, by key, with a lasting
  // bias on their value (`MX_PLAN_BIAS`).
  let favored = new Map<string, number>();
  let iterations = 0;
  while (
    iterations < settings.iterations &&
    Date.now() - started < settings.maxMs
  ) {
    iterations++;
    let state = determinize(view, knowledge, rng, recognizerOptions(settings));
    if (iterations === 1) {
      rootKeys = input.legalActions.map((a) => actionKey(state, a));
      const first = state;
      if (settings.prune > 0)
        dead = deadKeys(first, input.legalActions, me, (a) =>
          actionKey(first, a),
        );
      // Monarch, Dec 17: an invasion that only throws a card away (1.3.2.2), at every level.
      if (Number(settings.zeroInvade) > 0)
        for (const key of zeroInvadeKeys(first, input.legalActions, me, (a) =>
          actionKey(first, a),
        ))
          dead.add(key);
      // Set 5 play check, Dec 18: one activation per strategy card, into the lowest empty zone.
      if (Number(settings.mergeStrategyZones) > 0)
        for (const key of strategyZoneDuplicateKeys(input.legalActions, (a) =>
          actionKey(first, a),
        ))
          dead.add(key);
      if (settings.rules > 0) {
        const verdict = applyRules(
          first,
          input.legalActions,
          me,
          (a) => actionKey(first, a),
          settings.collectorRage > 0,
          input.trace,
          {
            ...playRuleOptions(settings, input.knowledge.decks[me]),
            rageOrStack:
              settings.rageOrStack > 0
                ? rageOrStack(first, input, settings, me)
                : undefined,
          },
        );
        const plans = withTrace(input.trace, () =>
          planDead(
            first,
            input.legalActions,
            me,
            settings,
            input.knowledge.decks[me],
          ),
        );
        bonus = verdict.bonus;
        const keep = combineDead(
          input.legalActions,
          (a) => actionKey(first, a),
          dead,
          verdict,
          plans,
        );
        if (keep) {
          dead = keep.dead;
          avoid = new Set(
            input.legalActions.flatMap((a, i) =>
              keep.killed.has(a) ? [i] : [],
            ),
          );
        }
      }
    }
    // Nov 12: the card-play rules (Medium and Hard), while they leave a move that isn't
    // conceding.
    // `cardRules` (on from Medium up) alone switches them, so a check can turn them off at Hard.
    if (iterations === 1 && settings.cardRules > 0) {
      const first = state;
      const options = deckCardRuleOptions(
        settings,
        first,
        me,
        input.knowledge.decks[me],
      );
      const unsafe = cardRulesDead(
        first,
        input.legalActions,
        me,
        input.knowledge.decks[me],
        options,
        input.trace,
      );
      const keys = new Set([
        ...dead,
        ...[...unsafe].map((a) => actionKey(first, a)),
      ]);
      // R-85 (#665): the rage discards play rule 3's stack first removed. Rule 9 doesn't free them
      // (the same card stacked gives the same rage); rule 7's block still does (#265).
      const stackFirst =
        settings.rules > 0 && settings.stackFirst > 0
          ? stackFirstRage(
              first,
              input.legalActions,
              me,
              gamException(
                playRuleOptions(settings, input.knowledge.decks[me]),
              ),
            )
          : new Set<Action>();
      // Rules 7 and 9 (#265, #274): a way to block zone 8, else to make the counter, outranks
      // the play rules' holds too.
      const blocks = rescuedPlays(
        first,
        input.legalActions,
        me,
        input.knowledge.decks[me],
        options,
        stackFirst,
      );
      for (const a of blocks) keys.delete(actionKey(first, a));
      input.trace?.rule("card rule 9", "freed", blocks);
      if (blocks.size > 0)
        avoid = new Set(
          [...avoid].filter(
            (i) => !blocks.has(input.legalActions[i] as Action),
          ),
        );
      if (
        (unsafe.size > 0 || blocks.size > 0) &&
        input.legalActions.some(
          (a) => a.type !== "concede" && !keys.has(actionKey(first, a)),
        )
      ) {
        dead = keys;
        avoid = new Set([
          ...avoid,
          ...input.legalActions.flatMap((a, i) => (unsafe.has(a) ? [i] : [])),
        ]);
      }
    }
    if (iterations === 1 && settings.rules > 0 && settings.mxPlan > 0)
      favored = mxPlanFavored(
        state,
        input.legalActions,
        me,
        (a) => actionKey(state, a),
        settings.mxPlan,
        groupOptions(settings, "mxPlan") as MxPlanOptions,
      );
    if (iterations === 1 && favored.size > 0)
      input.trace?.rule(
        "Monster X plan",
        "favored",
        input.legalActions.filter((a) => favored.has(actionKey(state, a))),
      );
    // #276: the Wrangler plan, a preference like the Monster X plan, that frees what its line
    // needs from the play rules' holds.
    // Nov 13: v2 (`wranglerPlan=2`, the default) with the card rules (Medium and Hard); v1
    // (`wranglerPlan=1`) with the play rules (Hard).
    const wranglerV2 = settings.wranglerPlan >= 2;
    if (
      iterations === 1 &&
      settings.wranglerPlan > 0 &&
      (wranglerV2 ? settings.cardRules > 0 : settings.rules > 0)
    ) {
      const first = state;
      const theirs =
        input.knowledge.decks[first.players.find((p) => p.id !== me)?.id ?? ""];
      const verdict = wranglerV2
        ? withTrace(captureAgainst(first), () =>
            wranglerV2Verdict(
              first,
              input.legalActions,
              me,
              input.knowledge.decks[me],
              theirs,
              groupOptions(settings, "wrangler") as WranglerOptions,
            ),
          )
        : withTrace(captureAgainst(first), () =>
            wranglerVerdict(
              first,
              input.legalActions,
              me,
              input.knowledge.decks[me],
              theirs,
            ),
          );
      const { against, rescued } = verdict;
      for (const a of rescued) dead.delete(actionKey(first, a));
      // wranglerBioHard: its prunes join the root's dead keys (pass comes back if they'd leave none).
      const pruned = "pruned" in verdict ? verdict.pruned : undefined;
      if (pruned && pruned.size > 0) {
        const revived = withPrunes(input.legalActions, pruned, dead, (a) =>
          actionKey(first, a),
        );
        if (revived)
          avoid = new Set(
            [...avoid].filter((i) => input.legalActions[i] !== revived),
          );
      }
      avoid = new Set(
        [...avoid].filter((i) => !rescued.has(input.legalActions[i] as Action)),
      );
      if (against.size > 0)
        for (const a of input.legalActions)
          if (a.type !== "concede" && !against.has(a))
            favored.set(
              actionKey(first, a),
              Math.max(favored.get(actionKey(first, a)) ?? 0, MX_PLAN_BIAS),
            );
    }
    // Card rule 36 (#533): a way to the final counter wins the game, so it outranks the plans'
    // freed moves too: every other move waits (but an invasion that wins now).
    if (
      iterations === 1 &&
      settings.cardRules > 0 &&
      cardRuleOptions(settings).finalCounter !== false
    ) {
      const first = state;
      const final = finalCounterPlays(first, input.legalActions, me);
      if (final.size > 0)
        for (const a of input.legalActions)
          if (!final.has(a) && !winsNow(first, a, me))
            dead.add(actionKey(first, a));
          else dead.delete(actionKey(first, a));
    }
    // Card rule 34 (#364, #380): a Godzilla Landing into this turn's counter, a preference.
    if (
      iterations === 1 &&
      settings.rules > 0 &&
      settings.landingIntoCounter > 0
    ) {
      const first = state;
      const into = landingIntoCounter(first, input.legalActions, me);
      if (into.length > 0) input.trace?.rule("card rule 34", "favored", into);
      for (const a of into)
        favored.set(
          actionKey(first, a),
          Math.max(favored.get(actionKey(first, a)) ?? 0, MX_PLAN_BIAS),
        );
    }
    // #503a (`pushCounterOnly`): every deck pushes only into this turn's counter: a push strategy
    // the counter follows is favored; one it doesn't gets a prior penalty.
    if (
      iterations === 1 &&
      settings.rules > 0 &&
      settings.pushCounterOnly > 0
    ) {
      const first = state;
      const { into, idle } = pushesIntoCounter(first, input.legalActions, me);
      if (into.length > 0) {
        input.trace?.rule("card rule 42", "favored", into);
        for (const a of into)
          favored.set(
            actionKey(first, a),
            Math.max(favored.get(actionKey(first, a)) ?? 0, MX_PLAN_BIAS),
          );
      }
      // A prior penalty on the idle push alone (Monarch, Dec 15): lifting every other move instead
      // (card rule 35's way) flattened the search's own ranking of them (position check −19).
      if (idle.length > 0) {
        input.trace?.rule("card rule 42", "against", idle);
        for (const a of idle) {
          const k = actionKey(first, a);
          bonus.set(k, (bonus.get(k) ?? 0) - RULE_BONUS);
        }
      }
    }
    // Card rule 35 (#501): a removal card below its price is argued against, a preference.
    if (iterations === 1 && settings.rules > 0 && settings.removalPrice > 0) {
      const first = state;
      // #478: the same inputs the Advisor's removal line uses (`removalOptions`).
      const removal = removalOptions(settings);
      const below = removalBelowPrice(
        first,
        input.legalActions,
        me,
        removal.prices,
        removal.ifLeft,
        removal.boost,
        removal.rank,
        removal.guard,
        removal.cardValue,
      );
      if (below.length > 0) {
        input.trace?.rule("card rule 35", "against", below);
        for (const a of input.legalActions)
          if (a.type !== "concede" && !below.includes(a))
            favored.set(
              actionKey(first, a),
              Math.max(favored.get(actionKey(first, a)) ?? 0, MX_PLAN_BIAS),
            );
      }
      // #501 gap 1 (`removalRank`): at the removal's own pick, the target worth most is favored.
      if (settings.removalRank > 0) {
        const best = removalBestPicks(
          first,
          input.legalActions,
          me,
          removal.prices,
          removal.ifLeft,
          removal.boost,
          removal.guard,
          removal.cardValue,
        );
        if (best.length > 0) {
          input.trace?.rule("card rule 35", "favored", best);
          for (const a of best)
            favored.set(
              actionKey(first, a),
              Math.max(favored.get(actionKey(first, a)) ?? 0, MX_PLAN_BIAS),
            );
        }
      }
    }
    // The Tangler plan (#403), a preference like the Wrangler plan.
    if (iterations === 1 && settings.rules > 0 && settings.tanglerPlan > 0) {
      const first = state;
      const { against } = withTrace(input.trace, () =>
        tanglerVerdict(
          first,
          input.legalActions,
          me,
          input.knowledge.decks[me],
          groupOptions(settings, "tangler") as TanglerOptions,
        ),
      );
      // `tanglerFearStrict` (Dec 20): rule 1's "no passing before Fear" as a removal.
      if (
        settings.tanglerFearStrict > 0 &&
        (groupOptions(settings, "tangler") as TanglerOptions).fear !== false
      ) {
        const strict = tanglerFearStrictPasses(
          first,
          input.legalActions,
          me,
          input.knowledge.decks[me],
        );
        const keys = new Set(strict.map((a) => actionKey(first, a)));
        const left = input.legalActions.some(
          (a) =>
            a.type !== "concede" &&
            !keys.has(actionKey(first, a)) &&
            !dead.has(actionKey(first, a)),
        );
        if (strict.length > 0 && left) {
          for (const k of keys) dead.add(k);
          avoid = new Set([
            ...avoid,
            ...input.legalActions.flatMap((a, i) =>
              strict.includes(a) ? [i] : [],
            ),
          ]);
          input.trace?.rule("Tangler plan 1 (strict)", "removed", strict);
        }
      }
      if (against.size > 0)
        for (const a of input.legalActions)
          if (a.type !== "concede" && !against.has(a))
            favored.set(
              actionKey(first, a),
              Math.max(favored.get(actionKey(first, a)) ?? 0, MX_PLAN_BIAS),
            );
    }
    // The SpaceG plan (#408), a preference like the Wrangler plan.
    if (iterations === 1 && settings.rules > 0 && settings.spacegPlan > 0) {
      const first = state;
      const { against } = withTrace(input.trace, () =>
        spacegVerdict(
          first,
          input.legalActions,
          me,
          input.knowledge.decks[me],
          groupOptions(settings, "spaceg") as SpaceGOptions,
        ),
      );
      if (against.size > 0)
        for (const a of input.legalActions)
          if (a.type !== "concede" && !against.has(a))
            favored.set(
              actionKey(first, a),
              Math.max(favored.get(actionKey(first, a)) ?? 0, MX_PLAN_BIAS),
            );
    }
    // The Red Fest plan, a preference like the Wrangler plan.
    if (iterations === 1 && settings.rules > 0 && settings.festPlan > 0) {
      const first = state;
      const { against } = withTrace(input.trace, () =>
        festVerdict(
          first,
          input.legalActions,
          me,
          input.knowledge.decks[me],
          input.knowledge.decks[
            first.players.find((p) => p.id !== me)?.id ?? ""
          ],
          groupOptions(settings, "fest") as FestOptions,
        ),
      );
      if (against.size > 0)
        for (const a of input.legalActions)
          if (a.type !== "concede" && !against.has(a))
            favored.set(
              actionKey(first, a),
              Math.max(favored.get(actionKey(first, a)) ?? 0, MX_PLAN_BIAS),
            );
    }
    // #460: the play of a deck with no plan of its own, a preference like the plans.
    if (
      iterations === 1 &&
      settings.rules > 0 &&
      (settings.noPlanUse > 0 || settings.noPlanInvade > 0)
    ) {
      const first = state;
      const against = withTrace(captureAgainst(first), () =>
        noPlanVerdict(
          first,
          input.legalActions,
          me,
          input.knowledge.decks[me],
          {
            use: settings.noPlanUse > 0,
            invade: settings.noPlanInvade > 0,
            festPlan: settings.festPlan > 0,
            spacegPlan: settings.spacegPlan > 0,
          },
        ),
      );
      if (against.size > 0)
        for (const a of input.legalActions)
          if (a.type !== "concede" && !against.has(a))
            favored.set(
              actionKey(first, a),
              Math.max(favored.get(actionKey(first, a)) ?? 0, MX_PLAN_BIAS),
            );
    }
    // #493-#496: the play guides' combo lines (private rules, every deck), a preference like the
    // plans. Nothing is registered there in the web bot.
    if (iterations === 1 && settings.rules > 0) {
      const first = state;
      const against = withTrace(input.trace, () =>
        comboVerdict(
          first,
          input.legalActions,
          me,
          input.knowledge.decks[me],
          input.knowledge.decks[
            first.players.find((p) => p.id !== me)?.id ?? ""
          ],
          registeredOptions(settings),
        ),
      );
      if (against.size > 0)
        for (const a of input.legalActions)
          if (a.type !== "concede" && !against.has(a))
            favored.set(
              actionKey(first, a),
              Math.max(favored.get(actionKey(first, a)) ?? 0, MX_PLAN_BIAS),
            );
    }
    let node = root;
    const path: Node[] = [];
    // The searches a node below the root needs before the plans judge it (its starting visits aside).
    const deepPlans = Number(settings.planRulesDeep);
    // Selection and expansion.
    while (state.result === null) {
      const all = playable(state);
      const who = decider(state);
      // `planRulesDeep`: the plans at the bot's own decisions below the root, judged once a node,
      // when the search comes back to it (1) or once it has been searched that many times.
      if (
        deepPlans > 0 &&
        node !== root &&
        !node.plan &&
        who === me &&
        node.visits - settings.priorVisits >= deepPlans &&
        all.length > 1
      ) {
        const here = state;
        node.plan = judgePlans(here, all, me, settings, knowledge.decks, (a) =>
          actionKey(here, a),
        );
      }
      const plan = node.plan;
      let options =
        node === root && dead.size > 0
          ? all.filter((a) => !dead.has(actionKey(state, a)))
          : all;
      if (plan && plan.dead.size > 0) {
        // Judged on another guess of the hidden cards: never leave this one without a move.
        const kept = all.filter((a) => !plan.dead.has(actionKey(state, a)));
        if (kept.length > 0) options = kept;
      }
      if (options.length === 0) break;
      const keyed = options.map((a) => ({
        action: a,
        key: actionKey(state, a),
      }));
      for (const { key } of keyed) {
        const child = node.children.get(key);
        if (child) child.available++;
      }
      const fresh = keyed.filter(({ key }) => !node.children.has(key));
      // The plan's moves are tried first at the root (and below it with `planRulesDeep`).
      const first =
        node === root
          ? fresh.filter(({ key }) => favored.has(key))
          : plan && plan.against.length > 0
            ? fresh.filter(({ key }) => planLean(plan, key) > 0)
            : [];
      const untried = first.length > 0 ? first : fresh;
      let next: { action: Action; key: string };
      if (untried.length > 0) {
        const roll = rng();
        // `learnedOrder` (bot-learning 4B, option b): the learned prior picks which untried move is
        // expanded first, its best-scored one, instead of a random one. Values are unchanged.
        next = (
          Number(settings.learnedOrder) > 0 && untried.length > 1
            ? bestLearned(state, decider(state), untried)
            : untried[Math.floor(roll * untried.length)]
        ) as {
          action: Action;
          key: string;
        };
        const child = newNode(who);
        child.available = 1;
        node.children.set(next.key, child);
        const before = state;
        state = advanceToDecision(applyAction(state, next.action));
        if (settings.priorVisits > 0) {
          // Its static value from the side of the player who chose it, as visits store it. With
          // `priorResolve` (Set 5 play check, Dec 18), after settling the mover's own choices in
          // the move's effect, so a card isn't valued with its effect still to come.
          const v = evaluate(
            Number(settings.priorResolve) > 0
              ? settleOwnChoices(
                  state,
                  who,
                  Number(settings.priorResolveBest) > 0
                    ? (s) => {
                        const v = evaluate(
                          s,
                          me,
                          weightsOf(settings),
                          evalOptionsOf(settings),
                        );
                        return who === me ? v : -v;
                      }
                    : undefined,
                )
              : state,
            me,
            weightsOf(settings),
            evalOptionsOf(settings),
          );
          // #175: a root action a rule prefers starts a little ahead (`rules.ts`).
          const lift =
            node === root
              ? (bonus.get(next.key) ?? 0) + (favored.get(next.key) ?? 0)
              : planLean(plan, next.key);
          // `learnedPriors` (bot-learning 4B): the learned move prior's lift, from the mover's side.
          const learned = learnedLiftFor(
            node,
            before,
            who,
            next.key,
            keyed,
            settings,
          );
          child.visits = settings.priorVisits;
          child.value =
            settings.priorVisits * ((who === me ? v : -v) + lift + learned);
        }
        node = child;
        path.push(child);
        break;
      }
      let best = -Infinity;
      next = keyed[0] as { action: Action; key: string };
      for (const k of keyed) {
        const score =
          ucb(node.children.get(k.key) as Node, settings.exploration) +
          (node === root ? (favored.get(k.key) ?? 0) : planLean(plan, k.key));
        if (score > best) {
          best = score;
          next = k;
        }
      }
      state = advanceToDecision(applyAction(state, next.action));
      node = node.children.get(next.key) as Node;
      path.push(node);
    }
    // Simulation and backpropagation.
    const value = rollout(state, me, settings, input);
    for (const n of path) {
      n.visits++;
      n.value += n.player === me ? value : -value;
    }
  }
  return {
    root,
    rootKeys,
    dead,
    avoid,
    iterations,
    ms: Date.now() - started,
    againstLines,
  };
}

/** One decision with its search, for the explain tool (M13a): what was picked and why. */
export interface Decision {
  action: Action;
  /** The pick was a blunder roll (a plausible pick with no search, #132). */
  blundered: boolean;
  /** The root's children by action key, and the legal actions' keys in `legalActions` order. */
  search: ReturnType<typeof search> | null;
  /** #478: the decision explained, when the input carried a trace sink. */
  trace?: DecisionTrace;
}

/** Notes with the same rule and effect, merged into one (their moves once each). */
function merged(notes: readonly RuleNote[]): IterableIterator<RuleNote> {
  const byRule = new Map<string, RuleNote>();
  for (const note of notes) {
    const key = `${note.effect} ${note.id}`;
    const seen = byRule.get(key);
    if (!seen) byRule.set(key, { ...note, actions: [...note.actions] });
    else
      for (const a of note.actions)
        if (!seen.actions.includes(a)) seen.actions.push(a);
  }
  return byRule.values();
}

/** #478: how many alternatives a trace lists. */
const TRACE_ALTERNATIVES = 3;

/** The decision's trace: the pick, the most-visited moves, and the rules the sink heard. */
function explain(input: BotInput, decision: Omit<Decision, "trace">): Decision {
  const sink = input.trace as (TraceSink & { notes?: RuleNote[] }) | undefined;
  if (!sink) return decision;
  const alternatives: Alternative[] = [];
  const result = decision.search;
  if (result) {
    const seen = new Set<string>();
    input.legalActions.forEach((action, i) => {
      const key = result.rootKeys[i] ?? "";
      if (seen.has(key)) return;
      seen.add(key);
      const node = result.root.children.get(key);
      const visits = result.avoid.has(i) ? 0 : (node?.visits ?? 0);
      alternatives.push({
        action,
        visits,
        // The search's values are in [-1, 1] for the bot (`evaluate.ts`): 0 to 1 here. A plan's
        // lift in a child's prior visits can carry the mean past 1, so it's clamped (#528).
        winRate:
          node && visits > 0
            ? Math.min(1, Math.max(0, (node.value / node.visits + 1) / 2))
            : null,
      });
    });
    alternatives.sort((a, b) => b.visits - a.visits);
  }
  return {
    ...decision,
    trace: {
      pick: decision.action,
      blundered: decision.blundered,
      alternatives: alternatives.slice(0, TRACE_ALTERNATIVES),
      // One note per rule and effect (a plan reports its moves one by one), in first-seen order.
      rules: [...merged(sink.notes ?? [])].map((note) => ({
        ...note,
        ...ruleInfo(note.id),
      })),
    },
  };
}

/** `priorResolve`: at most this many of the mover's own choices are settled for a prior. */
const PRIOR_RESOLVE_CHOICES = 3;

/**
 * `priorResolve` (Set 5 play check, Dec 18): the state after the mover's own choices inside the
 * resolving effect, each answered with a quick pick (yes to an optional effect, otherwise the
 * first option that isn't "done" or "no"), up to `PRIOR_RESOLVE_CHOICES` of them. Scoring every
 * option was 6% slower; this costs one move per choice. A state that isn't at such a choice comes
 * back as it is.
 */
export function settleOwnChoices(
  state: GameState,
  mover: PlayerId,
  /**
   * `priorResolveBest` (Dec 18): the mover's static value of a state; with it, a choice of up to
   * `PRIOR_BEST_OPTIONS` options takes the option it rates best instead of the quick pick.
   */
  valueFor?: (state: GameState) => number,
  /** The most options a choice may have for the static-best pick (tests set it). */
  maxOptions = PRIOR_BEST_OPTIONS,
): GameState {
  let s = state;
  for (let n = 0; n < PRIOR_RESOLVE_CHOICES; n++) {
    const choice = s.pendingChoice;
    if (!choice || choice.player !== mover || !s.resolution) break;
    const step = (optionId: string): GameState | null => {
      try {
        return advanceToDecision(
          applyAction(s, {
            type: "choose",
            player: mover,
            choiceId: choice.id,
            optionId,
          }),
        );
      } catch {
        return null;
      }
    };
    if (valueFor && choice.options.length <= maxOptions) {
      let best: GameState | null = null;
      let bestValue = -Infinity;
      for (const o of choice.options) {
        const next = step(o.id);
        if (!next) continue;
        const v = valueFor(next);
        if (v > bestValue) {
          bestValue = v;
          best = next;
        }
      }
      if (!best) break;
      s = best;
      continue;
    }
    const option =
      choice.options.find((o) => o.id === "yes") ??
      choice.options.find((o) => o.id !== "done" && o.id !== "no") ??
      choice.options[0];
    if (!option) break;
    const next = step(option.id);
    if (!next) break;
    s = next;
  }
  return s;
}

/** `priorResolveBest`: choices with at most this many options take the static-best one. */
const PRIOR_BEST_OPTIONS = 6;

/** #402: the card rules' switches from the settings (the switch files of group `cardRules`). */
export function cardRuleOptions(settings: SwitchSettings): CardRulesOptions {
  return groupOptions(settings, "cardRules") as CardRulesOptions;
}

/**
 * The card rules' switches for the bot's own deck: #534's `noPlanEarlyRage` holds only for a
 * deck the bot has no plan for (it lifts card rule 14's early rage hold there).
 */
function deckCardRuleOptions(
  settings: IsmctsSettings,
  state: GameState,
  me: PlayerId,
  own: Decklist | undefined,
): CardRulesOptions {
  const options = cardRuleOptions(settings);
  return {
    ...options,
    noPlanEarlyRage:
      options.noPlanEarlyRage !== false &&
      !hasPlan(state, me, own, settings.festPlan > 0, settings.spacegPlan > 0),
  };
}

/** The moves the card-play rules allow (`cardRules.ts`), or all of them when they'd leave none. */
function cardRulesSafe(
  state: GameState,
  actions: readonly Action[],
  me: PlayerId,
  own: Decklist | undefined,
  /** The card rules' switches (#402: `cardRuleOptions(settings)`). */
  options: CardRulesOptions,
): Action[] {
  const unsafe = cardRulesDead(state, actions, me, own, options);
  const safe = actions.filter((a) => !unsafe.has(a) && a.type !== "concede");
  return safe.length > 0 ? actions.filter((a) => !unsafe.has(a)) : [...actions];
}

/**
 * `wranglerBioHard`: adds the plan's prunes to the root's dead keys. The plan's prunes outrank the
 * softer rules, so when they'd leave no move, pass (never one of them) comes back first; with no
 * pass either, nothing is pruned. Returns the revived pass, if any.
 */
export function withPrunes(
  legal: readonly Action[],
  pruned: ReadonlySet<Action>,
  dead: Set<string>,
  keyOf: (a: Action) => string,
): Action | undefined {
  const left = () =>
    legal.some(
      (a) => a.type !== "concede" && !pruned.has(a) && !dead.has(keyOf(a)),
    );
  let revived: Action | undefined;
  if (!left()) {
    revived = legal.find((a) => a.type === "pass" && !pruned.has(a));
    if (revived) dead.delete(keyOf(revived));
  }
  if (left()) for (const a of pruned) dead.add(keyOf(a));
  return revived;
}

/**
 * The moves a blunder pick (#132, no search) chooses among with the play rules on (#189): what the
 * general rules and the plans leave, as at the search root (#223), and of those the Monster X
 * plan's moves when it has any.
 */
export function blunderAllowed(
  state: GameState,
  legalActions: readonly Action[],
  me: PlayerId,
  settings: IsmctsSettings,
  /** The bot's own decklist, for the card-play rules (rule 6). */
  own?: Decklist,
): Action[] {
  const keyOf = (a: Action) => actionKey(state, a, settings.targetKey > 0);
  const keep = combineDead(
    legalActions,
    keyOf,
    new Set(),
    applyRules(
      state,
      legalActions,
      me,
      keyOf,
      settings.collectorRage > 0,
      undefined,
      {
        ...playRuleOptions(settings, own),
        rageOrStack:
          settings.rageOrStack > 0
            ? { rageStopsCounter: (a) => rageStopsCounter([state], a, me) }
            : undefined,
      },
    ),
    planDead(state, legalActions, me, settings, own),
  );
  const kept = keep
    ? legalActions.filter(
        (a) => !keep.killed.has(a) && !keep.dead.has(keyOf(a)),
      )
    : [...legalActions];
  const safe = cardRulesSafe(
    state,
    kept,
    me,
    own,
    deckCardRuleOptions(settings, state, me, own),
  );
  const sure =
    safe.length > 0 ? safe : kept.length > 0 ? kept : [...legalActions];
  // wranglerBioHard's prunes hold for a blunder too (the opponent's list isn't known here: the
  // plan reads Biollante from its monster).
  const pruned =
    settings.wranglerPlan >= 2 &&
    settings.cardRules > 0 &&
    settings.wranglerBio > 0 &&
    settings.wranglerBioHard > 0
      ? wranglerV2Verdict(
          state,
          sure,
          me,
          own,
          undefined,
          groupOptions(settings, "wrangler") as WranglerOptions,
        ).pruned
      : undefined;
  const unpruned = pruned ? sure.filter((a) => !pruned.has(a)) : sure;
  // The plan's prunes outrank the softer rules: with nothing else left, the bot passes.
  const pass = legalActions.find((a) => a.type === "pass" && !pruned?.has(a));
  const allowed = unpruned.some((a) => a.type !== "concede")
    ? unpruned
    : pass
      ? [pass]
      : sure;
  if (settings.mxPlan === 0) return allowed;
  const favored = mxPlanFavored(
    state,
    allowed,
    me,
    keyOf,
    settings.mxPlan,
    groupOptions(settings, "mxPlan") as MxPlanOptions,
  );
  const planned = allowed.filter((a) => favored.has(keyOf(a)));
  return planned.length > 0 ? planned : allowed;
}

/** Searches and picks, exactly as `ismctsBot.chooseAction` does. */
export function decide(input: BotInput): Decision {
  return explain(input, decideUntraced(input));
}

function decideUntraced(input: BotInput): Decision {
  const { legalActions, rng } = input;
  if (legalActions.length === 1)
    return {
      action: legalActions[0] as Action,
      blundered: false,
      search: null,
    };
  const settings = ismctsSettings(input.settings);
  if (settings.blunder > 0 && rng() < settings.blunder) {
    // #189: with the play rules on, a blunder picks only among the moves the rules allow; with
    // the card-play rules (Medium), never a move they leave out.
    const allowed =
      settings.rules > 0
        ? blunderAllowed(
            determinize(input.view, input.knowledge, rng),
            legalActions,
            input.view.viewer as PlayerId,
            settings,
            input.knowledge.decks[input.view.viewer as PlayerId],
          )
        : settings.cardRules > 0
          ? cardRulesSafe(
              determinize(input.view, input.knowledge, rng),
              legalActions,
              input.view.viewer as PlayerId,
              input.knowledge.decks[input.view.viewer as PlayerId],
              cardRuleOptions(settings),
            )
          : [...legalActions];
    return {
      action:
        settings.uniformBlunder > 0
          ? (allowed[Math.floor(rng() * allowed.length)] as Action)
          : plausiblePick(input.view, allowed, pickWith(rng)),
      blundered: true,
      search: null,
    };
  }
  const result = search(input, settings);
  totalIterations += result.iterations;
  const { root, rootKeys, avoid } = result;
  // An avoided action has no visits of its own; its key's visits go to a copy that isn't.
  const visits = rootKeys.map((key, i) =>
    avoid.has(i) ? 0 : (root.children.get(key)?.visits ?? 0),
  );
  if (settings.temperature > 0) {
    const weights = visits.map((v) => Math.pow(v, 1 / settings.temperature));
    const total = weights.reduce((a, b) => a + b, 0);
    if (total > 0) {
      let roll = rng() * total;
      for (const [i, w] of weights.entries())
        if ((roll -= w) < 0)
          return {
            // #682: the sampled move goes through the same override (Hard plays with a
            // temperature, so this is its usual path).
            action: passOverride(
              legalActions[i] as Action,
              legalActions,
              rootKeys,
              avoid,
              root,
              result.againstLines,
              overrideLines(settings),
            ),
            blundered: false,
            search: result,
          };
    }
  }
  const most = Math.max(...visits);
  const tied = legalActions.flatMap((a, i) => (visits[i] === most ? [i] : []));
  const preferred = tied.filter((i) => !avoid.has(i));
  const ties = (preferred.length > 0 ? preferred : tied).map(
    (i) => legalActions[i] as Action,
  );
  const pick = ties[Math.floor(rng() * ties.length)] as Action;
  return {
    action: passOverride(
      pick,
      legalActions,
      rootKeys,
      avoid,
      root,
      result.againstLines,
      overrideLines(settings),
    ),
    blundered: false,
    search: result,
  };
}

/**
 * #478 (Bot Advisor): the search's most-visited line from the root through the rest of the
 * decider's turn: the pick, then at each next decision the move the search tried most. A choice
 * the other player makes during the turn is followed too (the search's guess at it), but only the
 * decider's own moves are listed.
 * It's walked on one sampled position (the other side's hidden cards and the deck's order are
 * guesses), so it's a plan, which can change as cards are drawn or revealed. Each step comes with
 * the state it's made in, for its label. Walking it changes nothing.
 */
export function plannedLine(
  input: BotInput,
  decision: Decision,
  maxSteps = 12,
): { action: Action; state: GameState }[] {
  const result = decision.search;
  const settings = ismctsSettings(input.settings);
  const me = input.view.viewer as PlayerId;
  const key = (state: GameState, action: Action) =>
    keyAction(state, action, settings.targetKey > 0);
  let state = determinize(
    input.view,
    input.knowledge,
    seededRng("plan"),
    recognizerOptions(settings),
  );
  const line: { action: Action; state: GameState }[] = [];
  let node = result?.root;
  let action: Action | undefined = decision.action;
  let mine = true;
  for (let steps = 0; action && line.length < maxSteps && steps < 40; steps++) {
    if (mine) line.push({ action, state });
    node = node?.children.get(key(state, action));
    try {
      state = advanceToDecision(applyAction(state, action));
    } catch {
      break;
    }
    // The turn ends when it passes to the other player.
    if (!node || state.result || state.turnPlayer !== me) break;
    const decider = (state.pendingChoice?.player ??
      state.turnPlayer) as PlayerId;
    mine = decider === me;
    let best: Action | undefined;
    let most = 0;
    for (const a of getLegalActions(state, decider)) {
      if (a.type === "concede") continue;
      const visits = node.children.get(key(state, a))?.visits ?? 0;
      if (visits > most) {
        most = visits;
        best = a;
      }
    }
    action = best;
  }
  return line;
}

export const ismctsBot: Bot = {
  name: "ismcts",
  chooseAction: (input) => decide(input).action,
};
