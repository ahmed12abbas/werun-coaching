-- Misk City Track asks two things of anyone coming to the Monday speed
-- session: the car's plate, so the gate lets it in, and that the runner has
-- read the venue's rules (sirens, and arriving no earlier than 8:00 PM).
--
-- Both ride on the signup itself rather than on the member: a plate is the
-- car they are coming in this time, and reading the rules is something said
-- about one evening. Empty for every other slot.
ALTER TABLE session_signups ADD COLUMN plate TEXT;
ALTER TABLE session_signups ADD COLUMN rules_at TEXT;
