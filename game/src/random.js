// A small seeded random source (mulberry32) so a world built from one seed always
// grows the same trees, rocks and weather. The game never calls Math.random in
// its simulation, which keeps screenshot scenes reproducible.

export function createRandom(seed) {
  let state = seed >>> 0;
  return {
    /** Next float in [0, 1). */
    next() {
      state |= 0;
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    /** Integer in [min, max]. */
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    /** Float in [min, max). */
    range(min, max) {
      return min + this.next() * (max - min);
    },
    /** One element of `items`. */
    pick(items) {
      return items[Math.floor(this.next() * items.length)];
    },
  };
}
