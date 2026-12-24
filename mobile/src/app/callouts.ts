/** Words called out over the table. `stamp` is when it happened (0: never), so the same words can
 * show again and an old event stays quiet; without one, they show whenever they change. */
export type Callout = { text: string; stamp?: number };

/** Indexes of the call-outs that have just come up, in the order given. Remembers them in `seen`. */
export function newCallouts(items: Callout[], seen: string[], now: number) {
  const due: number[] = [];
  items.forEach(({ text, stamp }, i) => {
    const key = `${stamp ?? ""}|${text}`;
    if (key === seen[i]) return;
    seen[i] = key;
    if (text && (stamp === undefined || now - stamp < 1500)) due.push(i);
  });
  return due;
}
