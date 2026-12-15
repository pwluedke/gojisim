import { useEffect, useRef, useState } from "react";
import { fetchMe } from "../account";
import { type AccountApi, accountApi } from "../game/accountSync";

/** Card movement animation speed (M5f). */
export type AnimationSpeed = "off" | "normal" | "fast";

/** The theme (M5g): one variable set each in `theme.css`. Showa Poster is the default. */
export type Theme = "showa" | "dark" | "grey" | "light";

export const THEMES: readonly Theme[] = ["showa", "dark", "grey", "light"];

/** Each theme's name in Settings. */
export const THEME_NAMES: Record<Theme, string> = {
  showa: "Showa Poster",
  dark: "Dark",
  grey: "Grey",
  light: "Light",
};

/**
 * `/play` settings (M5c, M5d, M5f), saved in this browser under `gojisim.settings`. Storage
 * can be missing or blocked, so every read and write is guarded and the defaults always work.
 */
export interface Settings {
  /** Bot delay per action, 0 to 3,000 ms (M5d). */
  botDelay: number;
  /** Show rule numbers in the battle log (M5d, default off). */
  showRules: boolean;
  /** H opens the expanded hand (M5d, default on). */
  expandedHand: boolean;
  /** Card movement and destroy animations (M5f, default normal). */
  animation: AnimationSpeed;
  /** The turn player's mat border glows in their monster's colors (M5f, default on). */
  turnGlow: boolean;
  /** The battle log column is folded to a thin strip (M5f, button or L; default open). */
  logCollapsed: boolean;
  /** The combo modal when a combo succeeds (M5g, default on); the log line always shows. */
  comboCallouts: boolean;
  /** Theme (M5g; default Showa Poster). `index.html` applies it before the first paint. */
  theme: Theme;
  /** "Undone: ..." lines in the battle log (M5h #10, default off). */
  showUndone: boolean;
  /** The invade arrow while a card is dragged over your discard pile (M5h #7, default on). */
  invadeArrow: boolean;
  /**
   * Bot announcements: one plain-English line per bot action in a banner over the board, replacing
   * the move toast, with the bot waiting on it (default off: the toast, decision 221).
   */
  announceBotPlays: boolean;
  /** The announcement pace slider: 0 to 4 are 1.5 / 2.5 / 3.5 / 5 / 7 s, 5 is Confirm (default 2). */
  announcePace: number;
  /** Finished games (and Bad Bot! reports) are uploaded to the server (M13b, default on). */
  shareGames: boolean;
  /** The Test Site panel's "Test settings" part is open (M13b, default closed). */
  testSettingsOpen: boolean;
  /** The "Which button?" help is open (M13b, default closed). */
  whichButtonOpen: boolean;
  /** The name last typed in the Bad Bot! or Report bug popup, pre-filled next time (M13b). */
  reporterName: string;
  /** Sound effects (default on; M mutes and unmutes). */
  sound: boolean;
  /** Sound volume, 0 to 100 (default 50). */
  volume: number;
  /** New games skip the First / Second pick; the seed's random draw picks the first player (default off). */
  skipFirstPick: boolean;
  /**
   * #174: hovering a card opens the large preview in the right column (default on). Off, no
   * hover opens it (hand, board, battle log, modals); the raised hand card stays.
   */
  hoverPreview: boolean;
  /**
   * #355: playing a card to a zone, a discard (invasion, rage, cost) and a strategy wait for
   * Confirm or Cancel before the move is sent (default off).
   */
  confirmMoves: boolean;
  /**
   * #624: the menu's one-time "Learn to play" offer has been shown (answered either way). Kept
   * with the settings so it follows the account (#152) and shows once per account.
   */
  tutorialOffered: boolean;
  /**
   * #478 (Paul, Nov 18: testers only): a panel shows the bot's latest decision, with its Why, the
   * alternatives and the rules that fired (default off; shown in Test settings).
   */
  showBotThinking: boolean;
  /**
   * #664 (Paul, Dec 14): in a Goldfish game, the other player's hand is hidden and a pass screen
   * covers the board whenever the player to decide changes, for two people sharing one device
   * (default off: one person sees both hands).
   */
  goldfishCover: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  botDelay: 600,
  showRules: false,
  expandedHand: true,
  animation: "normal",
  turnGlow: true,
  logCollapsed: false,
  comboCallouts: true,
  theme: "showa",
  showUndone: false,
  invadeArrow: true,
  announceBotPlays: false,
  announcePace: 2,
  shareGames: true,
  testSettingsOpen: false,
  whichButtonOpen: false,
  reporterName: "",
  sound: true,
  volume: 50,
  skipFirstPick: false,
  hoverPreview: true,
  confirmMoves: false,
  tutorialOffered: false,
  showBotThinking: false,
  goldfishCover: false,
};

/** Applies a theme to the page (`:root[data-theme]`, see `theme.css`). */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset["theme"] = THEMES.includes(theme)
    ? theme
    : "showa";
}

const STORAGE_KEY = "gojisim.settings";

/** Settings from stored JSON: only known keys, over the defaults. */
export function settingsFrom(saved: Record<string, unknown>): Settings {
  // Only known keys: removed settings (M5h: `hotseatCover`, `confirmPass`) drop quietly and
  // are gone after the next save.
  const known = Object.fromEntries(
    Object.entries(saved).filter(([key]) => key in DEFAULT_SETTINGS),
  ) as Partial<Settings>;
  return { ...DEFAULT_SETTINGS, ...known };
}

export function loadSettings(): Settings {
  try {
    const text = window.localStorage.getItem(STORAGE_KEY);
    return settingsFrom(
      text ? (JSON.parse(text) as Record<string, unknown>) : {},
    );
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** #152: when this browser last changed its settings (ISO), for the newest-wins rule. */
const EDITED_KEY = "gojisim.settings.updatedAt";

function readEditedAt(): string | null {
  try {
    return window.localStorage.getItem(EDITED_KEY);
  } catch {
    return null;
  }
}

function writeEditedAt(at: string): void {
  try {
    window.localStorage.setItem(EDITED_KEY, at);
  } catch {
    // Blocked storage: the account's copy then wins at the next sign-in.
  }
}

/**
 * #152: which copy of the settings wins at sign-in: the account's, unless this browser changed
 * its own later (or the account has none yet, when this browser's become the account's).
 */
export function settingsWinner(
  remote: {
    settings: Record<string, unknown> | null;
    updatedAt: string | null;
  },
  localEditedAt: string | null,
): "account" | "browser" {
  if (!remote.settings || !remote.updatedAt) return "browser";
  if (localEditedAt && Date.parse(localEditedAt) > Date.parse(remote.updatedAt))
    return "browser";
  return "account";
}

/** How long a settings change waits before it goes to the account (a slider sends many). */
export const SETTINGS_SYNC_MS = 800;

function saveSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage blocked or full: the setting still holds for this page view.
  }
}

/**
 * The settings, saved in this browser. #152: signed in with Discord, they follow the player: at
 * sign-in the account's copy wins (`settingsWinner`), and each change goes to the account too.
 */
export function useSettings(
  api: AccountApi = accountApi(),
  me: () => Promise<{ id: string } | null> = fetchMe,
): [Settings, (change: Partial<Settings>) => void] {
  const [settings, setSettings] = useState(loadSettings);
  const apiRef = useRef(api);
  const signedIn = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(settings);
  latest.current = settings;

  useEffect(() => {
    let live = true;
    void (async () => {
      if (!(await me())) return;
      const remote = await apiRef.current.settings();
      if (!live || !remote) return;
      signedIn.current = true;
      if (
        settingsWinner(remote, readEditedAt()) === "account" &&
        remote.settings
      ) {
        const next = settingsFrom(remote.settings);
        applyTheme(next.theme);
        saveSettings(next);
        writeEditedAt(remote.updatedAt ?? new Date().toISOString());
        setSettings(next);
      } else {
        const at = readEditedAt() ?? new Date().toISOString();
        void apiRef.current.putSettings({ ...latest.current }, at);
      }
    })();
    return () => {
      live = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [me]);

  const update = (change: Partial<Settings>) => {
    if (change.theme) applyTheme(change.theme);
    const at = new Date().toISOString();
    writeEditedAt(at);
    setSettings((current) => {
      const next = { ...current, ...change };
      saveSettings(next);
      return next;
    });
    if (signedIn.current) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        void apiRef.current.putSettings({ ...latest.current }, at);
      }, SETTINGS_SYNC_MS);
    }
  };
  return [settings, update];
}
