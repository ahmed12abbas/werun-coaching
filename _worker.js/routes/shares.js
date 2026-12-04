/* An article or a news post passed on from the app:
   POST /api/shares { target: "tip:<id>" | "post:<id>" }.

   Sent by the page after the phone's share sheet (or the copied link) went
   through, and only so /tips and /admin's Club news can count it — nothing a
   member sees changes.
   One row per member per article (migrations/0040_shares.sql), so pressing
   share ten times is one share, and the table is bounded by members times
   articles. Members only: a visitor reading a shared link has no id to count
   against, and an open counter is one anybody can run up. */

import { json, readBody } from "../lib/http.js";
import { tooOften } from "../lib/limit.js";
import { withMember, nowISO } from "../lib/auth.js";
import { targetExists } from "./comments.js";

const TARGET = /^(tip|post):[A-Za-z0-9_-]{1,64}$/;

export const shares = withMember(async (request, env, user) => {
  if (env.DB && (await tooOften(env.DB, "sh", user.id, 20, 60))) return json({ error: "too-often" }, 429);

  const body = await readBody(request);
  const target = String(body.target || "");
  if (!TARGET.test(target)) return json({ error: "bad-request" }, 400);

  try {
    if (!(await targetExists(env, target))) return json({ error: "not-found" }, 404);
    await env.DB.prepare("INSERT OR IGNORE INTO shares (target, user_id, at) VALUES (?, ?, ?)")
      .bind(target, user.id, nowISO())
      .run();
  } catch (e) {
    // The table arrives after the code, as always here: a share that cannot be
    // counted yet is not the member's problem.
    console.error("shares: could not write (" + (e && e.message) + ")");
    return json({ error: "no-table" }, 503);
  }
  return json({ ok: true });
});

/** How many members shared each of these, in one read. Empty without the table. */
export async function shareCounts(env, targets) {
  if (!targets.length || !env.DB) return {};
  try {
    const rows = await env.DB.prepare(
      "SELECT target, COUNT(*) AS n FROM shares WHERE target IN (" + targets.map(() => "?").join(", ") + ") GROUP BY target"
    )
      .bind(...targets)
      .all();
    const out = {};
    for (const r of rows.results || []) out[r.target] = r.n;
    return out;
  } catch (e) {
    console.error("shares: no table yet (" + (e && e.message) + ")");
    return {};
  }
}
