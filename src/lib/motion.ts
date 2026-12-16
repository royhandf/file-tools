import { flushSync } from 'svelte';
import { prefersReducedMotion } from 'svelte/motion';

// Keep navigation synchronous in browsers without snapshot transitions.
let active: ViewTransition | undefined;
export function navigate(change: () => void) {
  active?.skipTransition();
  if (!document.startViewTransition || prefersReducedMotion.current) {
    change();
    return;
  }
  const transition = document.startViewTransition(() => { flushSync(change); });
  active = transition;
  transition.finished.finally(() => {
    if (transition === active) active = undefined;
  });
}
