import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { type Card, getCardAbilities } from "@gojisim/cards";
import type {
  Action,
  CardStack,
  PlayerAreasView,
  ZoneNumber,
} from "@gojisim/engine";
import { stepPhase } from "@gojisim/engine";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { type Box, FlightLayer, useMoveAnimations } from "./animation";
import styles from "./Board.module.css";
import { CardBack, CardFace } from "./CardFace";
import {
  cardDestinations,
  type DestinationKey,
  type HandAction,
  isLit,
  playableCards,
} from "./destinations";
import { Hand } from "./Hand";
import { TRAY_ID } from "./ZoneTray";
import { OpponentHand } from "./OpponentHand";
import {
  type Interaction,
  InteractionContext,
  Target,
  useInteraction,
} from "./interaction";
import type { BoardModel } from "./model";
import { PhaseTracker } from "./PhaseTracker";
import { GLOW_COLORS, glowCycle, useGlow } from "./glow";
import { InvadeArrow } from "./InvadeArrow";
import { Preview } from "./Preview";
import { CounterArrows, CounterBadge } from "./CounterArrow";
import { InvasionSlam } from "./slam";
import { type StackKey, StackViewer } from "./StackViewer";
import { TipBubble } from "./Tooltip";
import type { AnimationSpeed } from "./settings";
import { cardImage } from "../game/cardImage";

/** A custom mat image (M5f) as the board draws it: an object URL plus its scale and position. */
export interface MatView {
  url: string;
  scale: number;
  x: number;
  y: number;
}

/**
 * The board at `/play` (M5a, docs/ui/board-design.md): the opponent's mat rotated on top, the
 * bottom player's mat below the center line, laid out like the official playmat with the two
 * zone 8s facing each other. It renders only from a `BoardModel`
 * (the bottom player's view plus public numbers), so hidden cards never reach it.
 *
 * M5b: the hand strip, click to highlight and drag and drop (`@dnd-kit/core`) for the five hand
 * actions, and the card preview panel. The UI only offers actions that `getLegalActions` lists.
 *
 * M5c: zones offered by a zone choice light up on either mat, and the bot's last move is
 * highlighted briefly where it landed.
 *
 * M5d layout (Paul's play-testing): prompt, phase tracker and settings in the left column, the
 * board in the middle, and the battle log in the right column, which the card preview covers
 * while a card is previewed.
 *
 * M5f: card moves animate (`useMoveAnimations`), the turn player's mat glows in their monster's
 * colors, a custom mat image can sit behind the zones, and strategy zones are landscape slots.
 */

export const STEP_NAMES: Record<string, string> = {
  start: "Start phase",
  main: "Main phase",
  counter: "Counter phase",
  end: "End phase",
};

/**
 * Public stacks say a click opens the stack viewer (M5h #9) with the app's tooltip, shown by the
 * board for the innermost element with `data-view-tip`. The tip is set only while a click would
 * open the viewer. Zone labels sit under the cards, so an empty area shows its name.
 */
const MONSTER_TIP = "Monster stack: click to view";

/** Cards in one mat cell: the first at the cell's place, later ones offset so each shows. */
function Layer({ index, children }: { index: number; children: ReactNode }) {
  return (
    <div
      className={styles.layer}
      style={{ translate: `${index * 6}px ${index * 6}px` }}
    >
      {children}
    </div>
  );
}

function ZoneCell({
  model,
  player,
  zone,
}: {
  model: BoardModel;
  player: PlayerAreasView;
  zone: ZoneNumber;
}) {
  const { view } = model;
  const stacks: CardStack[] = player.zones[zone].cards ?? [];
  const monsterHere = player.monsterPosition === zone;
  const monsterCards = player.invadingMonsterZone.cards ?? [];
  const monster = monsterCards[monsterCards.length - 1];
  const own = player.id === model.bottom;
  const { highlight, monsterGlow, viewStack, lit, zoneChoice } =
    useInteraction();
  // #826 (R-121): while a zone choice offers the monster's zone, a click on the monster picks the
  // zone under it (Burning Godzilla's Rampage ESD02-015, 10.5.2.2), not the stack viewer.
  const zoneOffered = zoneChoice.has(`${player.id}:${zone}`);
  const viewMonster =
    viewStack && !zoneOffered
      ? () => viewStack({ player: player.id, area: "monster" })
      : undefined;
  const monsterLit = highlight.has(`${player.id}|monster`);
  // M5h #2: the monster card glows in its colors, like the turn player's mat border.
  const glowName = monsterGlow?.[player.id] ?? null;
  const glowColor = glowName ? GLOW_COLORS[glowName] : undefined;
  const glowStyle = glowColor
    ? { boxShadow: `0 0 0 2px ${glowColor}, 0 0 12px 3px ${glowColor}` }
    : undefined;
  const monsterView = monster && (
    <CardFace
      card={monster}
      data={view.cards[monster.cardId]}
      threat={model.threat[player.id]}
      stack={monsterCards.length}
      changes={model.changes[monster.instanceId]}
    />
  );
  return (
    <Slot
      playerId={player.id}
      own={own}
      dest={`zone:${zone}`}
      className={`${styles.cell} ${monsterHere ? styles.zoneMonster : ""}`}
      testId={`zone-${player.id}-${zone}`}
      onView={
        viewStack && stacks.length > 0
          ? () => viewStack({ player: player.id, area: "zone", zone })
          : undefined
      }
      viewTip={`Zone ${zone} stack: click to view`}
    >
      <div className={styles.cellLabel} data-testid="zone-label">
        Z{zone}
      </div>
      {stacks.map((stack, i) => {
        const top = stack[stack.length - 1];
        if (!top) return null;
        return (
          <Layer key={top.instanceId} index={i}>
            <CardFace
              card={top}
              data={view.cards[top.cardId]}
              counterPower={model.counterPower[top.instanceId]}
              stack={stack.length}
              changes={model.changes[top.instanceId]}
            />
          </Layer>
        );
      })}
      {monsterHere && monster && (
        <Layer index={stacks.length}>
          {own ? (
            <Target
              dest="monster"
              className={`${styles.monster} ${monsterLit ? styles.highlight : ""}`}
              testId={`monster-${player.id}`}
              highlight={monsterLit}
              glow={glowName}
              style={glowStyle}
              onView={viewMonster}
              viewTip={MONSTER_TIP}
            >
              {monsterView}
            </Target>
          ) : (
            <div
              className={`${styles.monster} ${monsterLit ? styles.highlight : ""}`}
              data-testid={`monster-${player.id}`}
              data-highlight={monsterLit ? "true" : undefined}
              data-monster-glow={glowName ?? undefined}
              data-view-tip={
                viewMonster && lit.size === 0 ? MONSTER_TIP : undefined
              }
              style={glowStyle}
              onClick={
                viewMonster && lit.size === 0
                  ? (e) => {
                      e.stopPropagation();
                      viewMonster();
                    }
                  : undefined
              }
            >
              {monsterView}
            </div>
          )}
        </Layer>
      )}
    </Slot>
  );
}

/**
 * A mat area: a destination for hand cards on the bottom side (inert on the top side), a lit
 * zone while a zone choice offers it (either side, M5c), and briefly highlighted where the bot's
 * last move landed (M5c).
 */
function Slot({
  own,
  playerId,
  dest,
  className,
  testId,
  onView,
  viewTip,
  children,
}: {
  own: boolean;
  playerId: string;
  dest: DestinationKey;
  className: string | undefined;
  testId: string;
  /** A click while nothing is lit opens the stack viewer (M5h #9). */
  onView?: (() => void) | undefined;
  /** The "click to view" tip for the stack viewer. */
  viewTip?: string | undefined;
  children: ReactNode;
}) {
  const {
    zoneChoice,
    picked,
    placing,
    highlight,
    act,
    lit: litDests,
  } = useInteraction();
  const lit = highlight.has(`${playerId}|${dest}`);
  const classes = `${className ?? ""} ${lit ? styles.highlight : ""}`;
  const zoneKey = dest.startsWith("zone:")
    ? `${playerId}:${dest.slice(5)}`
    : null;
  const choice = zoneKey ? zoneChoice.get(zoneKey) : undefined;
  // #357: a lit zone of a zone choice takes the tray card's drop, and shows it ghosted on hover.
  const { setNodeRef: dropRef, isOver } = useDroppable({
    id: `choice:${zoneKey ?? testId}`,
    disabled: !choice,
  });
  const [hover, setHover] = useState(false);
  // #250: a token already placed here by this choice shows until every token is placed.
  const token = zoneKey ? picked?.get(zoneKey) : undefined;
  const content = token ? (
    <>
      {children}
      <div
        className={styles.pickedToken}
        data-testid="picked-token"
        data-card-id={token.id}
        title={`${token.name}: placed here when the choice is done`}
      >
        <img src={cardImage(token.id, "thumb")} alt="" draggable={false} />
        <span>{token.name}</span>
      </div>
    </>
  ) : (
    children
  );
  if (choice)
    return (
      <div
        ref={dropRef}
        className={`${classes} ${styles.lit} ${styles.choiceZone} ${isOver ? styles.over : ""}`}
        data-testid={testId}
        data-zone-choice={zoneKey}
        data-highlight={lit ? "true" : undefined}
        onClick={() => act(choice)}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      >
        {content}
        {placing && (hover || isOver) && (
          <img
            className={styles.zoneGhost}
            data-testid="zone-ghost"
            src={cardImage(placing.id, "thumb")}
            alt=""
            draggable={false}
          />
        )}
        <span className={styles.zoneKeyHint} data-testid="zone-key-hint">
          {dest.slice(5)}
        </span>
      </div>
    );
  return own ? (
    <Target
      dest={dest}
      className={classes}
      testId={testId}
      highlight={lit}
      onView={onView}
      viewTip={viewTip}
    >
      {content}
    </Target>
  ) : (
    <div
      className={classes}
      data-testid={testId}
      data-highlight={lit ? "true" : undefined}
      data-view-tip={onView && litDests.size === 0 ? viewTip : undefined}
      onClick={
        onView && litDests.size === 0
          ? (e) => {
              e.stopPropagation();
              onView();
            }
          : undefined
      }
    >
      {content}
    </div>
  );
}

/** A Base card stays in its strategy zone at the start phase (K1, 12.9.2). */
function isBase(card: Card | undefined): boolean {
  return (
    card !== undefined &&
    getCardAbilities(card.deckCardNumber).abilities.some(
      (a) => a.kind === "keyword" && a.keyword.name === "base",
    )
  );
}

/** #292: the mat's lengths, as CSS: a card's width and height, the gap, zone 7's drop. */
const W = "var(--card-w)";
const H = "var(--card-h)";
const G = "var(--mat-gap)";
const S = "var(--mat-stagger)";
/** The left edge of portrait column `c`. */
const COL = (c: number) => `${c} * (${W} + ${G})`;
/** The mat's inside: 7 portrait columns wide, zone 8's card plus zone 7's drop and a row deep. */
const MAT_W = `7 * ${W} + 6 * ${G}`;
const MAT_H = `${S} + 2 * ${H} + ${G}`;
/** Where zone 8's arrows meet it, in rows of `H + G` (zone 7's row is 1): it starts `S` higher. */
const ZONE8_ROW = 0.37;

/** One area of a player's mat. */
type MatArea =
  | { kind: "zone"; zone: ZoneNumber }
  | { kind: "strategy"; index: 1 | 2 | 3 }
  | { kind: "rage" }
  | { kind: "counter" }
  | { kind: "deck" }
  | { kind: "discard" }
  | { kind: "monsterDeck" };

/**
 * The official playmat (Paul's request, Oct 23, 2026; #292, Nov 13: its layout and proportions),
 * in the owner's own coordinates, the top edge nearest the center line. Every area has its box
 * (x, y, width, height, as CSS); `col`, `row` and `rows` name its place for tests (row 0 the top
 * band, 1 zones 7 and 6, 2 the bottom row). Top band: Strategy 1 and 2 stacked landscape, the
 * Rage zone beside them as tall as both, zone 8; zones 7 and 6 and the deck start `S` lower,
 * the counter power above zones 7 and 6; the bottom row is the monster deck, zones 1-5 and the
 * discard pile.
 */
const MAT: readonly {
  area: MatArea;
  col: number;
  row: number;
  cols?: number;
  rows?: number;
  box: readonly [x: string, y: string, w: string, h: string];
}[] = [
  {
    area: { kind: "strategy", index: 1 },
    col: 0,
    row: 0,
    rows: 2,
    box: ["0px", "0px", H, W],
  },
  {
    area: { kind: "rage" },
    col: 1,
    row: 0,
    cols: 2,
    rows: 2,
    box: [`${H} + ${G}`, "0px", `3 * ${W} + ${G} - ${H}`, `2 * ${W} + ${G}`],
  },
  {
    area: { kind: "zone", zone: 8 },
    col: 3,
    row: 0,
    rows: 2,
    box: [COL(3), "0px", W, H],
  },
  // #292: the counter power, centered above and between zones 7 and 6.
  {
    area: { kind: "counter" },
    col: 4,
    row: 0,
    cols: 2,
    box: [COL(4), "0px", `2 * ${W} + ${G}`, S],
  },
  {
    area: { kind: "strategy", index: 2 },
    col: 0,
    row: 1,
    box: ["0px", `${W} + ${G}`, H, W],
  },
  { area: { kind: "zone", zone: 7 }, col: 4, row: 1, box: [COL(4), S, W, H] },
  { area: { kind: "zone", zone: 6 }, col: 5, row: 1, box: [COL(5), S, W, H] },
  { area: { kind: "deck" }, col: 6, row: 1, box: [COL(6), S, W, H] },
  {
    area: { kind: "monsterDeck" },
    col: 0,
    row: 2,
    box: [COL(0), `${S} + ${H} + ${G}`, W, H],
  },
  ...([1, 2, 3, 4, 5] as const).map((zone) => ({
    area: { kind: "zone", zone } as const,
    col: zone,
    row: 2,
    box: [COL(zone), `${S} + ${H} + ${G}`, W, H] as const,
  })),
  {
    area: { kind: "discard" },
    col: 6,
    row: 2,
    box: [COL(6), `${S} + ${H} + ${G}`, W, H],
  },
  // E20 (EBP03-013): a third strategy zone, only once a player has one, above the deck.
  {
    area: { kind: "strategy", index: 3 },
    col: 6,
    row: 0,
    box: [`${MAT_W} - ${H}`, "0px", H, W],
  },
];

function StrategyZone({
  model,
  player,
  index,
}: {
  model: BoardModel;
  player: PlayerAreasView;
  index: 1 | 2 | 3;
}) {
  const { viewStack } = useInteraction();
  const zone = player.strategyZones[index - 1];
  // #693 (EBP05-058): cards under a strategy card (Crystal Prison), viewed like a zone's stacks.
  const under = (zone?.cards ?? []).reduce(
    (n, p) => n + (p.under ?? []).reduce((m, stack) => m + stack.length, 0),
    0,
  );
  return (
    <Slot
      playerId={player.id}
      own={player.id === model.bottom}
      dest={`strategy:${index}`}
      className={styles.cell}
      testId={`strategy-${player.id}-${index}`}
      onView={
        viewStack && under > 0
          ? () => viewStack({ player: player.id, area: "strategy", index })
          : undefined
      }
      viewTip={
        under > 0
          ? `Strategy ${index}: ${under} ${under === 1 ? "card" : "cards"} under it: click to view`
          : undefined
      }
    >
      <div className={styles.cellLabel}>Strategy {index}</div>
      {(zone?.cards ?? []).map((p, i) => (
        <Layer key={p.card.instanceId} index={i}>
          <CardFace
            card={p.card}
            data={model.view.cards[p.card.cardId]}
            changes={model.changes[p.card.instanceId]}
            stack={1 + under}
            landscape
            extra={
              <span
                className={styles.turnMark}
                data-testid="strategy-mark"
                data-this-turn={
                  p.placedOnTurn === model.view.turn ? "true" : "false"
                }
                title={
                  isBase(model.view.cards[p.card.cardId])
                    ? `Placed on turn ${p.placedOnTurn}; Base: it stays at the start phase (12.9.2)`
                    : `Placed on turn ${p.placedOnTurn}; it leaves at its owner's next start phase (7.2.3)`
                }
              >
                {p.placedOnTurn === model.view.turn
                  ? "New"
                  : isBase(model.view.cards[p.card.cardId])
                    ? "Base"
                    : `T${p.placedOnTurn}`}
              </span>
            }
          />
        </Layer>
      ))}
    </Slot>
  );
}

/** The Rage zone: rage and the monster's threat (#292: counter power has its own badge). */
function RageZone({
  model,
  player,
}: {
  model: BoardModel;
  player: PlayerAreasView;
}) {
  return (
    <Slot
      playerId={player.id}
      own={player.id === model.bottom}
      dest="rage"
      className={styles.rageZone}
      testId={`rage-zone-${player.id}`}
    >
      <div className={styles.zoneLabel}>Rage zone</div>
      <div className={styles.rageCount}>
        <strong data-testid={`rage-${player.id}`}>{player.rage}</strong>
        <span className={styles.muted}> rage</span>
      </div>
      <div>
        Threat{" "}
        <strong data-testid={`threat-${player.id}`}>
          {model.threat[player.id]}
        </strong>
      </div>
    </Slot>
  );
}

function Pile({
  label,
  count,
  testId,
  cellTestId,
}: {
  label: string;
  count: number;
  testId: string;
  /** The cell itself, so a searched-deck target can be lit (M5d). */
  cellTestId: string;
}) {
  return (
    <div className={styles.cell} data-testid={cellTestId}>
      <div className={styles.cellLabel}>{label}</div>
      {count > 0 && (
        <Layer index={0}>
          <CardBack testId="pile-back" />
        </Layer>
      )}
      <span className={styles.countBadge} data-testid={testId}>
        {count}
      </span>
    </div>
  );
}

function Discard({
  model,
  player,
}: {
  model: BoardModel;
  player: PlayerAreasView;
}) {
  const discard = player.discard.cards ?? [];
  const top = discard[discard.length - 1];
  const { viewStack } = useInteraction();
  return (
    <Slot
      playerId={player.id}
      own={player.id === model.bottom}
      dest="discard"
      className={styles.cell}
      testId={`discard-${player.id}`}
      onView={
        viewStack
          ? () => viewStack({ player: player.id, area: "discard" })
          : undefined
      }
      viewTip="Discard pile: click to view"
    >
      <div className={styles.cellLabel}>Discard</div>
      {top && (
        <Layer index={0}>
          <CardFace card={top} data={model.view.cards[top.cardId]} rotate />
        </Layer>
      )}
      <span
        className={styles.countBadge}
        data-testid={`discard-count-${player.id}`}
      >
        {player.discard.count}
      </span>
    </Slot>
  );
}

function MatCell({
  model,
  player,
  area,
  glowColor,
}: {
  model: BoardModel;
  player: PlayerAreasView;
  area: MatArea;
  /** The turn glow's color on this mat, or `undefined`. */
  glowColor: string | undefined;
}) {
  switch (area.kind) {
    case "counter":
      return (
        <CounterBadge
          player={player.id}
          power={model.totalCounterPower[player.id] ?? 0}
          lit={player.id === model.view.turnPlayer}
          glowColor={glowColor}
        />
      );
    case "zone":
      return <ZoneCell model={model} player={player} zone={area.zone} />;
    case "strategy":
      return <StrategyZone model={model} player={player} index={area.index} />;
    case "rage":
      return <RageZone model={model} player={player} />;
    case "deck":
      return (
        <Pile
          label="Deck"
          count={player.deck.count}
          testId={`deck-count-${player.id}`}
          cellTestId={`deck-${player.id}`}
        />
      );
    case "monsterDeck":
      return (
        <Pile
          label="Monster deck"
          count={player.monsterDeck.count}
          testId={`monster-deck-count-${player.id}`}
          cellTestId={`monster-deck-${player.id}`}
        />
      );
    case "discard":
      return <Discard model={model} player={player} />;
  }
}

/** Where each zone sits in `MAT`, for the path arrows. */
const ZONE_AT = new Map(
  MAT.flatMap(({ area, col, row }) =>
    area.kind === "zone"
      ? [[area.zone, { col, row: area.zone === 8 ? ZONE8_ROW : row }] as const]
      : [],
  ),
);

/** #292: how far a zone's top sits from the mat's center-line edge, as CSS (all zones are a card tall). */
function zoneTop(zone: ZoneNumber): string {
  if (zone === 8) return "0px";
  if (zone === 6 || zone === 7) return S;
  return `${S} + ${H} + ${G}`;
}

/**
 * The playmat's arrows, as (from, to) zone pairs. Path arrows (solid) follow the monster's path
 * 1 to 8; counter arrows (dotted) point from each front zone to the zone behind it, where a
 * countered monster moves (5.15.1.1).
 */
const PATH: readonly [ZoneNumber, ZoneNumber][] = [
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 8],
];
const COUNTER: readonly [ZoneNumber, ZoneNumber][] = [
  [8, 3],
  [7, 4],
  [6, 5],
];

/**
 * A chevron from zone `from` to zone `to`, drawn in the destination cell at the midpoint between
 * the two cells' centers: in the gap for neighbors, in the empty cell for 8 to 3. It sits under
 * the cards, so it never covers a chip.
 */
function MatArrow({
  from,
  to,
  flip,
  kind,
}: {
  from: ZoneNumber;
  to: ZoneNumber;
  flip: boolean;
  kind: "path" | "counter";
}) {
  const a = ZONE_AT.get(from);
  const b = ZONE_AT.get(to);
  if (!a || !b) return null;
  const sign = flip ? -1 : 1;
  const dx = (b.col - a.col) * sign;
  const dy = (b.row - a.row) * sign;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <span
      className={kind === "path" ? styles.pathArrow : styles.counterArrow}
      style={{
        // Counter arrows sit a quarter card to the side, clear of the 5 to 6 path arrow.
        left: `calc(50% - ${dx / 2} * (var(--card-w) + var(--mat-gap)) + ${kind === "counter" ? sign / 4 : 0} * var(--card-w))`,
        // #292: zones sit at their real heights (zone 7's drop, the rows), in CSS.
        top: `calc(50% - ${sign} * ((${zoneTop(to)}) - (${zoneTop(from)})) / 2)`,
        rotate: `${angle}deg`,
      }}
      data-testid={`${kind}-arrow`}
      data-from={from}
      data-to={to}
      aria-hidden
    />
  );
}

/**
 * An area's place on its mat: its box, from the padding edge; on the opponent's mat, turned 180°.
 */
function place(
  side: "opp" | "you",
  [x, y, w, h]: readonly [string, string, string, string],
): CSSProperties {
  const left = side === "you" ? x : `${MAT_W} - (${x}) - (${w})`;
  const top = side === "you" ? y : `${MAT_H} - (${y}) - (${h})`;
  return {
    position: "absolute",
    left: `calc(var(--mat-pad) + ${left})`,
    top: `calc(var(--mat-pad) + ${top})`,
    width: `calc(${w})`,
    height: `calc(${h})`,
  };
}

/**
 * One player's mat. The bottom player's mat reads as `MAT`; the opponent's is rotated 180°, like
 * across a real table (column c becomes 6 - c, the rows mirror). So the two zone 8s face each
 * other in column 3, and same-column zones (4.4.5.4) line up: your Z1 under their Z5 and Z6.
 */
function Mat({
  model,
  player,
  side,
  glow,
  mat,
  warning,
  banner = null,
}: {
  model: BoardModel;
  player: PlayerAreasView;
  side: "opp" | "you";
  /**
   * Kaiju Classroom's bot-turn banner (Paul, Nov 15): in the open strip at the top of this mat,
   * right of the counter power (from the deck's column) and on past the mat's right edge.
   */
  banner?: ReactNode;
  /** Why this player's deck is illegal, one plain reason per line (M13b); empty or absent when legal. */
  warning?: readonly string[] | undefined;
  /** The turn glow's current color name (M5f), or `null` when this mat doesn't glow. */
  glow: string | null;
  /** The custom mat image (M5f), drawn behind the zones; the opponent's is turned 180°. */
  mat: MatView | null;
}) {
  const color = glow ? GLOW_COLORS[glow] : undefined;
  return (
    <div
      className={`${styles.mat}${mat ? ` ${styles.matCustom}` : ""}`}
      data-testid={`mat-${side}`}
      data-side={side}
      data-player={player.id}
      data-glow={glow ?? undefined}
      style={
        color
          ? { boxShadow: `0 0 0 3px ${color}, 0 0 18px 4px ${color}` }
          : undefined
      }
    >
      {banner && (
        <div
          className={styles.xilienSlot}
          style={{ left: `calc(var(--mat-pad) + ${COL(6)})` }}
        >
          {banner}
        </div>
      )}
      {mat && (
        <div
          className={styles.matImage}
          data-testid="mat-image"
          style={{
            backgroundImage: `url(${mat.url})`,
            backgroundSize: `${mat.scale}% auto`,
            backgroundPosition: `${mat.x}% ${mat.y}%`,
            rotate: side === "opp" ? "180deg" : undefined,
          }}
        />
      )}
      {warning && warning.length > 0 && (
        // Casual games play illegal decks with a warning for the whole game, above the deck
        // (#292).
        <div
          className={styles.deckWarning}
          data-testid={`deck-warning-${player.id}`}
          title={warning.join("\n")}
          style={place(side, [COL(6), "0px", W, S])}
        >
          <strong>Illegal deck</strong>
          {/* #108: the count only, so it fits its one-card cell in every theme; the tooltip
              lists the plain reasons (M13b). */}
          <span data-testid="deck-warning-count">
            {warning.length} {warning.length === 1 ? "reason" : "reasons"}
          </span>
        </div>
      )}
      {MAT.filter(
        ({ area }) =>
          area.kind !== "strategy" || area.index <= player.strategyZones.length,
      ).map(({ area, col, row, cols = 1, rows = 1, box }) => {
        const c = side === "you" ? col : 6 - (col + cols - 1);
        const r = side === "you" ? row : 2 - (row + rows - 1);
        return (
          <div
            key={`${area.kind}-${col}-${row}`}
            className={
              area.kind === "strategy"
                ? `${styles.matCell} ${styles.matCellStrategy}`
                : styles.matCell
            }
            style={place(side, box)}
            data-testid="mat-cell"
            data-area={
              area.kind === "zone"
                ? `Z${area.zone}`
                : area.kind === "strategy"
                  ? `Strategy ${area.index}`
                  : area.kind
            }
            data-col={c}
            data-row={r}
            data-rows={rows}
          >
            <MatCell
              model={model}
              player={player}
              area={area}
              glowColor={color}
            />
            {area.kind === "zone" &&
              [
                ...PATH.filter(([, to]) => to === area.zone).map(
                  ([from]) => [from, "path"] as const,
                ),
                ...COUNTER.filter(([, to]) => to === area.zone).map(
                  ([from]) => [from, "counter"] as const,
                ),
              ].map(([from, kind]) => (
                <MatArrow
                  key={`${kind}-${from}`}
                  from={from}
                  to={area.zone}
                  flip={side === "opp"}
                  kind={kind}
                />
              ))}
          </div>
        );
      })}
    </div>
  );
}

/** #298: whether the window matches a media query now, following changes (a rotated tablet). */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && !!window.matchMedia?.(query).matches,
  );
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list) return;
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/**
 * Collisions for a drop: the target under the pointer (keyboard drags fall back to overlap), and
 * the monster before the zone it sits in.
 */
const collisions: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const found = hits.length > 0 ? hits : rectIntersection(args);
  return [...found].sort(
    (a, b) => Number(b.id === "monster") - Number(a.id === "monster"),
  );
};

export function BoardView({
  model,
  prompt,
  beside = null,
  matBanner = null,
  actions = [],
  locked = true,
  onAction = () => {},
  labelOf = (action) => action.type,
  zoneChoice = new Map(),
  picked = new Map(),
  placing,
  highlight = new Set(),
  name = (id) => id,
  log = null,
  settings = null,
  header = null,
  advisor,
  step = null,
  animation = "off",
  onAnimating,
  onSlamImpact,
  turnGlow = false,
  picking = false,
  invadeArrow = false,
  mat = null,
  logCollapsed = false,
  fightCard,
  onToggleLog,
  deckWarnings = {},
}: {
  model: BoardModel;
  /** The prompt panel's content (M5c: the step, Pass, turn flags, Concede, the bot's state). */
  prompt: ReactNode;
  /**
   * #242 (Paul, Nov 12): a placement prompt (a zone choice) beside your mat, at its left edge:
   * over the gap and, where the window is narrow, the sidebar's edge, never wholly inside it.
   */
  beside?: ReactNode;
  /**
   * A banner on the bottom mat, the one the player plays on (Kaiju Classroom's bot turn, Paul,
   * Nov 15): in the strip above zones 7 and 6 and the deck, right of the counter power, running
   * past the mat's right edge. It takes no clicks or hovers, so the cards under it work as usual.
   */
  matBanner?: ReactNode;
  /** The bottom player's legal actions (M5b); empty while they can't act. */
  actions?: readonly Action[];
  /** True while the bottom player can't act (a bot decides, or the game is over). */
  locked?: boolean;
  onAction?: (action: Action) => void;
  /** Words for an action in the destination menu. */
  labelOf?: (action: Action) => string;
  /** Zones a zone choice offers (M5c), by `<player>:<zone>`, with the action each one takes. */
  zoneChoice?: ReadonlyMap<string, Action>;
  /** #357: the card a zone choice is placing, held in the tray beside your mat. */
  placing?: Card | undefined;
  /** #250: zones already picked for tokens played at once, with the token. */
  picked?: ReadonlyMap<string, Card>;
  /** Where the bot's last move landed (M5c), as `<player>|<destination>`. */
  highlight?: ReadonlySet<string>;
  /** Seat names for the phase tracker (M5d): "You", "Bot", or the player id. */
  name?: (playerId: string) => string;
  /** The battle log (M5d) for the right column, or `null` while it is hidden (L). */
  log?: ReactNode;
  /** The settings panel (M5d). */
  settings?: ReactNode;
  /** Paul, Nov 10: the theme's header block, at the top of the left column (Showa Poster). */
  header?: ReactNode;
  /** #478: the Classroom advisor, its own panel under the phase tracker (it scrolls inside). */
  advisor?: ReactNode;
  /**
   * The shown state's action count while live, `null` in the history view (M5f): a change of
   * exactly one step animates, anything else shows at once.
   */
  step?: number | null;
  /** Animation speed (M5f setting). */
  animation?: AnimationSpeed;
  /** Called when card animations start and end, so input and the bot wait for them. */
  onAnimating?: (animating: boolean) => void;
  /** The invasion-win slam's hit (its sounds). */
  onSlamImpact?: () => void;
  /** Glow the turn player's mat border in their monster's colors (M5f setting). */
  turnGlow?: boolean;
  /** The First / Second pick is open over the board (setup): no phase, no turn player yet. */
  picking?: boolean;
  /** Draw the invade arrow while a card is dragged over your discard pile (M5h #7). */
  invadeArrow?: boolean;
  /** A custom mat image behind both mats (M5f), or `null` for the default mat. */
  mat?: MatView | null;
  /** The battle log column is folded to a strip (M5f); `onToggleLog` folds or opens it. */
  logCollapsed?: boolean;
  /** The fight-card header (M5h #18), above the log; it collapses with the log. */
  fightCard?: ReactNode;
  onToggleLog?: () => void;
  /** Illegal decks in play (Casual), by player id: one line per failure, shown on that mat. */
  deckWarnings?: Readonly<Record<string, readonly string[]>>;
}) {
  // #298 (Paul, Dec 13: only what's needed to play): under 1200 px wide the battle log and fight
  // card are a drawer, closed until opened (this view's own state, not the Settings toggle); under
  // 900 px the top bar keeps the prompt and phase, and the rest is behind Menu.
  const narrow = useMediaQuery("(max-width: 1199px)");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const collapsed = narrow ? !drawerOpen : logCollapsed;
  const toggleLog = narrow ? () => setDrawerOpen((open) => !open) : onToggleLog;

  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [menu, setMenu] = useState<HandAction[] | null>(null);
  const [previewed, setPreviewed] = useState<string | null>(null);
  const [previewedCard, setPreviewedCard] = useState<Card | null>(null);
  const { view } = model;
  const you = view.players.find(
    (p) => p.id === model.bottom,
  ) as PlayerAreasView;
  const opp = view.players.find((p) => p.id === model.top) as PlayerAreasView;

  // M5f: card movement animations, locked input while they play, and the turn glow.
  const mainRef = useRef<HTMLElement | null>(null);
  const dropRef = useRef<{ instanceId: string; box: Box; at: number } | null>(
    null,
  );
  const [animating, setAnimating] = useState(false);
  const { flights, landed, heldCounts } = useMoveAnimations({
    root: mainRef,
    model,
    step,
    speed: animation,
    drop: dropRef,
    onAnimating: setAnimating,
  });
  // M5h #20: the invasion-win slam follows the moves; input and the game-over modal wait for both.
  const [slamming, setSlamming] = useState(false);
  const report = useRef(onAnimating);
  report.current = onAnimating;
  useLayoutEffect(() => {
    report.current?.(animating || slamming);
  }, [animating, slamming]);
  const turnPlayer = view.players.find((p) => p.id === view.turnPlayer);
  const turnMonster = turnPlayer?.invadingMonsterZone.cards?.at(-1);
  const glow = useGlow(
    turnGlow && turnMonster
      ? glowCycle(view.cards[turnMonster.cardId]?.colors ?? [])
      : null,
  );
  const glowFor = (player: PlayerAreasView) =>
    player.id === view.turnPlayer ? glow : null;
  // M5h #2: both monsters glow all the time in their own colors, under the Turn glow setting.
  const monsterCycle = (player: PlayerAreasView) => {
    const top = player.invadingMonsterZone.cards?.at(-1);
    return turnGlow && top
      ? glowCycle(view.cards[top.cardId]?.colors ?? [])
      : null;
  };
  const youMonsterGlow = useGlow(monsterCycle(you));
  const oppMonsterGlow = useGlow(monsterCycle(opp));
  // M5h #9: the public stack viewer.
  const [stackView, setStackView] = useState<StackKey | null>(null);
  const stackHeading = (stack: StackKey) => {
    const who = name(stack.player);
    const whose = who === "You" ? "Your" : `${who}'s`;
    if (stack.area === "discard")
      return `${whose} discard pile (${view.players.find((p) => p.id === stack.player)?.discard.count ?? 0})`;
    if (stack.area === "monster") return `${whose} monster stack`;
    if (stack.area === "strategy") {
      const placement = view.players.find((p) => p.id === stack.player)
        ?.strategyZones[stack.index - 1]?.cards?.[0];
      const cardName = placement
        ? view.cards[placement.card.cardId]?.name
        : null;
      return `${whose} strategy zone ${stack.index}${cardName ? `: under ${cardName}` : ""}`;
    }
    return `${whose} zone ${stack.zone}`;
  };

  const playable = useMemo(
    () => (locked ? new Set<string>() : playableCards(actions)),
    [actions, locked],
  );
  const lit = useMemo(
    () => new Set([...playable].filter((id) => isLit(id, actions))),
    [actions, playable],
  );
  // A selection only lasts while its card still has actions (instance ids change on every move).
  const active =
    dragging ?? (selected && playable.has(selected) ? selected : null);
  const destinations = useMemo(
    () =>
      active
        ? cardDestinations(actions, active)
        : new Map<DestinationKey, HandAction[]>(),
    [actions, active],
  );

  const cancel = () => {
    setSelected(null);
    setMenu(null);
  };
  const take = (action: Action) => {
    cancel();
    onAction(action);
  };
  const chooseDestination = (key: DestinationKey) => {
    const options = destinations.get(key);
    if (!options?.length) return;
    if (options.length === 1) take(options[0] as Action);
    else setMenu(options);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSelected(null);
      setMenu(null);
      setPreviewed(null);
      setPreviewedCard(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // #780 (Paul, Dec 22): a click anywhere puts a raised hand card back in the hand, except a
  // click that uses it: a lit place it can go, its action menu, or a hand card (which selects or
  // lowers itself). The raised picture lets clicks through, so a click on it lands on what's under.
  useEffect(() => {
    if (!selected) return;
    const onClick = (e: MouseEvent) => {
      const at = e.target instanceof Element ? e.target : null;
      if (
        at?.closest(
          '[data-lit="true"], [data-testid="action-menu"], [data-testid="hand-card"]',
        )
      )
        return;
      setSelected(null);
      setMenu(null);
    };
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, [selected]);

  const sensors = useSensors(
    // A small move starts a drag, so a click still selects.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );
  // M5h #7: the destination the dragged card is over, for the invade arrow.
  const [over, setOver] = useState<string | null>(null);
  const onDragEnd = (event: DragEndEvent) => {
    setOver(null);
    // #357: the tray card dropped on a lit zone of a zone choice answers it.
    if (event.active.id === TRAY_ID) {
      setDragging(null);
      const overId = String(event.over?.id ?? "");
      const choice = overId.startsWith("choice:")
        ? zoneChoice.get(overId.slice("choice:".length))
        : undefined;
      if (choice) onAction(choice);
      return;
    }
    const key = event.over?.id as DestinationKey | undefined;
    // The card settles into its slot from where it was let go (M5f).
    const at = event.active.rect.current.translated;
    if (at) {
      const instanceId = String(event.active.id);
      dropRef.current = {
        instanceId,
        box: { x: at.left, y: at.top, width: at.width, height: at.height },
        at: performance.now(),
      };
    }
    const options = key
      ? cardDestinations(actions, String(event.active.id)).get(key)
      : undefined;
    setDragging(null);
    if (!options?.length) return; // Dropped anywhere else: the card goes back to the hand.
    setSelected(String(event.active.id));
    if (options.length === 1) take(options[0] as Action);
    else setMenu(options);
  };

  const interaction: Interaction = {
    lit: new Set(destinations.keys()),
    chooseDestination,
    preview: (id) => {
      if (!dragging) setPreviewed(id);
    },
    previewCard: setPreviewedCard,
    zoneChoice,
    picked,
    placing,
    highlight,
    act: onAction,
    monsterGlow: { [you.id]: youMonsterGlow, [opp.id]: oppMonsterGlow },
    viewStack: setStackView,
  };
  // The "click to view" tip of the public stack under the pointer (MONSTER_TIP above).
  const [viewTip, setViewTip] = useState<{ tip: string; box: DOMRect } | null>(
    null,
  );
  const showViewTip = (target: EventTarget) => {
    const el =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-view-tip]")
        : null;
    const tip = el?.dataset.viewTip;
    setViewTip(
      el && tip && !dragging ? { tip, box: el.getBoundingClientRect() } : null,
    );
  };
  const draggedCard = dragging
    ? (you.hand.cards ?? []).find((c) => c.instanceId === dragging)
    : undefined;

  return (
    <InteractionContext.Provider value={interaction}>
      <DndContext
        sensors={sensors}
        collisionDetection={collisions}
        onDragStart={(e) => {
          setDragging(String(e.active.id));
          setPreviewed(null);
          setMenu(null);
          setViewTip(null);
        }}
        onDragEnd={onDragEnd}
        onDragOver={(e) => setOver(e.over ? String(e.over.id) : null)}
        onDragCancel={() => {
          setDragging(null);
          setOver(null);
        }}
      >
        <div
          className={styles.layout}
          data-testid="board"
          data-play-board
          data-bottom={model.bottom}
        >
          <aside
            className={styles.leftColumn}
            data-testid="left-column"
            data-menu-open={menuOpen ? "true" : "false"}
          >
            {/* #298: under 900 px wide, what isn't needed for a turn is behind this button. */}
            <button
              type="button"
              className={styles.barMenu}
              data-testid="bar-menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? "Close" : "Menu"}
            </button>
            {/* #478: the title, the player and the account links stay put. */}
            <div className={styles.leftHeader}>{header}</div>
            <section className={styles.panel} data-testid="prompt">
              <div className={styles.panelTitle}>Prompt</div>
              {prompt}
            </section>
            {/* #298 PR 2 (phones): the phase in a few characters; the full tracker is in Menu. */}
            {!picking && (
              <span className={styles.phaseChip} data-testid="phase-chip">
                T{view.turn} ·{" "}
                {stepPhase(view.currentStep).replace(/^./, (c) =>
                  c.toUpperCase(),
                )}{" "}
                {view.currentStep.slice(4)}
              </span>
            )}
            {/* #298 PR 2 (phones): the battle log's button, in Menu (no strip at the right). */}
            {toggleLog && (
              <button
                type="button"
                className={styles.barLog}
                data-testid="bar-log"
                onClick={() => {
                  setMenuOpen(false);
                  toggleLog();
                }}
              >
                Battle log
              </button>
            )}
            <section className={styles.panel} data-testid="phase-tracker">
              <div className={styles.panelTitle}>Phase</div>
              {picking ? (
                // Before the First / Second pick nothing says whose turn it is (6.3.1.4).
                <div className={styles.muted} data-testid="phase-setup">
                  Setup (6.3): deciding who goes first.
                </div>
              ) : (
                <PhaseTracker view={view} name={name} />
              )}
            </section>
            {advisor && (
              <section
                className={`${styles.panel} ${styles.advisorSlot}`}
                data-testid="advisor-slot"
              >
                {advisor}
              </section>
            )}
            <div className={styles.settingsSlot}>{settings}</div>
          </aside>
          <main
            className={styles.main}
            ref={mainRef}
            onMouseOver={(e) => showViewTip(e.target)}
            onMouseLeave={() => setViewTip(null)}
            onClick={() => setViewTip(null)}
          >
            {viewTip && <TipBubble box={viewTip.box} tip={viewTip.tip} />}
            {/* The opponent's hand sits right of their mat, top-aligned with it (bot hand row; #478: on the right). */}
            <div className={styles.oppRow}>
              <div aria-hidden className={styles.oppRowSpacer} />
              <Mat
                model={model}
                player={opp}
                side="opp"
                glow={glowFor(opp)}
                mat={mat}
                warning={deckWarnings[opp.id]}
              />
              <OpponentHand
                player={opp}
                cards={view.cards}
                open={model.openHand}
                badgeCount={heldCounts?.[`${opp.id}|hand`]}
              />
            </div>
            <div className={styles.centerLine} />
            <div className={styles.youMat}>
              {beside && (
                <div className={styles.beside} data-testid="beside-prompt">
                  {beside}
                </div>
              )}
              <Mat
                model={model}
                player={you}
                side="you"
                glow={glowFor(you)}
                mat={mat}
                warning={deckWarnings[you.id]}
                banner={matBanner}
              />
            </div>
            <Hand
              model={model}
              player={you}
              playable={playable}
              lit={lit}
              selected={active}
              locked={locked}
              onSelect={(id) => {
                setMenu(null);
                setSelected((s) => (s === id ? null : id));
              }}
            />
            <CounterArrows
              you={you.id}
              opponent={opp.id}
              turnPlayer={view.turnPlayer}
              glowColor={glow ? GLOW_COLORS[glow] : undefined}
            />
            {invadeArrow &&
              over === "discard" &&
              draggedCard &&
              you.monsterPosition !== null &&
              (destinations.get("discard") ?? []).some(
                (a) => a.type === "invade",
              ) && (
                <InvadeArrow
                  you={you.id}
                  opponent={opp.id}
                  from={you.monsterPosition}
                  icon={view.cards[draggedCard.cardId]?.invadeZones ?? 0}
                />
              )}
            {stackView && (
              <StackViewer
                view={view}
                stack={stackView}
                heading={stackHeading(stackView)}
                onClose={() => setStackView(null)}
              />
            )}
            {menu && (
              <div className={styles.menu} data-testid="action-menu">
                <div className={styles.panelTitle}>Which one?</div>
                {menu.map((action, i) => (
                  <button
                    key={i}
                    type="button"
                    className={styles.choiceButton}
                    data-testid="action-menu-item"
                    onClick={() => take(action)}
                  >
                    {labelOf(action)}
                  </button>
                ))}
                <button
                  type="button"
                  className={styles.button}
                  onClick={cancel}
                >
                  Cancel
                </button>
              </div>
            )}
          </main>
          <aside
            className={
              collapsed ? styles.rightColumnCollapsed : styles.rightColumn
            }
            data-testid="right-column"
            data-collapsed={collapsed ? "true" : "false"}
            data-drawer={narrow && drawerOpen ? "open" : undefined}
          >
            {collapsed ? (
              <button
                type="button"
                className={styles.logToggle}
                data-testid="log-expand"
                title="Show the battle log [L]"
                aria-label="Show the battle log"
                onClick={toggleLog}
              >
                «
              </button>
            ) : (
              log && (
                <>
                  {fightCard}
                  <section
                    className={`${styles.panel} ${styles.logPanel}`}
                    data-testid="log-panel"
                  >
                    <div className={`${styles.panelTitle} ${styles.logTitle}`}>
                      Battle log
                      {toggleLog && (
                        <button
                          type="button"
                          className={styles.logToggle}
                          data-testid="log-collapse"
                          title="Collapse the battle log [L]"
                          aria-label="Collapse the battle log"
                          onClick={toggleLog}
                        >
                          »
                        </button>
                      )}
                    </div>
                    {log}
                  </section>
                </>
              )
            )}
          </aside>
          {/* Flying cards and the input lock sit in one top-level layer (a portal into the app
              wrapper): above every board card, hovered layer and chip, below the preview and
              the modals (M5g fix). */}
          {step !== null && (
            <InvasionSlam
              model={model}
              root={mainRef.current}
              speed={animation}
              waiting={animating}
              onPlaying={setSlamming}
              onImpact={onSlamImpact}
            />
          )}
          {(flights.length > 0 || animating) &&
            createPortal(
              <>
                {animating && (
                  // Input waits while cards move (M5f).
                  <div
                    className={styles.animationLock}
                    data-testid="animation-lock"
                  />
                )}
                {flights.length > 0 && (
                  <FlightLayer
                    flights={flights}
                    speed={animation}
                    cards={view.cards}
                    onLanded={landed}
                  />
                )}
              </>,
              mainRef.current?.closest(".gojisim") ?? document.body,
            )}
          {(previewed || previewedCard) && (
            <Preview
              model={model}
              instanceId={previewed}
              card={previewedCard}
            />
          )}
        </div>
        <DragOverlay dropAnimation={null}>
          {dragging === TRAY_ID && placing ? (
            <div className={`${styles.zoneTrayCard} ${styles.dragOverlay}`}>
              <img
                src={cardImage(placing.id, "thumb")}
                alt=""
                draggable={false}
              />
            </div>
          ) : draggedCard ? (
            <div className={`${styles.handCard} ${styles.dragOverlay}`}>
              <CardFace
                card={draggedCard}
                data={view.cards[draggedCard.cardId]}
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </InteractionContext.Provider>
  );
}
