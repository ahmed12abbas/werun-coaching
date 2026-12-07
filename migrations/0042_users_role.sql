-- Every /api/week asks for the coaches (lib/coaches.js, coachRoster), and with
-- nothing on users.role that meant reading every member to find five. On
-- 7 Dec that one query was 3.2M of the 5.4M rows read that ran the free
-- plan's daily allowance out and stopped logins. Name rides along so the
-- ORDER BY comes straight off the index.
CREATE INDEX IF NOT EXISTS users_role ON users(role, name);
