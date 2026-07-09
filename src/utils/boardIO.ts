import {
  useBoardStore,
  CARD_COLOR_ORDER,
  DEFAULT_CARD_SIZE,
  type CardColor,
  type ScriptCard,
  type CardEdge,
} from '../store/useBoardStore';

export const BOARD_FILE_VERSION = 1;

export type BoardFile = {
  app: 'script-helper';
  version: number;
  exportedAt: string;
  cards: Record<string, ScriptCard>;
  edges: Record<string, CardEdge>;
};

/** Full board snapshot - cards (content, position, size, color) + connections. */
export function serializeBoard(): string {
  const { cards, edges } = useBoardStore.getState();
  const payload: BoardFile = {
    app: 'script-helper',
    version: BOARD_FILE_VERSION,
    exportedAt: new Date().toISOString(),
    cards,
    edges,
  };
  return JSON.stringify(payload, null, 2);
}

/** Trigger a download of the current board as a timestamped .json file. */
export function downloadBoard() {
  const blob = new Blob([serializeBoard()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const a = document.createElement('a');
  a.href = url;
  a.download = `script-helper-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Parse and sanitize a board file. Coerces each card to a valid shape, and
 * drops connections that reference cards not present in the file. Throws a
 * user-readable message when the file can't be used at all.
 */
export function parseBoardFile(text: string): {
  cards: Record<string, ScriptCard>;
  edges: Record<string, CardEdge>;
} {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (!data || typeof data !== 'object') throw new Error('Unrecognized board file.');

  const rawCards = (data as Record<string, unknown>).cards;
  if (!rawCards || typeof rawCards !== 'object') {
    throw new Error('This file has no cards to import.');
  }

  const num = (v: unknown, fallback: number) => (typeof v === 'number' && isFinite(v) ? v : fallback);

  const cards: Record<string, ScriptCard> = {};
  for (const [id, raw] of Object.entries(rawCards as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const c = raw as Record<string, unknown>;
    cards[id] = {
      id: typeof c.id === 'string' ? c.id : id,
      title: typeof c.title === 'string' ? c.title : 'Untitled',
      content: typeof c.content === 'string' ? c.content : '',
      x: num(c.x, 0),
      y: num(c.y, 0),
      width: Math.max(120, num(c.width, DEFAULT_CARD_SIZE.width)),
      height: Math.max(80, num(c.height, DEFAULT_CARD_SIZE.height)),
      color: CARD_COLOR_ORDER.includes(c.color as CardColor) ? (c.color as CardColor) : 'slate',
    };
  }
  if (Object.keys(cards).length === 0) throw new Error('This file has no usable cards.');

  const edges: Record<string, CardEdge> = {};
  const rawEdges = (data as Record<string, unknown>).edges;
  if (rawEdges && typeof rawEdges === 'object') {
    for (const [id, raw] of Object.entries(rawEdges as Record<string, unknown>)) {
      if (!raw || typeof raw !== 'object') continue;
      const e = raw as Record<string, unknown>;
      if (typeof e.from !== 'string' || typeof e.to !== 'string') continue;
      if (!cards[e.from] || !cards[e.to]) continue; // drop dangling connections
      edges[id] = { id: typeof e.id === 'string' ? e.id : id, from: e.from, to: e.to };
    }
  }

  return { cards, edges };
}
