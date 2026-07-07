# Script Helper

A corkboard-style canvas for screenwriters. Lay out your story as index cards, move
them around an infinite pan/zoom canvas, and string them together with connection
lines — the same window-canvas interaction model as the Digital DM Screen, where every
window is an index card.

Everything is set in plain monospaced type.

## Features

- **Infinite canvas** — pan with alt+drag / middle-click / trackpad two-finger scroll,
  zoom with ctrl+scroll (or ctrl +/-/0), pinch on touch devices.
- **Index cards** — double-click the canvas (or right-click → *new card here*) to
  create one. Drag by the title bar, resize from any edge or corner, positions snap to
  a grid. Double-click the title to rename, cycle through card-stock colors, bring to
  front by clicking.
- **Rich text on every card** — full rich text formatting via TipTap: right-click
  inside a card body for bold/italic/strikethrough/code, headings, quotes, and lists
  (plus the usual markdown shortcuts like `**bold**`, `# heading`, `- list`).
- **Connections** — hover a card to reveal its four edge dots; drag a dot onto another
  card to connect them. Click a line to select it, then hit Delete (or the ✕ button at
  its midpoint) to remove it. Lines follow cards live as you drag.
- **Persistence** — the board (cards, connections, view position) is saved to
  localStorage automatically.

## Development

```bash
npm install
npm run dev      # start the Vite dev server
npm run build    # typecheck + production build
```

Built with React 19, TypeScript, Vite, Tailwind CSS 4, Zustand, and TipTap.
