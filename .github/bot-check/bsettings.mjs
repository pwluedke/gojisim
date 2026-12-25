// Dec 25 (#835's check): `b_settings`, the opponent seat's (seat b's) switch settings for every
// arm, e.g. `noLandingPay=0`. Empty: seat b plays the defaults, as before. Only `name=number`
// pairs, comma-separated, are accepted, so no deck list or other private data can come in
// through it (it's printed in the check's post).
const PAIR = /^[A-Za-z][A-Za-z0-9]*=-?\d+(\.\d+)?$/;

/** The workflow's `b_settings` (`BOT_CHECK_B_SETTINGS`), checked; "" when empty. */
export function bSettings(raw = process.env.BOT_CHECK_B_SETTINGS ?? "") {
  const text = raw.trim();
  if (!text) return "";
  const pairs = text.split(",").map((s) => s.trim());
  if (text.length > 300 || !pairs.every((p) => PAIR.test(p)))
    throw new Error(
      "b_settings takes only comma-separated name=number pairs (e.g. noLandingPay=0)",
    );
  return pairs.join(",");
}
