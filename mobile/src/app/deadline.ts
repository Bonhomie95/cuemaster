/** One callback per deadline. Recheck the wall clock on wake because native
 * timers can pause while the app is backgrounded. */
export function scheduleDeadline(at: number, fire: () => void) {
  let done = false;
  let timer: ReturnType<typeof setTimeout>;
  const check = () => {
    if (done) return;
    clearTimeout(timer);
    const remaining = at - Date.now();
    if (remaining > 0) {
      timer = setTimeout(check, Math.min(remaining, 2_000_000_000));
      return;
    }
    done = true;
    fire();
  };
  if (Number.isFinite(at)) check();
  else done = true;
  return {
    check,
    cancel: () => {
      done = true;
      clearTimeout(timer);
    },
  };
}
