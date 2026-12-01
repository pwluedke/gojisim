import { defineSwitch } from "./define";

/** #506: 1 (the default) argues against a push with no purpose this turn with a 0.35 bias (option B, not a prune); 0 off. */
export default defineSwitch({
  name: "wranglerPushPurpose",
  default: 1,
  group: "wrangler",
  option: "pushPurpose",
  what: "The Wrangler plan's push purpose: a push (Godzilla Landing EBP01-030, The Slithering Disaster EBP04-078, or playing Godzilla (2004) EBP01-008, whose enter advances the opponent's monster) is made only when, after it, you have or can still get enough counter power to counter the opponent's monster this turn (when you don't have it yet), an invasion wins this turn, or their monster is rank III so this turn's counter puts them onto their rank IV. Any other push is left out, while another move is left. This needs version 2 of the Wrangler plan (`wranglerPlan` set to 2).",
  from: "#506",
  status: "built",
});
