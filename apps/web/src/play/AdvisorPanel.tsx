import type {
  CommunityPost,
  Action,
  AdviceAnswer,
  AdviceReason,
  ClassroomAdvice,
} from "@gojisim/engine";
import { useState } from "react";
import type { Advice } from "../game/useAdvisor";
import styles from "./AdvisorPanel.module.css";
import { Tooltip } from "./Tooltip";

/** #478: what a rule did, in the panel's words. */
const EFFECT: Record<string, string> = {
  removed: "left out",
  forced: "forced",
  freed: "freed",
  favored: "favored",
  against: "argued against",
};

/** The reasons to disagree (Nov 18), in the order shown. */
export const REASONS: { value: AdviceReason; label: string }[] = [
  { value: "wrongCard", label: "Wrong card" },
  { value: "wrongZone", label: "Wrong zone" },
  { value: "wrongTiming", label: "Wrong timing" },
  { value: "other", label: "Other" },
];

/** #478 (Nov 19 wording): what each effect tag did to the move, in plain words. */
const EFFECT_TIP: Record<string, string> = {
  forced: "This rule made the bot play this move.",
  favored: "This rule gave the move a head start in the search.",
  freed:
    "Another rule was holding this move back; this rule lifted that hold so the search could try it.",
  removed:
    "This rule took the move off the list, so the search never tried it.",
  against:
    "This rule counted against the move; the search could still pick it.",
};

type Rule = Advice["trace"]["rules"][number];

/**
 * #478 (Nov 19): the rules in three groups: why it chose this move (rules that forced, favored or
 * freed the pick), the moves it ruled out (rules that removed or argued against other moves), and
 * every other rule this turn.
 */
export function ruleGroups(advice: Advice): {
  why: Rule[];
  ruledOut: Rule[];
  other: Rule[];
} {
  const pick = JSON.stringify(advice.trace.pick);
  const touches = (r: Rule) =>
    r.actions.some((a) => JSON.stringify(a) === pick);
  const why = advice.trace.rules.filter(
    (r) => touches(r) && ["forced", "favored", "freed"].includes(r.effect),
  );
  const ruledOut = advice.trace.rules.filter(
    (r) => !touches(r) && (r.effect === "removed" || r.effect === "against"),
  );
  const other = advice.trace.rules.filter(
    (r) => !why.includes(r) && !ruledOut.includes(r),
  );
  return { why, ruledOut, other };
}

/** The three groups' headings, in their order. */
const GROUPS = [
  ["why", "Why it chose this move"],
  ["ruledOut", "Moves it ruled out"],
  ["other", "Other rules this turn"],
] as const;

/**
 * #478 (Nov 19 wording): what "% to win" means, with this move's own number of tries. The search's
 * play-outs run to the end of the opponent's next turn (`rolloutTurns` 1).
 */
const winTip = (looks: number) =>
  `The bot's guess at its chance to win the game if it makes this move. It tried the move ${looks} time${looks === 1 ? "" : "s"} in its head. Each time it guessed your opponent's hidden cards, played both sides on quickly to the end of your opponent's next turn, and scored the position from 0% (lost) to 100% (won). This is the average of those scores. It's a guess at the whole game, about one round ahead, not this turn's result.`;
const LOOKS_TIP =
  "How many of those tries started with this move. The search gives more tries to moves that keep scoring well. The bot plays the move with the most tries, which is usually the highest %.";

/** What a rule id means, by its kind. */
function ruleTip(id: string): string {
  if (id.startsWith("card rule"))
    return `${id}: one of the rules for every deck, numbered as in the play guides' "Rules for every deck".`;
  if (id.startsWith("play rule"))
    return `${id}: one of the play rules for the hardest level (stacking, holding, raging, counter-only cards, columns, zones).`;
  return `${id}: a line of this deck's plan, as in its play guide.`;
}

/** A move's label, with "(icon N)" explained. */
function withTips(label: string) {
  const m = /^(.*)\((icon (\d+))\)(.*)$/.exec(label);
  if (!m) return label;
  return (
    <>
      {m[1]}
      <Tooltip
        tip={`The card's invasion icon: paid for an invasion, it moves your monster ${m[3]} zone${m[3] === "1" ? "" : "s"}.`}
      >
        ({m[2]})
      </Tooltip>
      {m[4]}
    </>
  );
}

/** A rule's sentence, shortened to its first sentence (the panel lists the whole one). */
const shortText = (text: string) => {
  const first =
    text.replace(/^[^:]*rule [^:]*: /i, "").split(/(?<=\.)\s/)[0] ?? text;
  return first.length > 140 ? `${first.slice(0, 137)}…` : first;
};

/**
 * #478: one plain sentence on why the bot picks this, from its trace: a rule that pushed
 * the pick, how many other moves rules took off the list, and where its planned line goes.
 */
export function whySentence(advice: Advice): string {
  const pick = JSON.stringify(advice.trace.pick);
  const touches = (r: Advice["trace"]["rules"][number]) =>
    r.actions.some((a) => JSON.stringify(a) === pick);
  const forPick = advice.trace.rules.find(
    (r) => touches(r) && ["forced", "favored", "freed"].includes(r.effect),
  );
  const removed = advice.trace.rules.filter(
    (r) => !touches(r) && (r.effect === "removed" || r.effect === "against"),
  );
  const parts: string[] = [];
  if (forPick)
    parts.push(`${forPick.id} points to it (${shortText(forPick.text)})`);
  if (removed.length > 0)
    parts.push(
      `${removed.length === 1 ? "one rule takes" : `${removed.length} rules take`} other moves off the list (${removed.map((r) => r.id).join(", ")})`,
    );
  const best = advice.trace.alternatives[0];
  if (
    parts.length === 0 &&
    best?.winRate !== null &&
    best?.winRate !== undefined
  )
    parts.push(
      `it did best of the moves the search tried (${percent(best.winRate)} to win)`,
    );
  const next = advice.plan.slice(1, 3);
  const line =
    next.length > 0
      ? ` It's the first step of a line that goes on: ${next.join(", then ")}.`
      : "";
  const reason = parts.length > 0 ? `Why: ${parts.join("; ")}.` : "";
  return `${reason}${line}`.trim();
}

/**
 * #478 (Nov 19): the whole panel as plain text, for "Copy text": the turn plan, the bot's move,
 * the why sentence, the moves it weighed with their numbers, and the rules with ids and effects.
 */
export function adviceText(
  advice: Advice | null,
  turnPlan: string[] | null,
  labelOf: (action: Action) => string,
  /** Phase 2c: the player's answer at this decision, when they gave one. */
  answered?: ClassroomAdvice | null,
): string {
  const lines: string[] = [];
  if (advice) {
    lines.push(`The bot would: ${labelOf(advice.trace.pick)}`);
    const why = advice.story ? `Why: ${advice.story}` : whySentence(advice);
    if (why) lines.push(why);
  }
  if (turnPlan && turnPlan.length > 0) {
    lines.push("", "Turn plan (it can change as cards are drawn or revealed):");
    turnPlan.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
  }
  if (advice) {
    if (advice.trace.alternatives.length > 1) {
      lines.push("", "Moves it weighed:");
      advice.trace.alternatives.forEach((a, i) =>
        lines.push(
          `${i + 1}. ${labelOf(a.action)} (${percent(a.winRate)} to win, ${a.visits} looks)`,
        ),
      );
    }
    const groups = ruleGroups(advice);
    for (const [key, heading] of GROUPS) {
      if (groups[key].length === 0) continue;
      lines.push("", `${heading}:`);
      for (const r of groups[key])
        lines.push(`- ${r.id} (${EFFECT[r.effect] ?? r.effect}): ${r.text}`);
    }
  }
  if (answered) lines.push("", `Your answer: ${answerText(answered)}.`);
  return lines.join("\n").trim();
}

const reasonLabel = (reason: AdviceReason | undefined) =>
  REASONS.find((r) => r.value === reason)?.label.toLowerCase();

/** Phase 2c: an answer in words, as the panel and Copy text show it. */
export function answerText(a: ClassroomAdvice): string {
  if (a.answer === "agree") return "agreed";
  if (a.answer === "wrongReason")
    return `right move, wrong reason${a.note ? ` (${a.note})` : ""}`;
  return `disagreed (${reasonLabel(a.reason)}${a.note ? `: ${a.note}` : ""})`;
}

const percent = (rate: number | null) =>
  rate === null ? "–" : `${Math.round(rate * 100)}%`;

/**
 * #478: a decision's Why (the story, or the one-sentence reason), shared by the Advisor on your
 * turn, the Kaiju Classroom bot's turn and "Show bot thinking". `prefix` starts its test ids.
 */
export function DecisionWhy({
  advice,
  prefix = "advisor",
}: {
  advice: Advice;
  prefix?: string;
}) {
  return (
    <>
      {advice.story ? (
        <p data-testid={`${prefix}-why`}>
          <strong>Why:</strong> {advice.story}
        </p>
      ) : (
        whySentence(advice) && (
          <p data-testid={`${prefix}-why`}>
            {whySentence(advice).startsWith("Why: ") ? (
              <>
                <strong>Why:</strong> {whySentence(advice).slice(5)}
              </>
            ) : (
              whySentence(advice)
            )}
          </p>
        )
      )}
    </>
  );
}

/**
 * #478: a decision's numbers: the alternatives with % to win and looks, and the rules that fired,
 * grouped. Shared like `DecisionWhy`.
 */
export function DecisionScores({
  advice,
  labelOf,
  prefix = "advisor",
}: {
  advice: Advice;
  labelOf: (action: Action) => string;
  prefix?: string;
}) {
  return (
    <>
      {advice.trace.alternatives.length > 1 && (
        <ol className={styles.list} data-testid={`${prefix}-alternatives`}>
          {advice.trace.alternatives.map((a, i) => (
            <li key={i}>
              {withTips(labelOf(a.action))}{" "}
              <span className={styles.muted}>
                (
                <Tooltip tip={winTip(a.visits)} testId={`${prefix}-win-tip`}>
                  {percent(a.winRate)} to win
                </Tooltip>
                ,{" "}
                <Tooltip tip={LOOKS_TIP} testId={`${prefix}-looks-tip`}>
                  {a.visits} looks
                </Tooltip>
                )
              </span>
            </li>
          ))}
        </ol>
      )}
      {advice.trace.rules.some((r) => r.effect === "removed") && (
        <p className={styles.muted} data-testid={`${prefix}-untried`}>
          Moves the rules took off the list weren&apos;t tried, so they have no
          %.
        </p>
      )}
      {advice.trace.rules.length > 0 &&
        GROUPS.map(([key, heading]) => {
          const rules = ruleGroups(advice)[key];
          if (rules.length === 0) return null;
          return (
            <div
              key={key}
              className={
                key === "why"
                  ? styles.whyGroup
                  : key === "other"
                    ? styles.muted
                    : undefined
              }
              data-testid={`${prefix}-rules-${key}`}
            >
              <h4 className={styles.groupTitle}>{heading}</h4>
              <ul className={styles.list} data-testid={`${prefix}-rules`}>
                {rules.map((r, i) => (
                  <li key={i}>
                    <Tooltip tip={ruleTip(r.id)} testId={`${prefix}-rule-tip`}>
                      <strong
                        className={key === "why" ? styles.whyId : undefined}
                      >
                        {r.id}
                      </strong>
                    </Tooltip>{" "}
                    <span className={styles.muted}>
                      (
                      <Tooltip
                        tip={EFFECT_TIP[r.effect] ?? r.effect}
                        testId={`${prefix}-effect-tip`}
                      >
                        {EFFECT[r.effect] ?? r.effect}
                      </Tooltip>
                      )
                    </span>
                    : {r.text}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
    </>
  );
}

/**
 * #478 (Bot Advisor, phase 2a): in a Kaiju Classroom game, at each of your decisions, the move
 * the bot would make in your seat, the moves it weighed and the rules behind it, with Agree or
 * Disagree. Nothing is played for you. Below, this turn's answers.
 */
export function AdvisorPanel({
  advice,
  thinking,
  labelOf,
  answered,
  turnPlan,
  turnAnswers,
  onAnswer,
  answers = true,
}: {
  advice: Advice | null;
  thinking: boolean;
  /** An action as the battle log words it, at the advised position. */
  labelOf: (action: Action) => string;
  /** Your answer at this decision, if you gave one. */
  answered: ClassroomAdvice | null;
  /** #478: the bot's plan for the whole turn, made at its first decision. */
  turnPlan: string[] | null;
  /** Your answers this turn, oldest first. */
  turnAnswers: ClassroomAdvice[];
  onAnswer: (
    answer: AdviceAnswer,
    reason?: AdviceReason,
    note?: string,
    community?: CommunityPost,
  ) => void;
  /**
   * #478 phase 4: Agree / Disagree under the advice (Kaiju Classroom). Off in a game against a
   * person until Paul decides whether they belong there.
   */
  answers?: boolean;
}) {
  // Phase 2c: the open answer form: "right move, wrong reason" or "disagree".
  const [answering, setAnswering] = useState<Exclude<
    AdviceAnswer,
    "agree"
  > | null>(null);
  const [reason, setReason] = useState<AdviceReason>("wrongCard");
  const [note, setNote] = useState("");
  // #478 phase 3: a Disagree posts to the deck's Discord channel, with the Bad Bot! choice (#214).
  const [withoutName, setWithoutName] = useState(false);
  const [notPublic, setNotPublic] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        adviceText(advice, turnPlan, labelOf, answered),
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  const agreed = turnAnswers.filter((a) => a.answer === "agree").length;
  const wrongReasons = turnAnswers.filter(
    (a) => a.answer === "wrongReason",
  ).length;
  // Phase 2b: no rule explains the move, so either written answer opens quoting that line.
  const open = (kind: Exclude<AdviceAnswer, "agree">) => {
    const gap = advice?.story?.match(
      /No rule explains this move[^]*?become a rule\./,
    )?.[0];
    if (gap && note === "") setNote(`"${gap}" `);
    setAnswering(kind);
  };
  const close = () => {
    setAnswering(null);
    setNote("");
  };
  return (
    <div className={styles.panel} data-testid="advisor">
      <div className={styles.header}>
        <h3 className={styles.title}>Advisor</h3>
        {(advice || (turnPlan && turnPlan.length > 0)) && (
          <button
            type="button"
            className={styles.copy}
            onClick={() => void copy()}
            data-testid="advisor-copy"
          >
            {copied ? "Copied" : "Copy text"}
          </button>
        )}
      </div>
      <div className={styles.body} data-testid="advisor-body">
        {advice && (
          <>
            <p data-testid="advisor-pick">
              <strong>The bot would:</strong>{" "}
              {withTips(labelOf(advice.trace.pick))}
            </p>
            <DecisionWhy advice={advice} />
          </>
        )}
        {turnPlan && turnPlan.length > 0 && (
          <div className={styles.plan} data-testid="advisor-turn-plan">
            <strong>Turn plan</strong>{" "}
            <span className={styles.muted}>
              (the bot's line for your whole turn; it can change as cards are
              drawn or revealed)
            </span>
            <ol className={styles.list}>
              {turnPlan.map((step, i) => (
                <li key={i}>{withTips(step)}</li>
              ))}
            </ol>
          </div>
        )}
        {!advice && thinking && (
          <p className={styles.muted} data-testid="advisor-thinking">
            The bot is thinking about your move…
          </p>
        )}
        {advice && <DecisionScores advice={advice} labelOf={labelOf} />}
        {turnAnswers.length > 0 && (
          <details className={styles.summary} data-testid="advisor-summary">
            <summary>
              This turn: {turnAnswers.length} answered ({agreed} agreed,{" "}
              {wrongReasons} right move but wrong reason,{" "}
              {turnAnswers.length - agreed - wrongReasons} disagreed)
            </summary>
            <ul className={styles.list}>
              {turnAnswers.map((a) => (
                <li key={a.actionIndex}>
                  {a.pickLabel}: {answerText(a)}
                  {a.rules.length > 0 && (
                    <span className={styles.muted}>
                      {" "}
                      · {a.rules.map((r) => r.id).join(", ")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {advice && answers && (
        <div className={styles.footer} data-testid="advisor-footer">
          {answered ? (
            <p className={styles.muted} data-testid="advisor-answered">
              {answered.answer === "wrongReason"
                ? `You said: ${answerText(answered)}.`
                : `You ${answerText(answered)}.`}
            </p>
          ) : answering === "wrongReason" ? (
            <div className={styles.disagree}>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                placeholder="What's the real reason? (needed)"
                data-testid="advisor-note"
                aria-label="What's the real reason?"
              />
              <button
                type="button"
                disabled={note.trim() === ""}
                onClick={() => {
                  onAnswer("wrongReason", undefined, note.trim());
                  close();
                }}
                data-testid="advisor-send"
              >
                Send
              </button>
              <button type="button" onClick={close}>
                Cancel
              </button>
            </div>
          ) : answering === "disagree" ? (
            <div className={styles.disagree}>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as AdviceReason)}
                data-testid="advisor-reason"
                aria-label="Why"
              >
                {REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                placeholder="What would you play, and why? (needed)"
                data-testid="advisor-note"
                aria-label="What would you play, and why?"
              />
              <div data-testid="advisor-community">
                <p className={styles.muted}>
                  Your name and note will also be posted in the GojiSim Discord,
                  in your deck&apos;s channel (or #general), so others can see
                  it and join in.
                </p>
                <label>
                  <input
                    type="checkbox"
                    data-testid="advisor-without-name"
                    checked={withoutName}
                    disabled={notPublic}
                    onChange={(e) => setWithoutName(e.target.checked)}
                  />{" "}
                  Post without my name
                </label>
                <label>
                  <input
                    type="checkbox"
                    data-testid="advisor-not-public"
                    checked={notPublic}
                    onChange={(e) => setNotPublic(e.target.checked)}
                  />{" "}
                  Don&apos;t post publicly
                </label>
              </div>
              <button
                type="button"
                disabled={note.trim() === ""}
                onClick={() => {
                  onAnswer(
                    "disagree",
                    reason,
                    note.trim(),
                    notPublic ? "none" : withoutName ? "anonymous" : "named",
                  );
                  close();
                }}
                data-testid="advisor-send"
              >
                Send
              </button>
              <button type="button" onClick={close}>
                Cancel
              </button>
            </div>
          ) : (
            <div className={styles.buttons}>
              <button
                type="button"
                onClick={() => onAnswer("agree")}
                data-testid="advisor-agree"
              >
                Agree
              </button>
              <button
                type="button"
                onClick={() => open("wrongReason")}
                data-testid="advisor-wrong-reason"
                title="The move is right, but the Why is wrong or incomplete"
              >
                Right move, wrong reason
              </button>
              <button
                type="button"
                onClick={() => open("disagree")}
                data-testid="advisor-disagree"
                title="The move is wrong"
              >
                Disagree
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * #478 (gap 2; Paul, Nov 18: testers only): "Show bot thinking", the bot's latest decision in a
 * game against it: the move, its Why, the alternatives and the rules that fired.
 */
export function BotThinking({
  decision,
  labelOf,
}: {
  decision: Advice | null;
  /** An action as the battle log words it, at the decision's position. */
  labelOf: (action: Action, decision: Advice) => string;
}) {
  return (
    <div className={styles.panel} data-testid="bot-thinking-panel">
      <div className={styles.header}>
        <h3 className={styles.title}>Bot thinking</h3>
      </div>
      <div className={styles.body}>
        {decision ? (
          <>
            <p data-testid="bot-thinking-pick">
              <strong>Turn {decision.turn}, the bot played:</strong>{" "}
              {withTips(labelOf(decision.trace.pick, decision))}
            </p>
            <DecisionWhy advice={decision} prefix="bot-thinking" />
            <DecisionScores
              advice={decision}
              labelOf={(a) => labelOf(a, decision)}
              prefix="bot-thinking"
            />
          </>
        ) : (
          <p className={styles.muted} data-testid="bot-thinking-empty">
            The bot&apos;s next decision shows here.
          </p>
        )}
      </div>
    </div>
  );
}
