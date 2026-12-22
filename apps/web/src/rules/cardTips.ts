/**
 * The rules panel's "Card tips" (#740, Paul's R-93): one entry per card. Testers write the text;
 * each tip is checked line by line against Comprehensive Rules v1.2 before it goes in here.
 */
export interface CardTips {
  card: string;
  /** One paragraph each; empty until a tester's text arrives. */
  tips: readonly string[];
}

export const CARD_TIPS: readonly CardTips[] = [
  { card: "Godzilla Landing", tips: [] },
];

export const TIPS_PLACEHOLDER = "Tips coming from testers.";
