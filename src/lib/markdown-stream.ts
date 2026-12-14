/**
 * Half-arrived markdown, made presentable while it streams.
 *
 * The inline renderer only matches *complete* `**…**` pairs, so an opener that
 * has arrived without its closer sits on screen as literal asterisks. Answers
 * open with a bold lede, which put a raw `**Solo dos países…` on the first line
 * of practically every answer for the second or so before the closer landed.
 *
 * Closing the dangling pair renders the text bold as it arrives; once the real
 * closer streams in, the count is even again and this is a no-op. Only the
 * paragraph still being written is considered — an earlier, complete paragraph
 * must not make the live tail look balanced.
 */
export function closeDanglingBold(source: string): string {
  const cut = source.lastIndexOf("\n\n");
  const tail = cut === -1 ? source : source.slice(cut + 2);
  const markers = tail.match(/\*\*/g)?.length ?? 0;
  return markers % 2 === 1 ? `${source}**` : source;
}
