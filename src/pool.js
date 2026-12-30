/** Does `work` on every item, `width` at a time, in order of starting. */
export async function pool(items, width, work) {
  const queue = [...items.entries()], out = [];
  await Promise.all(Array.from({ length: Math.min(width, queue.length) }, async () => {
    for (let next; (next = queue.shift());) out[next[0]] = await work(next[1]);
  }));
  return out;
}
