/* The Misk City Track entry QR.

   Misk hands the club a fresh entry code each week as a picture. An admin
   uploads it on /admin; an athlete who has put their name down for the Misk
   session can open it on the night — and only within 300 m of the gate, so
   the code is not a screenshot passed round a group chat by Sunday.

   One picture at a time, kept in KV under one key as the data: URL itself:
   the app's content policy allows data: images and not blob: ones, and
   storing the string means nothing is encoded per request. A new upload
   replaces last week's.

   The position is the phone's word for where it is. That is enough for what
   this is guarding: the code opens a gate that a guard is standing at. */

import { json, readBody } from "../lib/http.js";
import { tooOften } from "../lib/limit.js";
import { withMember, isCoach, isAdmin, nowISO, refuseUnlessAdmin } from "../lib/auth.js";
import { riyadhToday } from "../lib/week.js";
import { beyond, metres } from "../lib/geo.js";
import { isMiskPlace, MISK_GATE } from "../lib/misk.js";

const KEY = "misk-entry";
const PHOTO = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const MAX_CHARS = 1200000; // ~900 KB of picture, the same as every other upload
const ID = /^[A-Za-z0-9_-]{1,64}$/;

async function stored(env) {
  if (!env.STATS) return null;
  const raw = await env.STATS.get(KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

async function miskSlotIds(env) {
  const rows = await env.DB.prepare("SELECT id, place_en FROM schedule").all();
  return (rows.results || []).filter((r) => isMiskPlace(r.place_en)).map((r) => r.id);
}


/* ---------- POST /api/misk/entry ------------------------------------------ */

export const miskEntry = withMember(async (request, env, user) => {
  if (!env.DB) return json({ error: "no-db" }, 503);
  if (await tooOften(env.DB, "mk", user.id, 20, 60)) return json({ error: "too-often" }, 429);
  const body = await readBody(request);
  const scheduleId = String(body.schedule_id || "");
  const date = String(body.date || "");
  if (!ID.test(scheduleId)) return json({ error: "bad-request" }, 400);

  const slot = await env.DB.prepare("SELECT place_en FROM schedule WHERE id = ?").bind(scheduleId).first();
  if (!slot || !isMiskPlace(slot.place_en)) return json({ error: "no-entry" }, 404);
  // On the night only: the code is this week's, and the gate is what it opens.
  if (date !== riyadhToday()) return json({ error: "entry-not-today" }, 403);

  // Staff open it without a signup — they are the ones letting people in.
  if (!isCoach(user) && !isAdmin(user) && !user.is_leader) {
    const mine = await env.DB.prepare(
      "SELECT 1 FROM session_signups WHERE schedule_id = ? AND date = ? AND user_id = ?"
    ).bind(scheduleId, date, user.id).first();
    if (!mine) return json({ error: "entry-not-signed" }, 403);
  }

  const at = { lat: Number(body.lat), lng: Number(body.lng), acc: Number(body.acc) };
  if (!Number.isFinite(at.lat) || !Number.isFinite(at.lng)) return json({ error: "no-location" }, 400);
  if (beyond(MISK_GATE, at) > 0) {
    return json({ error: "entry-far", m: Math.round(metres(MISK_GATE, at)) }, 403);
  }

  const code = await stored(env);
  if (!code) return json({ error: "no-entry-code" }, 404);
  return json({ img: code.img, at: code.at });
});


/* ---------- POST /api/admin/misk ------------------------------------------ */

/* `upload` (a data: URL, already shrunk by the browser), `remove`, or nothing
   for what is there now — the picture, and who is coming with which plate,
   for the next Misk evening, which is what the gate list is made from. */
export async function adminMisk(request, env) {
  const body = await readBody(request);
  const no = await refuseUnlessAdmin(request, env, body);
  if (no) return no;
  if (!env.STATS) return json({ error: "no-store" }, 503);

  if (body.action === "upload") {
    const data = String(body.data || "");
    if (data.length > MAX_CHARS) return json({ error: "too-big" }, 400);
    if (!PHOTO.test(data)) return json({ error: "bad-image" }, 400);
    await env.STATS.put(KEY, JSON.stringify({ img: data, at: nowISO() }));
  } else if (body.action === "remove") {
    await env.STATS.delete(KEY);
  }

  const code = await stored(env);
  return json({ img: code ? code.img : "", at: code ? code.at : "", coming: await comingNext(env) });
}

/* Every name down for the next Misk evening from today on, and their plate. */
async function comingNext(env) {
  const ids = await miskSlotIds(env);
  if (!ids.length) return [];
  const marks = ids.map(() => "?").join(",");
  try {
    const first = await env.DB.prepare(
      "SELECT MIN(date) AS d FROM session_signups WHERE date >= ? AND schedule_id IN (" + marks + ")"
    ).bind(riyadhToday(), ...ids).first();
    if (!first || !first.d) return [];
    const rows = await env.DB.prepare(
      "SELECT s.date, u.name, s.plate FROM session_signups s JOIN users u ON u.id = s.user_id" +
        " WHERE s.date = ? AND s.schedule_id IN (" + marks + ") ORDER BY s.at LIMIT 300"
    ).bind(first.d, ...ids).all();
    return rows.results || [];
  } catch (e) {
    // Before migration 0041 there is no plate column: the names still help.
    console.error("misk: plates unreadable (" + (e && e.message) + ")");
    const rows = await env.DB.prepare(
      "SELECT s.date, u.name, '' AS plate FROM session_signups s JOIN users u ON u.id = s.user_id" +
        " WHERE s.date = (SELECT MIN(date) FROM session_signups WHERE date >= ? AND schedule_id IN (" + marks + "))" +
        " AND s.schedule_id IN (" + marks + ") ORDER BY s.at LIMIT 300"
    ).bind(riyadhToday(), ...ids, ...ids).all().catch(() => ({ results: [] }));
    return rows.results || [];
  }
}
