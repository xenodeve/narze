/**
 * Requests for one thing whose answers may cross (#210): an answer counts unless one that was asked for later
 * already did. A change made here counts too, so that nothing read before it can undo it on the screen.
 */
export function newest() {
  let asked = 0;
  let counted = 0;
  return {
    ask: () => ++asked,
    counts(ask: number): boolean {
      if (ask < counted) return false;
      counted = ask;
      return true;
    },
  };
}
