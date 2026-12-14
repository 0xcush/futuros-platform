/** Pre-box review of arm D's empty-ids list.
 *  An empty packet entry makes D degenerate to C for that item. */
export function reviewEmptyPacket(
  empty: readonly string[],
  scoredIds: ReadonlySet<string>,
): { empty: string[]; scoredEmpty: string[] } {
  const scoredEmpty = empty.filter((id) => scoredIds.has(id));
  return { empty: [...empty], scoredEmpty };
}

export function assertPacketReady(review: { scoredEmpty: string[] }): void {
  if (review.scoredEmpty.length) {
    throw new Error(
      `arm-D packet empty for scored items: ${review.scoredEmpty.join(", ")} — those rows would silently become arm C`,
    );
  }
}
