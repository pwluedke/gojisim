import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { AdminPlayers } from "./AdminPlayers";
import { App } from "./App";
import { History } from "./History";
import { ResultsPage } from "./ResultsPage";
// The theme's variables apply to every page, `/debug` included (M5g).
import "./theme.css";
import "./fonts";
import { detectCardBackImage } from "./game/officialArt";
import { activityGamePath, inActivity, startInFrame } from "./activity/frame";

// The debug viewer and the board pull in the whole card database; load them only on their routes.
const DebugViewer = lazy(() =>
  import("./debug/DebugViewer").then((m) => ({ default: m.DebugViewer })),
);
const PlayScreen = lazy(() =>
  import("./play/PlayScreen").then((m) => ({ default: m.PlayScreen })),
);
// M9b: Play online (create, join and play a head to head game) shares the board's bundle.
const OnlineScreen = lazy(() =>
  import("./online/OnlineScreen").then((m) => ({ default: m.OnlineScreen })),
);
// #624: the new-player tutorial (its own bundle, with the board's).
const TutorialScreen = lazy(() =>
  import("./tutorial/TutorialScreen").then((m) => ({
    default: m.TutorialScreen,
  })),
);
const Deckbuilder = lazy(() =>
  import("./decks/Deckbuilder").then((m) => ({ default: m.Deckbuilder })),
);

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing #root element");
}

// The official card back, when its image was made (public/cards/back-thumb.webp).
detectCardBackImage();
function render(target: HTMLElement, path: string): void {
  // The menu and the board fill the window; /debug keeps the browser's default page margin.
  if (!path.startsWith("/debug")) document.body.classList.add("gojisim-body");
  createRoot(target).render(
    <StrictMode>
      {path.startsWith("/debug") ? (
        <Suspense fallback={<p>Loading debug viewer…</p>}>
          <DebugViewer />
        </Suspense>
      ) : path.startsWith("/decks") ? (
        <Suspense fallback={<p>Loading the cards…</p>}>
          <Deckbuilder />
        </Suspense>
      ) : path.startsWith("/admin/players") ? (
        <AdminPlayers />
      ) : path.startsWith("/results") ? (
        <ResultsPage />
      ) : path.startsWith("/history") ? (
        <History />
      ) : path.startsWith("/online") ? (
        <Suspense fallback={<p>Loading…</p>}>
          <OnlineScreen />
        </Suspense>
      ) : path.startsWith("/tutorial") ? (
        <Suspense fallback={<p>Loading…</p>}>
          <TutorialScreen />
        </Suspense>
      ) : path.startsWith("/play") ? (
        <Suspense fallback={<p>Loading…</p>}>
          <PlayScreen />
        </Suspense>
      ) : (
        <App />
      )}
    </StrictMode>,
  );
}

if (inActivity()) {
  // #601: inside a Discord Activity: sign in through Discord, then Play online. The private card
  // set stays out of the Activity for now (Paul, Dec 10).
  document.body.classList.add("gojisim-body", "gojisim-activity");
  root.textContent = "Signing in through Discord…";
  void startInFrame(root).then(async (started) => {
    if (!started) return;
    // #601 PR 3: straight into the player's challenge game when there is one.
    // A later page load inside the frame (Play online moving to a game) stays where it is.
    const target = new URLSearchParams(window.location.search).has("frame_id")
      ? await activityGamePath()
      : window.location.pathname;
    window.history.replaceState(null, "", target);
    root.textContent = "";
    render(root, target);
  });
} else {
  // The private card set, for the accounts that have one (`privateSet.ts`); a 404 for the rest.
  // Loaded on its own, so the card database stays out of the first page's bundle.
  void import("./game/privateSet").then((m) => m.startPrivateSet());
  render(root, window.location.pathname);
}
