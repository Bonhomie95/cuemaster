/** A published server catalog can precede store approval in a region.
 * Only display items with a price returned by the device's storefront. */
export function listedProducts<T extends { id: string }>(
  catalog: readonly T[],
  listed: readonly { id: string; displayPrice?: string | null }[],
) {
  const prices = new Map(listed.map((p) => [p.id, p.displayPrice]));
  return catalog.flatMap((item) => {
    const price = prices.get(item.id);
    return price?.trim() ? [{ ...item, price }] : [];
  });
}
