import type { TouchEvent } from "react";

/** #298: how long a press must last to count as a long press (shows a preview). */
export const LONG_PRESS_MS = 450;

/** A press in progress, kept per element so a re-render during the press doesn't lose it. */
const presses = new WeakMap<
  EventTarget,
  { timer: ReturnType<typeof setTimeout> | null; fired: boolean }
>();

/**
 * #298 (tablets): touch screens have no hover, so a long press stands in for it. Holding a finger
 * on the element for LONG_PRESS_MS calls `start` (a card preview opens); lifting it, sliding away
 * or the browser cancelling calls `end`. A short tap is left alone, so it still selects or plays
 * the card. After a long press, the touch that ends it doesn't also click.
 */
export function longPress(start: () => void, end: () => void) {
  const stop = (e: TouchEvent) => {
    const press = presses.get(e.currentTarget);
    if (!press) return;
    if (press.timer) clearTimeout(press.timer);
    presses.delete(e.currentTarget);
    if (press.fired) {
      // The long press was the gesture: no click after it.
      if (e.cancelable) e.preventDefault();
      end();
    }
  };
  return {
    onTouchStart: (e: TouchEvent) => {
      const target = e.currentTarget;
      const old = presses.get(target);
      if (old?.timer) clearTimeout(old.timer);
      const press: {
        timer: ReturnType<typeof setTimeout> | null;
        fired: boolean;
      } = { timer: null, fired: false };
      press.timer = setTimeout(() => {
        press.fired = true;
        press.timer = null;
        start();
      }, LONG_PRESS_MS);
      presses.set(target, press);
    },
    onTouchEnd: stop,
    onTouchMove: stop,
    onTouchCancel: stop,
    // iOS opens its own menu on a long press otherwise.
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  };
}
