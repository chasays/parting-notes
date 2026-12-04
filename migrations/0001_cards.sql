CREATE TABLE cards (
  id TEXT PRIMARY KEY,
  recipient TEXT NOT NULL,
  organizer TEXT NOT NULL,
  reveal_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('direct', 'guest', 'recipient')),
  guest_hash TEXT NOT NULL,
  manage_hash TEXT NOT NULL,
  view_hash TEXT NOT NULL
);

CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  message TEXT NOT NULL
);

CREATE INDEX notes_by_card ON notes(card_id, id);
