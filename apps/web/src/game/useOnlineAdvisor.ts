import { botInputFromView, type Decklist } from "@gojisim/bot";
import type { Action, PlayerView } from "@gojisim/engine";
import { useEffect, useRef, useState } from "react";
import type { BotRequest, BotResponse } from "./bots";
import { ADVISOR_LEVEL, type Advice } from "./useAdvisor";
import type { PlayerId } from "./session";

/**
 * #478 phase 4 (Paul, Nov 18): the Advisor in a casual game against a person, in the advised
 * player's own browser worker. It sees only what the seat sees: the server's view of this seat
 * (their hand, the board, the public zones), the legal moves the server sent, and their own deck's
 * contents, never its order (`botInputFromView`). Nothing is played for the player.
 */
export function useOnlineAdvisor({
  enabled,
  gameId,
  view,
  legal,
  seq,
  deck,
}: {
  /** Both agreed, this player turned theirs on, and the game is on. */
  enabled: boolean;
  gameId: string;
  view: PlayerView | null;
  legal: readonly Action[];
  /** The number of actions so far: advice is for this decision only. */
  seq: number;
  /** The player's own deck, from the server once they turned the Advisor on. */
  deck: Decklist | null;
}): { advice: Advice | null; thinking: boolean } {
  const workerRef = useRef<Worker | null>(null);
  const latest = useRef<number | null>(null);
  const nextId = useRef(1);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const worker = new Worker(new URL("./botWorker.ts", import.meta.url), {
      type: "module",
    });
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
      latest.current = null;
      setThinking(false);
    };
  }, [enabled]);

  // Only a decision of this player's: the server sends legal moves for this seat only.
  const mine = legal.some((a) => a.type !== "concede");
  useEffect(() => {
    const worker = workerRef.current;
    if (!enabled || !worker || !view || !deck || !mine || view.result) return;
    if (advice?.actionIndex === seq) return;
    const id = nextId.current++;
    latest.current = id;
    const player = view.viewer as PlayerId;
    const turn = view.turn;
    worker.onmessage = (event: MessageEvent<BotResponse>) => {
      const reply = event.data;
      if (latest.current !== reply.id) return;
      setThinking(false);
      if ("action" in reply && reply.trace)
        setAdvice({
          actionIndex: seq,
          player,
          turn,
          trace: reply.trace,
          plan: reply.plan ?? [],
          ...(reply.story ? { story: reply.story } : {}),
        });
    };
    const { rng: _rng, ...input } = botInputFromView(
      view,
      legal,
      deck,
      () => 0,
      { difficulty: ADVISOR_LEVEL },
    );
    const request: BotRequest = {
      id,
      input,
      seed: `${gameId}-advice-${seq}`,
      difficulty: ADVISOR_LEVEL,
      trace: true,
    };
    setThinking(true);
    worker.postMessage(request);
  }, [enabled, view, legal, seq, deck, mine, gameId, advice?.actionIndex]);

  const current = advice?.actionIndex === seq ? advice : null;
  return {
    advice: enabled ? current : null,
    thinking: enabled && thinking,
  };
}
