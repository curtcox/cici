/** The middle of the values that are known, or null when none is. */
export function median(values) {
  const v = values.filter(x => x != null).sort((a, b) => a - b);
  return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : null;
}
