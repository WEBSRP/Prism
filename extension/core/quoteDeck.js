// Rebuild any round from a small saved cursor, including across a restart.
// The first Fisher-Yates draw determines the final slot in the previous round.
function generator(seed, round) {
  let state = (seed + Math.imul(round, 0x9e3779b9)) >>> 0;
  return size => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state * size / 0x100000000);
  };
}

export function shuffle(rows, seed, round) {
  const deck = rows.slice();
  const pick = generator(seed, deck.length > 2 ? round : 0);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  // Keep the last slot unchanged so Previous can reconstruct the same boundary.
  if (deck.length > 2 && deck[0] === rows[generator(seed, round - 1)(deck.length)])
    [deck[0], deck[1]] = [deck[1], deck[0]];
  return deck;
}

export function advance(cursor, length, step) {
  if (length < 2) return cursor;
  const next = (cursor.index || 0) % length + step;
  return {
    ...cursor,
    index: (next + length) % length,
    round: ((cursor.round || 0) + Math.floor(next / length)) | 0
  };
}
