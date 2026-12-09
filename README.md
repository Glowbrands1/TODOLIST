# Taskboard

A Trello-style to-do board that runs entirely in the browser. No frameworks, no build step, no server.

## Run it

Open `index.html` in a browser. To serve it locally instead:

```bash
npx serve .
```

## Features

- **Boards**: create several, switch from the ☰ Boards drawer, rename by clicking the title, pick a background color.
- **Lists**: add, rename (click the title), sort, delete, and drag by the header to reorder.
- **Cards**: add quickly (Enter adds and keeps the box open), drag between lists. On touch screens, press and hold first.
- **Card details**: title, description, colored labels (names are editable), due date with overdue/due-soon/done states, checklist with a progress bar, move to another list, duplicate, delete.
- **Filter**: the search box filters cards by title, description, label, or checklist text.
- **Saving**: everything is stored in `localStorage` and kept in sync across tabs.
- **Import/export**: back up a board as JSON from the board menu, or import one.
- **Keyboard**: Enter opens a focused card, Escape closes popovers, dialogs, and composers.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page layout |
| `styles.css` | Styling, including the mobile layout |
| `app.js` | Data model, rendering, drag and drop, saving |
