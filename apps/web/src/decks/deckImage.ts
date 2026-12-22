import type { Card } from "@gojisim/cards";
import { cardImage } from "../game/cardImage";
import { type DeckDraft, rows, slotOrder } from "./deckDraft";

/**
 * #759: a deck as a picture (PNG or JPG), like Decklog's image download, to post in Discord. The
 * name, the date and a small GojiSim mark on top, then the monster deck in one row, then the main
 * deck as one image per print with its count. Drawn in the browser on a canvas; nothing is sent.
 */

export type DeckImageFormat = "png" | "jpg";
type DeckCards = Pick<DeckDraft, "name" | "monsterDeck" | "mainDeck">;

export const IMAGE_WIDTH = 1600;
const MARGIN = 40;
const GAP = 16;
const HEADER = 132;
const LABEL = 64;
/** The cards' printed shape, 63 × 88 mm. */
const CARD_RATIO = 88 / 63;

export interface PlacedCard {
  card: Card;
  /** Copies, shown on a badge; null for the monster deck, which draws every copy. */
  count: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DeckImageLayout {
  width: number;
  height: number;
  labels: { text: string; x: number; y: number }[];
  cards: PlacedCard[];
}

/** Cards a row: fewer and larger for a usual deck, more for a deck of many single copies. */
export const columnsFor = (prints: number): number =>
  prints <= 21 ? 7 : prints <= 32 ? 8 : 10;

/** Where everything goes, in the deck builder's order (`slotOrder`). */
export function deckImageLayout(deck: DeckCards): DeckImageLayout {
  const main = rows(slotOrder(deck.mainDeck));
  const columns = columnsFor(main.length);
  const width = Math.floor(
    (IMAGE_WIDTH - 2 * MARGIN - (columns - 1) * GAP) / columns,
  );
  const height = Math.round(width * CARD_RATIO);
  const labels: DeckImageLayout["labels"] = [];
  const cards: PlacedCard[] = [];
  let y = HEADER;
  const section = (
    text: string,
    entries: readonly { card: Card; count: number | null }[],
  ) => {
    if (entries.length === 0) return;
    labels.push({ text, x: MARGIN, y: y + LABEL / 2 });
    y += LABEL;
    entries.forEach(({ card, count }, i) =>
      cards.push({
        card,
        count,
        x: MARGIN + (i % columns) * (width + GAP),
        y: y + Math.floor(i / columns) * (height + GAP),
        width,
        height,
      }),
    );
    y += Math.ceil(entries.length / columns) * (height + GAP);
  };
  section(
    `Monster deck (${deck.monsterDeck.length})`,
    slotOrder(deck.monsterDeck).map((card) => ({ card, count: null })),
  );
  section(`Main deck (${deck.mainDeck.length})`, main);
  return { width: IMAGE_WIDTH, height: y - GAP + MARGIN, labels, cards };
}

/** `<deck name>.png`, without the characters a file name can't hold. */
export const deckImageName = (name: string, format: DeckImageFormat): string =>
  `${name.replace(/[\\/:*?"<>|]/g, "-").trim() || "deck"}.${format}`;

// Showa Poster's colors, whatever the player's theme: a shared picture always looks the same.
const PAPER = "#f1e6cf";
const INK = "#1a1410";
const RED = "#d7261e";
const LIGHT = "#fbf4e4";
const HEADING = `"Dela Gothic One", "Zen Kaku Gothic New", sans-serif`;
const BODY = `"Zen Kaku Gothic New", system-ui, sans-serif`;

/** The card's picture, or null when there is none (as on CI). */
const loadImage = (src: string): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });

/** `text`, cut with "…" to fit `width` in the context's font. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number) {
  if (ctx.measureText(text).width <= width) return text;
  const chars = [...text];
  while (
    chars.length > 0 &&
    ctx.measureText(`${chars.join("")}…`).width > width
  )
    chars.pop();
  return `${chars.join("")}…`;
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  { card, count, x, y, width, height }: PlacedCard,
  image: HTMLImageElement | null,
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, width * 0.05);
  ctx.clip();
  if (!image) {
    ctx.fillStyle = LIGHT;
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = INK;
    ctx.font = `700 18px ${BODY}`;
    ctx.textAlign = "center";
    ctx.fillText(
      fit(ctx, card.name, width - 16),
      x + width / 2,
      y + height / 2,
    );
  } else if (image.naturalWidth > image.naturalHeight) {
    // A sideways card (strategy cards) turns 90° clockwise to fill the slot, as in the hand.
    ctx.translate(x + width / 2, y + height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(image, -height / 2, -width / 2, height, width);
  } else ctx.drawImage(image, x, y, width, height);
  ctx.restore();
  if (count === null) return;
  // Top right: the name, counter power and invasion icon along the bottom stay readable.
  const r = Math.round(width * 0.17);
  const cx = x + width - r - 4;
  const cy = y + r + 4;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 2 * Math.PI);
  ctx.fillStyle = RED;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = LIGHT;
  ctx.stroke();
  ctx.fillStyle = LIGHT;
  ctx.font = `900 ${Math.round(r * (count > 9 ? 0.85 : 1.1))}px ${BODY}`;
  ctx.textAlign = "center";
  ctx.fillText(`×${count}`, cx, cy + 1);
}

/** The deck's picture as a file. */
export async function deckImage(
  deck: DeckCards,
  format: DeckImageFormat,
  now: Date = new Date(),
): Promise<Blob> {
  const layout = deckImageLayout(deck);
  const name = deck.name.trim() || "New deck";
  const [images] = await Promise.all([
    Promise.all(
      layout.cards.map((c) => loadImage(cardImage(c.card.id, "full"))),
    ),
    // The canvas draws only fonts already loaded. Without them it uses the system font.
    Promise.all([
      document.fonts.load(`56px ${HEADING}`, `${name}GojiSim`),
      document.fonts.load(`700 28px ${BODY}`),
      document.fonts.load(`900 28px ${BODY}`, "×0123456789"),
    ]).catch(() => undefined),
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.imageSmoothingQuality = "high";
  ctx.textBaseline = "middle";
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, layout.width, layout.height);

  const bar = HEADER - 16;
  ctx.fillStyle = RED;
  ctx.fillRect(0, 0, layout.width, bar);
  ctx.fillStyle = INK;
  ctx.fillRect(0, bar, layout.width, 6);
  ctx.fillStyle = LIGHT;
  ctx.textAlign = "right";
  ctx.font = `32px ${HEADING}`;
  ctx.fillText("GojiSim", layout.width - MARGIN, bar / 2 - 18);
  ctx.font = `700 24px ${BODY}`;
  const date = now.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  ctx.fillText(date, layout.width - MARGIN, bar / 2 + 22);
  ctx.textAlign = "left";
  ctx.font = `56px ${HEADING}`;
  ctx.fillText(
    fit(ctx, name, layout.width - 2 * MARGIN - 220),
    MARGIN,
    bar / 2,
  );

  ctx.fillStyle = INK;
  ctx.font = `700 28px ${BODY}`;
  for (const { text, x, y } of layout.labels) ctx.fillText(text, x, y);
  layout.cards.forEach((c, i) => drawCard(ctx, c, images[i] ?? null));

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("no image"))),
      format === "png" ? "image/png" : "image/jpeg",
      0.9,
    ),
  );
}
