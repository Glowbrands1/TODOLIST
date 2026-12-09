# Boards

A Trello-style kanban board: boards, lists and cards with drag-and-drop, labels, due dates, checklists and search.

## Run it
Live: https://todolist-boards.vercel.app (Vercel project `todolist-boards`, Glo Brands team)

Locally: open `index.html` in a browser. No build step.

The Vercel project is not linked to this repo, so pushing does not redeploy. Redeploy after changes, or link the repo in Vercel (Project → Settings → Git).

## Data
- **Signed out:** boards are saved in this browser only.
- **Signed in:** boards save to Supabase (project `TODOLIST Boards`, table `board_state`) and follow you to any device. Each user can read and write only their own row (row-level security).
- Export/Import in the top bar make a JSON backup.

If the same account edits on two devices at once, the last save wins.

## Files
- `index.html`, `style.css`, `app.js`: the app
- `cloud.js`: sign-in and cloud sync
- `vendor/supabase.js`: Supabase client library v2.120.0 (MIT), bundled so the app needs no CDN
