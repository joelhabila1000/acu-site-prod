// Query-string paging.
//
// These values come straight from the URL, so they are attacker-controlled. A
// missing guard here has two consequences: Prisma throws on `take: NaN` (a
// blanket 500 that hides real errors), and an unbounded `limit` lets any visitor
// ask for the entire table. Both are handled here rather than at each call site.

const MAX_TAKE = 100;
const DEFAULT_TAKE = 20;

// Clamps a requested page size into [1, MAX_TAKE], falling back to the default
// when the value is missing or not a positive integer. Clamping rather than
// rejecting keeps old links (`?limit=500`) working instead of breaking them.
function parseTake(value, fallback = DEFAULT_TAKE) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), MAX_TAKE);
}

// Page numbers are 1-based; anything invalid becomes page 1 so a mangled link
// still renders the first page rather than erroring.
function parsePage(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.floor(n);
}

// Converts a page pair into Prisma's take/skip.
function pageWindow(page, take) {
  return { take, skip: (page - 1) * take };
}

module.exports = { MAX_TAKE, DEFAULT_TAKE, parseTake, parsePage, pageWindow };
