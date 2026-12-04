ALTER TABLE notes ADD COLUMN submission_id TEXT;
CREATE UNIQUE INDEX notes_by_submission ON notes(card_id, submission_id);
