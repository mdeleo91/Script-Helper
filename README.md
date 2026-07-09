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
- **Export / import** — `export` downloads the entire board (every card's
  content, position, size, and color, plus all connections) as a portable
  `.json` file; `import` loads one back, replacing the current board. Handy for
  backups, sharing an outline, or moving between browsers. Both are in the
  top-left toolbar and the canvas right-click menu.
- **Accounts + cloud sync (optional)** — wire up Supabase and the app gains
  email/password login, with each user's board stored in Postgres behind Row
  Level Security. Without Supabase keys it runs exactly as before, local-only.

## Accounts & cloud sync (Supabase)

Auth is **opt-in**. With no Supabase keys set, Script Helper runs in local-only
mode (no login, board in localStorage). To turn on accounts and cross-device
sync:

1. Create a project at [supabase.com](https://supabase.com).
2. In the project, open **SQL → New query**, paste the contents of
   [`supabase/schema.sql`](supabase/schema.sql), and run it. This creates a
   per-user `boards` table locked down with Row Level Security.
3. Copy `.env.example` to `.env` and fill in the two values from
   **Settings → API** (`Project URL` and the `anon` `public` key):

   ```bash
   VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-public-key
   ```

   Both are safe to ship in a frontend build — the anon key is guarded by RLS.
4. For the deployed site, add those same two variables in your host's
   environment settings (e.g. Vercel → Project → Settings → Environment
   Variables) and redeploy.

By default Supabase requires email confirmation on sign-up; you can turn that
off under **Authentication → Providers → Email** while testing.

## Development

```bash
npm install
npm run dev      # start the Vite dev server
npm run build    # typecheck + production build
```

Built with React 19, TypeScript, Vite, Tailwind CSS 4, Zustand, and TipTap.
