/* The club's own data, back out again.

   A coach should never be locked into this site: two buttons hand over the
   members and the whole points ledger as CSV, which opens in Excel, Numbers
   and Sheets alike. */

import { json, readBody } from "../lib/http.js";
import { refuseUnlessAdmin } from "../lib/auth.js";
import { loadWeek, buildDays } from "../lib/weekplan.js";
import { clubWeekStart, shiftDay, riyadhToday } from "../lib/week.js";
import { getSetting } from "../lib/settings.js";

const CAP = 5000;

/**
 * One CSV cell.
 *
 * Quoted whenever it holds a comma, a quote or a newline, with quotes
 * doubled — and a leading ' when the text opens with =, +, - or @, because
 * a spreadsheet reads those as the start of a formula. A member called
 * "=cmd" is unlikely; a club that hands its data to a spreadsheet without
 * thinking about it is not.
 */
function cell(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const csv = (header, rows) =>
  [header.map(cell).join(",")].concat(rows.map((r) => r.map(cell).join(","))).join("\r\n") + "\r\n";

/* A BOM so Excel on Windows opens Arabic names as Arabic rather than mojibake,
   and no-store because this is every member's address in one file. */
const asFile = (name, body) =>
  new Response("﻿" + body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="' + name + '"',
      "cache-control": "no-store",
    },
  });

/* ---------- POST /api/admin/export ---------------------------------------- */

/* One member as a row of the members file. */
function memberRow(m) {
  return [
    // A leader is a coach under another label (0024); the file says which.
    m.name, m.email, m.role === "coach" && m.is_leader ? "leader" : m.role, m.status, m.lang, m.gender || "", m.birth_year || "",
    m.birth_year ? new Date().getUTCFullYear() - m.birth_year : "",
    m.created_at, m.last_seen_at || "",
    m.email_verified_at || "", m.points, m.checkins,
  ];
}

async function membersFile(env, day) {
  const rows = await env.DB.prepare(
    "SELECT u.name, u.email, u.role, u.is_leader, u.status, u.lang, u.gender, u.birth_year, u.created_at, u.last_seen_at, u.email_verified_at," +
      " COALESCE((SELECT SUM(delta) FROM points_ledger p WHERE p.user_id = u.id), 0) AS points," +
      " (SELECT COUNT(*) FROM checkins c WHERE c.user_id = u.id AND c.voided_at IS NULL) AS checkins" +
      " FROM users u ORDER BY u.created_at ASC LIMIT ?"
  )
    .bind(CAP)
    .all();
  return asFile(
    "werun-members-" + day + ".csv",
    csv(
      ["name", "email", "role", "status", "language", "gender", "birth year", "age", "joined", "last seen", "email confirmed", "points", "check-ins"],
      (rows.results || []).map(memberRow)
    )
  );
}

/* The ledger with a name against each row, so the file explains itself
   without a second export to join it to. */
async function pointsFile(env, day) {
  const rows = await env.DB.prepare(
    "SELECT p.at, u.name, u.email, p.delta, p.reason, p.note FROM points_ledger p" +
      " JOIN users u ON u.id = p.user_id ORDER BY p.at ASC LIMIT ?"
  )
    .bind(CAP)
    .all();
  return asFile(
    "werun-points-" + day + ".csv",
    csv(
      ["when", "name", "email", "points", "reason", "note"],
      (rows.results || []).map((p) => [p.at, p.name, p.email, p.delta, p.reason, p.note || ""])
    )
  );
}

async function checkinsFile(env, day) {
  const rows = await env.DB.prepare(
    "SELECT c.at, s.date, s.name AS session, u.name, u.email, c.method, c.voided_at" +
      " FROM checkins c JOIN users u ON u.id = c.user_id JOIN club_sessions s ON s.id = c.session_id" +
      " ORDER BY c.at ASC LIMIT ?"
  )
    .bind(CAP)
    .all();
  return asFile(
    "werun-checkins-" + day + ".csv",
    csv(
      ["when", "session date", "session", "name", "email", "how", "voided"],
      (rows.results || []).map((c) => [c.at, c.date, c.session, c.name, c.email, c.method, c.voided_at || ""])
    )
  );
}

/* One club week (Sunday to Saturday) as the console's weekly report: every
   session the week had, from the same merge the app draws, with how many put
   their name down and how many checked in. JSON, not a file — the page lays it
   out and the browser's print makes the PDF, which is the only way Arabic
   comes out shaped without shipping a PDF library. Defaults to last week. */
async function weekReport(env, body) {
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || "")) && clubWeekStart(body.date);
  const from = asked || shiftDay(clubWeekStart(riyadhToday()), -7);
  const to = shiftDay(from, 6);
  // The chart's eight weeks end with the report's own.
  const first = shiftDay(from, -7 * (WEEKS - 1));
  const [data, came, signed, color, logo] = await Promise.all([
    loadWeek(env, from, to, null, true),
    // One read for the table and the chart: check-ins per session over all eight weeks.
    env.DB.prepare(
      "SELECT c.session_id, s.date, COUNT(*) AS n FROM checkins c JOIN club_sessions s ON s.id = c.session_id" +
        " WHERE s.date BETWEEN ? AND ? AND c.voided_at IS NULL GROUP BY c.session_id"
    )
      .bind(first, to)
      .all(),
    env.DB.prepare("SELECT date, COUNT(*) AS n FROM session_signups WHERE date BETWEEN ? AND ? GROUP BY date")
      .bind(first, to)
      .all()
      .catch(() => ({ results: [] })),
    getSetting(env, "theme_color"),
    getSetting(env, "logo_url"),
  ]);
  const n = new Map((came.results || []).map((r) => [r.session_id, r.n]));
  const weeks = [];
  for (let i = 0; i < WEEKS; i++) weeks.push({ from: shiftDay(first, 7 * i), signed_up: 0, checked_in: 0 });
  const weekOf = (date) => weeks[Math.floor((Date.parse(date) - Date.parse(first)) / (7 * 86400000))];
  for (const r of came.results || []) weekOf(r.date).checked_in += r.n;
  for (const r of signed.results || []) weekOf(r.date).signed_up += r.n;
  const days = buildDays([0, 1, 2, 3, 4, 5, 6].map((i) => shiftDay(from, i)), data).map((d) => ({
    date: d.date,
    items: d.items.map((it) => ({
      // A published session's `at` is its instant's UTC clock; the club reads Riyadh's.
      at: it.starts_at ? new Date(Date.parse(it.starts_at) + 3 * 3600000).toISOString().slice(11, 16) : it.at,
      title_en: it.title_en, title_ar: it.title_ar,
      place_en: it.place_en, place_ar: it.place_ar,
      cancelled: !!it.cancelled,
      signed_up: it.coming || 0,
      // A standing slot nobody showed a code for has no session row: nobody came.
      checked_in: it.kind === "session" ? n.get(it.id) || 0 : 0,
    })).sort((a, b) => String(a.at).localeCompare(String(b.at))),
  }));
  // The club's look as an admin set it in Theme; the page falls back to the shipped one.
  return json({ from: from, to: to, days: days, weeks: weeks, brand: { color: color || "", logo: logo || "" } });
}

const WEEKS = 8;

const EXPORTS = new Map([["members", membersFile], ["points", pointsFile], ["checkins", checkinsFile]]);

export async function adminExport(request, env) {
  const body = await readBody(request);
  const no = await refuseUnlessAdmin(request, env, body);
  if (no) return no;

  if (body.what === "report") return weekReport(env, body);
  const make = EXPORTS.get(String(body.what || "members"));
  if (!make) return json({ error: "bad-request" }, 400);
  return make(env, new Date().toISOString().slice(0, 10));
}
