import "./theme.css";
import { useEffect, useState } from "react";
import { fetchMe } from "./account";
import styles from "./Menu.module.css";
import { useSettings } from "./play/settings";
import { shouldOfferTutorial } from "./tutorialOffer";
import { PlayerBadge } from "./PlayerBadge";
import { ThemeHeader } from "./ThemeHeader";
import { WhatsNew } from "./WhatsNew";

/**
 * The `/` menu (M5a): Play vs bot, Play online (M9b, head to head; hotseat was removed in M5h),
 * the Deckbuilder, Debug and What's new (#134). #624: Learn to play (the tutorial) for everyone,
 * and a one-time offer of it per account.
 */
export function App() {
  // #235: the players page link, for admins only (`/api/me` says so).
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    void fetchMe().then((me) => setAdmin(me?.admin === true));
  }, []);
  // #624: the one-time tutorial offer; either answer marks it shown (it follows the account).
  const [, changeSettings] = useSettings();
  const [offer, setOffer] = useState(false);
  useEffect(() => {
    let live = true;
    void shouldOfferTutorial().then((yes) => live && setOffer(yes));
    return () => {
      live = false;
    };
  }, []);
  const answerOffer = () => {
    setOffer(false);
    changeSettings({ tutorialOffered: true });
  };
  return (
    <div className="gojisim">
      <ThemeHeader />
      <main className={styles.menu}>
        <h1 className={styles.title}>GojiSim</h1>
        <PlayerBadge className={styles.player} />
        {offer && (
          <section className={styles.offer} data-testid="tutorial-offer">
            <p>New to the game? A short guided game teaches you the rules.</p>
            <a
              className={styles.item}
              href="/tutorial"
              onClick={answerOffer}
              data-testid="tutorial-offer-yes"
            >
              Learn to play
            </a>
            <button
              type="button"
              className={styles.offerNo}
              onClick={answerOffer}
              data-testid="tutorial-offer-no"
            >
              Not now
            </button>
          </section>
        )}
        <a
          className={styles.item}
          href="/play?mode=bot"
          data-testid="menu-play-bot"
        >
          Play vs bot
        </a>
        <a
          className={styles.item}
          href="/online"
          data-testid="menu-play-online"
        >
          Play online
        </a>
        <a className={styles.item} href="/tutorial" data-testid="menu-tutorial">
          Learn to play
        </a>
        <a className={styles.item} href="/decks" data-testid="menu-decks">
          Deckbuilder
        </a>
        <a className={styles.item} href="/results" data-testid="menu-results">
          Bot results
        </a>
        {admin && (
          <a
            className={styles.item}
            href="/admin/players"
            data-testid="menu-admin-players"
          >
            Players (admin)
          </a>
        )}
        <a className={styles.debug} href="/debug" data-testid="menu-debug">
          Debug
        </a>
        <WhatsNew className={styles.whatsNew} />
      </main>
    </div>
  );
}
