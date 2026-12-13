import { type Card, getCardAbilities } from "@gojisim/cards";
import type { CardChange, CardInstance } from "@gojisim/engine";
import type { ReactNode } from "react";
import { printedText } from "../game/printed";
import styles from "./Board.module.css";
import { useInteraction } from "./interaction";
import { cardImage } from "../game/cardImage";
import { longPress } from "./longPress";

export function CardBack({
  testId = "card-back",
  small = false,
}: {
  testId?: string;
  /** The opponent's hand: half the card size. */
  small?: boolean;
}) {
  // No hover handler: a hidden card never opens the preview.
  return (
    <div
      className={small ? styles.cardBackSmall : styles.cardBack}
      data-testid={testId}
    />
  );
}

/**
 * One card: the full printed card image (the 300 px thumb) at the board's one card size
 * (`--card-w` by `--card-h`, M5b fix). Nothing is written under or over it except overlay chips:
 * printed counter power for a battle card on the mat, printed threat for the invading monster
 * (#245: every addition is a change tag at the top), "×N" for a stack, and a manual badge. Hovering it opens
 * the preview panel, where the card is read large.
 *
 * M5d: every change in force on the card (`cardChanges`: Burst, stat modifiers, statuses, how it
 * was played) is a chip in one badge area; hovering the badge lists them in full.
 */
export function CardFace({
  card,
  data,
  counterPower,
  threat,
  stack = 1,
  small = false,
  changes = [],
  extra = null,
  rotate = false,
  landscape = false,
}: {
  card: CardInstance;
  data: Card | undefined;
  /** Counter power with effects (10.8.1): shows the counter power chip. */
  counterPower?: number | undefined;
  /** The invading monster's threat: shows the threat chip. */
  threat?: number | undefined;
  /** Cards in the stack this card tops: shows "×N" above 1. */
  stack?: number;
  /** A revealed card in the opponent's hand: half size, like the card backs there. */
  small?: boolean;
  /** Changes in force on the card (M5d), from `BoardModel.changes`. */
  changes?: readonly CardChange[] | undefined;
  /** More overlays (M5d): the strategy card's turn mark. */
  extra?: ReactNode;
  /**
   * Turn a landscape strategy card 90° clockwise to fill the portrait slot (M5e): in the hand and
   * on top of the discard pile. Strategy zones, modals and the preview keep it horizontal.
   */
  rotate?: boolean;
  /** A strategy card in its landscape strategy zone slot (M5f): drawn landscape, whole. */
  landscape?: boolean;
}) {
  const { preview } = useInteraction();
  if (!data) return <CardBack small={small} />;
  const manual = getCardAbilities(data.deckCardNumber).status === "manual";
  const rotated = rotate && data.type === "Strategy";
  return (
    <div
      className={`${small ? styles.cardSmall : landscape ? styles.cardLandscape : styles.card}${rotated ? ` ${styles.rotated}` : ""}`}
      data-testid="card"
      data-rotated={rotated ? "true" : undefined}
      data-owner={card.owner}
      data-instance-id={card.instanceId}
      data-card-id={data.id}
      data-stack={stack > 1 ? stack : undefined}
      data-token={data.traits.includes("Token") ? "true" : undefined}
      title={`${data.name} [${data.cardNumber}]`}
      onMouseEnter={() => preview(card.instanceId)}
      onMouseLeave={() => preview(null)}
      // #298: a long press opens the preview on a touch screen.
      {...longPress(
        () => preview(card.instanceId),
        () => preview(null),
      )}
    >
      {/* Shown only when the image is missing (as on CI, where `pnpm images` hasn't run). */}
      <div className={styles.cardFallback}>{data.name}</div>
      <img
        className={styles.cardImage}
        src={cardImage(data.id, "thumb")}
        alt={data.name}
        draggable={false}
        onError={(e) => {
          e.currentTarget.style.visibility = "hidden";
        }}
      />
      {manual && (
        <span className={styles.manualBadge} title="Ability not coded yet">
          M
        </span>
      )}
      {stack > 1 && (
        <span className={styles.stackBadge} data-testid="stack-badge">
          ×{stack}
        </span>
      )}
      <CardChips
        data={data}
        counterPower={counterPower}
        threat={threat}
        changes={changes}
        extra={extra}
      />
    </div>
  );
}

/**
 * A card's overlay chips (shared by the board and the choice modal, M5h #19): the printed counter
 * power, the change badge, extra marks and the printed threat. #245 (Paul, Nov 12): the numbers at
 * the bottom are the printed ones and never change; every addition is a change tag ("CP +3000",
 * "Threat +10000", rage included). `counterPower` and `threat` say which chip the card shows.
 */
export function CardChips({
  data,
  counterPower,
  threat,
  changes = [],
  extra = null,
}: {
  data: Card;
  counterPower?: number | undefined;
  threat?: number | undefined;
  changes?: readonly CardChange[] | undefined;
  extra?: ReactNode;
}) {
  const printed = data.counterOrThreat;
  return (
    <>
      {counterPower !== undefined && printed !== null && (
        <span className={styles.chip} data-testid="counter-power-chip">
          {printedText(printed)}
        </span>
      )}
      {changes.length > 0 && (
        <div className={styles.changes} data-testid="change-badge">
          {changes.map((change) => (
            <span
              key={`${change.kind}-${change.label}`}
              className={styles.changeChip}
              data-testid="change-chip"
              data-kind={change.kind}
            >
              {change.label}
            </span>
          ))}
          <div className={styles.changeList} data-testid="change-list">
            {changes.map((change) => (
              <div key={`${change.kind}-${change.label}`}>{change.detail}</div>
            ))}
          </div>
        </div>
      )}
      {extra}
      {threat !== undefined && printed !== null && (
        <span className={styles.chip} data-testid="threat-chip">
          Threat {printedText(printed)}
        </span>
      )}
    </>
  );
}
