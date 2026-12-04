-- Who has shared an article from the app, so /tips can say how far each one
-- went beside its likes and comments.
--
-- One row per member per thing, like reactions (0017): sharing the same
-- article twice is still one member passing it on, and the table can never
-- grow past members times articles however often a button is pressed. The
-- count is a COUNT(*) over rows, never a stored total.
--
-- `target` is "tip:<id>", the same shape the reactions and comments use; the
-- articles live in KV, so there is nothing for a foreign key to point at.
CREATE TABLE shares (
  target  TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at      TEXT NOT NULL,
  PRIMARY KEY (target, user_id)
);
