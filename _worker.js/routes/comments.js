/* Comments under a post or an article on the news screen.

   POST /api/comments { action: "list", target }   the thread, oldest first
   POST /api/comments { action: "add", target, text }
   POST /api/comments { action: "delete", id }   the author's own, or any for a coach or an admin

   Members only, so every name on a thread is somebody in the club. The thread
   comes back after every write, so the page draws what the server holds.

   The same table carries a session's stories (the circle on Home's Next Up
   card): target "slot:<schedule id>:<date>", one standing slot on one day —
   keyed like session_signups, because most slots have no club_sessions row.
   A story is shorter than a comment and shows for 24 hours; the row stays,
   so an admin can still see what was said. */

import { json, readBody } from "../lib/http.js";
import { tooOften } from "../lib/limit.js";
import { withMember, isAdmin, isCoach, nowISO, uid } from "../lib/auth.js";
import { readTips } from "../lib/kv.js";
import { shiftDate } from "../lib/week.js";

const TARGET = /^(?:(?:post|tip):[A-Za-z0-9_-]{1,64}|slot:[A-Za-z0-9_-]{1,64}:[0-9]{4}-[0-9]{2}-[0-9]{2})$/;
const MAX = { text: 500, story: 150, perThread: 300 };
const STORY_HOURS = 24;
// The same reach as putting your name down (routes/signups.js): a session
// people can still see coming, not every date there will ever be.
const STORY_DAYS = 60;

const isStory = (target) => target.startsWith("slot:");

// Who may take down somebody else's comment or story: the people who run the
// club and the coaches who stand at its sessions — both are who a member
// would ask to take something down.
const moderates = (user) => isAdmin(user) || isCoach(user);

/**
 * How many comments each thing has, for the feed's buttons. Like the
 * reactions, the table arrives after the code, so no table is no counts.
 */
export async function commentCounts(env, targets) {
  if (!targets.length || !env.DB) return {};
  try {
    const rows = await env.DB.prepare(
      "SELECT target, COUNT(*) AS n FROM comments WHERE target IN (" + targets.map(() => "?").join(", ") + ") GROUP BY target"
    )
      .bind(...targets)
      .all();
    const out = {};
    for (const r of rows.results || []) out[r.target] = r.n;
    return out;
  } catch (e) {
    console.error("comments: no table yet (" + (e && e.message) + ")");
    return {};
  }
}

/**
 * Whether `target` is something on the news screen: a published post, or an
 * article on the feed or live. The pattern alone would take any id, and the
 * 300-a-thread cap means nothing when a member can open new threads on made-up
 * ids for ever. Reactions ask the same question (routes/reactions.js).
 */
export async function targetExists(env, target) {
  const [kind, id, date] = target.split(":");
  if (kind === "slot") {
    if (date < shiftDate(-STORY_DAYS) || date > shiftDate(STORY_DAYS)) return false;
    return !!(await env.DB.prepare("SELECT 1 FROM schedule WHERE id = ?").bind(id).first());
  }
  if (kind === "post") {
    const row = await env.DB.prepare("SELECT 1 FROM posts WHERE id = ? AND published_at IS NOT NULL AND published_at <= ?")
      .bind(id, nowISO())
      .first();
    return !!row;
  }
  if (!env.STATS) return false;
  const doc = await readTips(env.STATS);
  return doc.articles.some((a) => a && a.id === id && (a.feed || a.id === doc.liveId));
}

// The author's id stays here: the page needs to know only whether it may
// offer a delete.
async function thread(env, user, target) {
  // A story is gone from view a day after it went up; a comment never is.
  const since = isStory(target) ? new Date(Date.now() - STORY_HOURS * 3600e3).toISOString() : "";
  const rows = await env.DB.prepare(
    "SELECT c.id, c.body, c.at, c.user_id, u.name, u.avatar FROM comments c JOIN users u ON u.id = c.user_id" +
      " WHERE c.target = ? AND c.at >= ? ORDER BY c.at LIMIT ?"
  )
    .bind(target, since, MAX.perThread)
    .all();
  const mod = moderates(user);
  return (rows.results || []).map((r) => ({
    id: r.id,
    body: r.body,
    at: r.at,
    name: r.name,
    avatar: r.avatar || "",
    mine: r.user_id === user.id,
    can_delete: r.user_id === user.id || mod,
  }));
}

export const comments = withMember(async (request, env, user) => {
  try {
    const body = await readBody(request);
    if (body.action === "list") {
      const target = String(body.target || "");
      if (!TARGET.test(target)) return json({ error: "bad-request" }, 400);
      return json({ comments: await thread(env, user, target) });
    }

    if (await tooOften(env.DB, "cm", user.id, 10, 60)) return json({ error: "too-often" }, 429);

    if (body.action === "add") {
      const target = String(body.target || "");
      const cap = isStory(target) ? MAX.story : MAX.text;
      const text = String(body.text || "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, cap);
      if (!TARGET.test(target) || !text) return json({ error: "bad-request" }, 400);
      if (!(await targetExists(env, target))) return json({ error: "not-found" }, 404);
      const had = await env.DB.prepare("SELECT COUNT(*) AS n FROM comments WHERE target = ?").bind(target).first();
      if (had && had.n >= MAX.perThread) return json({ error: "too-many" }, 409);
      await env.DB.prepare("INSERT INTO comments (id, target, user_id, body, at) VALUES (?, ?, ?, ?, ?)")
        .bind(uid(), target, user.id, text, nowISO())
        .run();
      return json({ comments: await thread(env, user, target) });
    }

    if (body.action === "delete") {
      const row = await env.DB.prepare("SELECT target, user_id FROM comments WHERE id = ?").bind(String(body.id || "")).first();
      if (!row) return json({ error: "not-found" }, 404);
      if (row.user_id !== user.id && !moderates(user)) return json({ error: "forbidden" }, 403);
      await env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(String(body.id)).run();
      return json({ comments: await thread(env, user, row.target) });
    }

    return json({ error: "bad-request" }, 400);
  } catch (e) {
    console.error("comments: " + (e && e.message));
    return json({ error: "no-table" }, 503);
  }
});
