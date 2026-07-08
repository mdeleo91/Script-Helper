import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type CardColor = 'slate' | 'yellow' | 'pink' | 'blue' | 'green';

export const CARD_COLOR_ORDER: CardColor[] = ['slate', 'yellow', 'pink', 'blue', 'green'];

/** Muted "index card stock" tints that keep --text-primary readable on the dark theme */
export const CARD_COLORS: Record<CardColor, { bg: string; header: string; border: string }> = {
  slate: { bg: '#202020', header: '#262626', border: '#3a3a3a' },
  yellow: { bg: '#26231a', header: '#2e2a1e', border: '#4a442e' },
  pink: { bg: '#271d21', header: '#2f2228', border: '#4c3641' },
  blue: { bg: '#1c2230', header: '#212940', border: '#33405c' },
  green: { bg: '#1c261f', header: '#212e25', border: '#33493a' },
};

export type ScriptCard = {
  id: string;
  title: string;
  /** TipTap HTML */
  content: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: CardColor;
};

export type CardEdge = {
  id: string;
  from: string;
  to: string;
};

export const DEFAULT_CARD_SIZE = { width: 480, height: 320 };

type BoardStore = {
  cards: Record<string, ScriptCard>;
  edges: Record<string, CardEdge>;

  addCard: (x: number, y: number, partial?: Partial<ScriptCard>) => string;
  updateCard: (id: string, patch: Partial<Omit<ScriptCard, 'id'>>) => void;
  removeCard: (id: string) => void;

  addEdge: (from: string, to: string) => string | null;
  removeEdge: (id: string) => void;

  clearBoard: () => void;

  /** Replace the whole board at once - used when hydrating from the cloud */
  hydrate: (cards: Record<string, ScriptCard>, edges: Record<string, CardEdge>) => void;
};

export const useBoardStore = create<BoardStore>()(
  persist(
    (set, get) => ({
      cards: {},
      edges: {},

      addCard: (x, y, partial) => {
        const id = crypto.randomUUID();
        const card: ScriptCard = {
          id,
          title: 'Untitled',
          content: '',
          x,
          y,
          width: DEFAULT_CARD_SIZE.width,
          height: DEFAULT_CARD_SIZE.height,
          color: 'slate',
          ...partial,
        };
        set(state => ({ cards: { ...state.cards, [id]: card } }));
        return id;
      },

      updateCard: (id, patch) =>
        set(state => {
          const existing = state.cards[id];
          if (!existing) return state;
          return { cards: { ...state.cards, [id]: { ...existing, ...patch } } };
        }),

      removeCard: id =>
        set(state => {
          const cards = { ...state.cards };
          delete cards[id];
          const edges = Object.fromEntries(
            Object.entries(state.edges).filter(([, e]) => e.from !== id && e.to !== id)
          );
          return { cards, edges };
        }),

      addEdge: (from, to) => {
        if (from === to) return null;
        const { edges, cards } = get();
        if (!cards[from] || !cards[to]) return null;
        const duplicate = Object.values(edges).some(
          e => (e.from === from && e.to === to) || (e.from === to && e.to === from)
        );
        if (duplicate) return null;
        const id = crypto.randomUUID();
        set(state => ({ edges: { ...state.edges, [id]: { id, from, to } } }));
        return id;
      },

      removeEdge: id =>
        set(state => {
          const edges = { ...state.edges };
          delete edges[id];
          return { edges };
        }),

      clearBoard: () => set({ cards: {}, edges: {} }),

      hydrate: (cards, edges) => set({ cards: cards ?? {}, edges: edges ?? {} }),
    }),
    { name: 'script-helper.board' }
  )
);
