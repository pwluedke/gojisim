import { fetchMe } from "./account";
import { type AccountApi, accountApi } from "./game/accountSync";
import { loadSettings } from "./play/settings";

/**
 * #624: whether the menu offers the tutorial: once per account, to a signed-in player whose
 * account (and this browser) hasn't been offered it yet. Signed out, or without accounts, never:
 * the "Learn to play" button is there for everyone. The account's copy is read before deciding,
 * so a player answered on another browser isn't asked again on this one.
 */
export async function shouldOfferTutorial(
  api: Pick<AccountApi, "settings"> = accountApi(),
  me: () => Promise<{ id: string } | null> = fetchMe,
  local: () => { tutorialOffered: boolean } = loadSettings,
): Promise<boolean> {
  if (local().tutorialOffered) return false;
  if (!(await me())) return false;
  const remote = await api.settings();
  // The settings answer failed: don't ask (it would ask again after every failed read).
  if (!remote) return false;
  return remote.settings?.["tutorialOffered"] !== true;
}
