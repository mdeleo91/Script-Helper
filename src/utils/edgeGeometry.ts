export type Rect = { x: number; y: number; width: number; height: number };
export type Point = { x: number; y: number };

export type Side = 'n' | 'e' | 's' | 'w';

export function sideAnchor(rect: Rect, side: Side): Point {
  switch (side) {
    case 'n':
      return { x: rect.x + rect.width / 2, y: rect.y };
    case 's':
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height };
    case 'w':
      return { x: rect.x, y: rect.y + rect.height / 2 };
    case 'e':
      return { x: rect.x + rect.width, y: rect.y + rect.height / 2 };
  }
}

/** Pick exit/entry sides from the relative positions of the two cards */
function pickSides(from: Rect, to: Rect): { fromSide: Side; toSide: Side } {
  const fc = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const tc = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const dx = tc.x - fc.x;
  const dy = tc.y - fc.y;
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx > 0 ? { fromSide: 'e', toSide: 'w' } : { fromSide: 'w', toSide: 'e' };
  }
  return dy > 0 ? { fromSide: 's', toSide: 'n' } : { fromSide: 'n', toSide: 's' };
}

function bezier(a: Point, b: Point, aSide: Side, bSide: Side): string {
  const bend = Math.max(40, Math.hypot(b.x - a.x, b.y - a.y) / 2.5);
  const out = (p: Point, side: Side): Point => {
    switch (side) {
      case 'n':
        return { x: p.x, y: p.y - bend };
      case 's':
        return { x: p.x, y: p.y + bend };
      case 'w':
        return { x: p.x - bend, y: p.y };
      case 'e':
        return { x: p.x + bend, y: p.y };
    }
  };
  const c1 = out(a, aSide);
  const c2 = out(b, bSide);
  return `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`;
}

/** Full path between two cards, auto-routing to their nearest sides */
export function edgePath(from: Rect, to: Rect): string {
  const { fromSide, toSide } = pickSides(from, to);
  return bezier(sideAnchor(from, fromSide), sideAnchor(to, toSide), fromSide, toSide);
}

/** Point on the cubic at t=0.5 - used to place the edge delete button */
export function edgeMidpoint(from: Rect, to: Rect): Point {
  const { fromSide, toSide } = pickSides(from, to);
  const a = sideAnchor(from, fromSide);
  const b = sideAnchor(to, toSide);
  const bend = Math.max(40, Math.hypot(b.x - a.x, b.y - a.y) / 2.5);
  const out = (p: Point, side: Side): Point => {
    switch (side) {
      case 'n':
        return { x: p.x, y: p.y - bend };
      case 's':
        return { x: p.x, y: p.y + bend };
      case 'w':
        return { x: p.x - bend, y: p.y };
      case 'e':
        return { x: p.x + bend, y: p.y };
    }
  };
  const c1 = out(a, fromSide);
  const c2 = out(b, toSide);
  return {
    x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8,
    y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8,
  };
}

/** Path from a specific side of a card to an arbitrary point (connection-in-progress) */
export function dragPath(from: Rect, fromSide: Side, to: Point): string {
  const a = sideAnchor(from, fromSide);
  const bend = Math.max(40, Math.hypot(to.x - a.x, to.y - a.y) / 2.5);
  const out = (p: Point, side: Side): Point => {
    switch (side) {
      case 'n':
        return { x: p.x, y: p.y - bend };
      case 's':
        return { x: p.x, y: p.y + bend };
      case 'w':
        return { x: p.x - bend, y: p.y };
      case 'e':
        return { x: p.x + bend, y: p.y };
    }
  };
  const c1 = out(a, fromSide);
  return `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${to.x} ${to.y}, ${to.x} ${to.y}`;
}
