/* The standing week, resolved against a run of dates.

   One place decides what the club is doing on a given day, because the app,
   the console and any future export must all agree — and the rule has three
   layers that have to be applied in order:

     1. the standing schedule for that weekday
     2. any change recorded against that one occurrence
     3. a published session, which wins outright: once the coach has attached
        a real workout to a slot, that is the session

   Times are local wall-clock, and the club is in one city, so a date and an
   "04:45" are combined by the page that knows the reader's clock rather than
   here. What this hands back is the date, the time as written, and what it
   is for. */

import { riyadhToday, shiftDay } from "./week.js";
import { coachRoster, coachNameFor } from "./coaches.js";
import { windowMinutes, windowFor, checkinState } from "./checkin.js";

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const validTime = (s) => HHMM.test(String(s || ""));

/* A published session's name is one field, typed once by the coach (often
   copied straight from the Garmin builder), so there is no title_ar to read
   for it the way a standing slot has one. These few names recur every week
   verbatim, so they get a fixed Arabic reading; anything else — a custom
   name like "Trail run — 7 to 9 km" — has no translation to fall back to and
   is shown as typed on both sides. */
const KNOWN_TITLES_AR = {
  "community run": "ركضة مجتمعية",
  "speed session": "تمرين سرعات",
  "easy run": "ركضة خفيفة",
  "long run": "ركضة طويلة",
  "race day": "يوم السباق",
};

/* "Easy run — 60 min + strides": the coach names a plan session as what it is,
   a dash, and this week's numbers. The week shows the first half as the title
   and the second as the line under it, in place of the slot's standing line —
   which is the same every week and so cannot say this week's 45 or 60. The
   Arabic keeps the numbers and swaps the few units the sheet uses for the
   club's own words. */
export function splitName(name) {
  const s = String(name || "");
  const at = s.indexOf(" — ");
  const detail = at < 0 ? "" : s.slice(at + 3);
  return { title: at < 0 ? s : s.slice(0, at), detail, detail_ar: detailAr(detail) };
}

// km before m, min before m: each only after a number, so "@FM" keeps its M.
const DETAIL_AR = [
  [/(\d)\s*km\b/g, "$1 كم"],
  [/(\d)\s*min\b/g, "$1 دقيقة"],
  [/(\d)\s*m\b/g, "$1 متر"],
  [/\bstrides\b/gi, "فتحات"],
  [/\bhills?\b/gi, "طلعة"],
  [/@HM\b/g, "@هاف"],
  [/@FM\b/g, "@فل"],
  [/@mile\b/g, "@ميل"],
  [/\bSharqiyah HM\b/g, "نصف ماراثون الشرقية"],
  [/\bSharqiyah 5K\b/g, "سباق الشرقية 5 كم"],
];
const detailAr = (d) => DETAIL_AR.reduce((s, [re, to]) => s.replace(re, to), d);
const titleAr = (name) => KNOWN_TITLES_AR[String(name || "").trim().toLowerCase()] || name;

/* How far either side of the week on screen to look for a slot workout.
   The coach publishes the speed session a week or so ahead and replaces it
   every week, so a month reaches the current copy in either direction — and
   stops a one-off published for a race in December from becoming "the steps"
   on every Monday between now and then. */
const STEPS_DAYS = 28;

/** 0 = Sunday … 6 = Saturday, from a YYYY-MM-DD written in the club's week. */
export const weekdayOf = (iso) => new Date(iso + "T00:00:00Z").getUTCDay();

/*
 * The standing week arrived in a later migration than the code that reads it,
 * and this project applies migrations by hand — so a database that is one
 * release behind must still hand an athlete their week, with whatever the
 * coach has published, rather than five hundred at them. The same rule the
 * rest of the site follows for a missing binding.
 *
 * The third read is what a slot's steps are, on a day the coach has not
 * published one for: the club runs the same speed session three times a week
 * and she replaces it weekly, so an athlete opening Monday still wants the
 * workout whether or not this Monday's copy has gone out. Bounded on date,
 * which is indexed — buildDays picks the nearest of them per day.
 *
 * All three go together because `schedule`, `schedule_changes` and
 * `club_sessions.schedule_id` all arrived in the same migration.
 */
async function readStandingWeek(env, from, to) {
  try {
    const [a, b, c] = await Promise.all([
      // Every slot, the ones switched off too: an off slot still shows on a date
      // it has a change for (dayPlan), which is how a one-off second session is made.
      env.DB.prepare("SELECT * FROM schedule ORDER BY at ASC").all(),
      env.DB.prepare("SELECT * FROM schedule_changes WHERE date BETWEEN ? AND ?").bind(from, to).all(),
      env.DB.prepare(
        "SELECT schedule_id, id, date FROM club_sessions" +
          " WHERE schedule_id IS NOT NULL AND payload <> '' AND date BETWEEN ? AND ?" +
          " ORDER BY date ASC, created_at ASC"
      )
        .bind(shiftDay(from, -STEPS_DAYS), shiftDay(to, STEPS_DAYS))
        .all(),
    ]);
    return { schedule: a.results || [], changes: b.results || [], nearby: c.results || [] };
  } catch (e) {
    console.error("week: no standing schedule yet (" + (e && e.message) + ")");
    return { schedule: [], changes: [], nearby: [] };
  }
}

/* Which of them this athlete has said they are coming to. Its own try rather
   than the one above: session_signups (0012) is younger than the standing
   week, so a database between the two must still draw the week — with nobody
   signed up rather than not at all. */
async function readSignups(env, userId, from, to) {
  try {
    const s = await env.DB.prepare(
      "SELECT schedule_id, date FROM session_signups WHERE user_id = ? AND date BETWEEN ? AND ?"
    )
      .bind(userId || "", from, to)
      .all();
    return s.results || [];
  } catch (e) {
    console.error("week: no session_signups yet (" + (e && e.message) + ")");
    return [];
  }
}

/* How many athletes are down for each slot's date — staff's own read of
   "coming", never an athlete's: buildDays only attaches it when asked. Same
   query as rota.js's signupsBetween, kept separate rather than shared across
   a route boundary for one three-line query. */
async function readSignupCounts(env, from, to) {
  try {
    const rows = await env.DB.prepare(
      "SELECT schedule_id, date, COUNT(*) AS n FROM session_signups" +
        " WHERE date BETWEEN ? AND ? GROUP BY schedule_id, date"
    )
      .bind(from, to)
      .all();
    return rows.results || [];
  } catch (e) {
    console.error("week: no session_signups yet (" + (e && e.message) + ")");
    return [];
  }
}

/* How many have checked in to each of today's sessions: staff only, and only
   on the day, so buildDays attaches it only when asked. A voided check-in stops
   counting. Today in Riyadh, whichever day the Worker's own clock says. */
async function readTodayCheckins(env, from, to) {
  const today = riyadhToday();
  if (today < from || today > to) return { today: today, n: [] };
  const rows = await env.DB.prepare(
    "SELECT c.session_id, COUNT(*) AS n FROM checkins c JOIN club_sessions s ON s.id = c.session_id" +
      " WHERE s.date = ? AND c.voided_at IS NULL GROUP BY c.session_id"
  )
    .bind(today)
    .all();
  return { today: today, n: rows.results || [] };
}

/**
 * Everything standing, plus every change and published session in the range.
 * One read each rather than one per day. `withCounts` is staff asking how many
 * are coming to each slot and have checked in today — skipped for an athlete's
 * own week, which carries nothing about anyone else.
 */
export async function loadWeek(env, from, to, userId, withCounts) {
  // All at once: every read is a round trip to the database's one region
  // (western Europe, for a club in Riyadh), and none of them waits on another.
  // The younger tables' reads each catch their own failure, as before.
  const [published, standing, signups, counts, came, coaches, mins] = await Promise.all([
    env.DB.prepare(
      "SELECT s.*, c.at AS checked_in_at, c.voided_at FROM club_sessions s" +
        " LEFT JOIN checkins c ON c.session_id = s.id AND c.user_id = ?" +
        " WHERE s.date BETWEEN ? AND ? ORDER BY s.starts_at ASC"
    )
      .bind(userId || "", from, to)
      .all(),
    readStandingWeek(env, from, to),
    readSignups(env, userId, from, to),
    withCounts ? readSignupCounts(env, from, to) : null,
    withCounts ? readTodayCheckins(env, from, to) : null,
    // Outside the tries on purpose: `users` has always been there, and a
    // database still waiting for the standing-week migration should still put
    // a name on the sessions the coach has published.
    coachRoster(env),
    windowMinutes(env),
  ]);

  return {
    schedule: standing.schedule,
    changes: standing.changes,
    published: published.results || [],
    nearby: standing.nearby,
    signups: signups,
    counts: counts,
    came: came,
    coaches: coaches,
    // The club's check-in window, so buildDays can work each session's out
    // rather than read back what its row was written with.
    window: mins,
  };
}

/**
 * The workout to offer for a slot on a day that has none of its own: the one
 * published closest to it, before or after.
 *
 * Nearest rather than newest, because "newest" means whatever is furthest in
 * the future — one session published for a race two months out would become
 * the steps on every intervening week. Later rows win a tie, so a re-publish
 * beats the copy it replaced.
 */
function nearestSteps(list, date) {
  if (!list || !list.length) return null;
  const want = Date.parse(date + "T00:00:00Z");
  let best = null;
  let bestGap = Infinity;
  for (const s of list) {
    const gap = Math.abs(Date.parse(s.date + "T00:00:00Z") - want);
    if (gap <= bestGap) {
      best = s;
      bestGap = gap;
    }
  }
  return best;
}

/* The workout behind a session: its own, or for one opened only to hand out a
   code, what nearestSteps would pick for its slot. One indexed read, for the
   check-in that has no week to pick from. */
export async function stepsSessionId(env, s) {
  if (s.payload) return s.id;
  if (!s.schedule_id) return null;
  const row = await env.DB.prepare(
    "SELECT id FROM club_sessions WHERE schedule_id = ? AND payload <> '' AND date BETWEEN ? AND ?" +
      " ORDER BY ABS(julianday(date) - julianday(?)) ASC, date DESC, created_at DESC LIMIT 1"
  )
    .bind(s.schedule_id, shiftDay(s.date, -STEPS_DAYS), shiftDay(s.date, STEPS_DAYS), s.date)
    .first();
  return row ? row.id : null;
}

/* The second argument is the standing entry this session was published
   against, when there was one. Its place comes along with it: the session
   carrying the workout is the one an athlete most needs the address for,
   and dropping it because a workout was attached would be backwards. */
/* A field off the standing slot, or "" when there is no slot or no value. */
const slotField = (slot, key) => (slot && slot[key]) || "";

function publishedItem(s, slot, names, mins, change) {
  // When check-in opens and shuts is worked out from the start and the club's
  // rule, not read back off the row — see lib/checkin.js.
  const w = windowFor(s, mins);
  // A change that moved this occurrence's place moves the published workout
  // too, or a session published ahead of a move stays at the old corner. The
  // time is starts_at's, an instant the check-in window hangs off, not this.
  if (change && named(change.place_en)) {
    slot = Object.assign({}, slot, { place_en: change.place_en, place_ar: change.place_ar, map_url: change.map_url });
  }
  const hm = splitName(s.name);
  const fm = splitName(s.name_fm || s.name);
  const k5 = splitName(s.name_5k || s.name);
  return {
    kind: "session",
    id: s.id,
    schedule_id: s.schedule_id || null,
    // A day renamed as an event keeps that name over the workout's own.
    title_en: change && named(change.title_en) ? change.title_en : hm.title,
    title_ar: change && named(change.title_ar) ? change.title_ar : titleAr(hm.title),
    place_en: slotField(slot, "place_en"),
    place_ar: slotField(slot, "place_ar"),
    desc_en: hm.detail || slotField(slot, "desc_en"),
    desc_ar: hm.detail_ar || slotField(slot, "desc_ar"),
    map_url: slotField(slot, "map_url"),
    // Who took it — what it was published under, or the slot's usual coach.
    coach: coachNameFor(names, s.coach_id, slot && slot.coach_id),
    at: (s.starts_at || "").slice(11, 16), // as a fallback; the page uses starts_at
    starts_at: s.starts_at,
    window_open_at: w.open,
    window_close_at: w.close,
    points: s.points,
    // A session opened purely to hand out a check-in code carries no workout.
    // The week still shows it, and it still counts — there are just no steps
    // to open, and the page has to know that before it tries to decode nothing.
    has_steps: !!s.payload,
    // The full-marathon group's version; blank when it is the same session.
    title_fm_en: s.payload_fm ? fm.title : "",
    title_fm_ar: s.payload_fm ? titleAr(fm.title) : "",
    desc_fm_en: s.payload_fm ? fm.detail : "",
    desc_fm_ar: s.payload_fm ? fm.detail_ar : "",
    // And the 5/10k group's (migration 0038; undefined before it, so blank).
    title_5k_en: s.payload_5k ? k5.title : "",
    title_5k_ar: s.payload_5k ? titleAr(k5.title) : "",
    desc_5k_en: s.payload_5k ? k5.detail : "",
    desc_5k_ar: s.payload_5k ? k5.detail_ar : "",
    // A day dressed as an event keeps its colour when a workout is published into it.
    theme: change && change.theme ? change.theme : "",
    ...checkinState(s),
  };
}

function standingItem(row, change, steps, names, mins) {
  const item = {
    kind: "standing",
    id: row.id,
    schedule_id: row.id,
    title_en: row.title_en,
    title_ar: row.title_ar,
    place_en: row.place_en,
    place_ar: row.place_ar,
    desc_en: row.desc_en || "",
    desc_ar: row.desc_ar || "",
    map_url: row.map_url,
    at: row.at,
    points: row.points,
    // A standing slot has a wall-clock time and no instant — the page that
    // knows the reader's own clock makes one. So it is handed the rule rather
    // than an answer: check-in shuts this many minutes after the start.
    window_before_min: mins ? mins.before : null,
    window_after_min: mins ? mins.after : null,
    coach: coachNameFor(names, null, row.coach_id),
    cancelled: false,
    moved: false,
    note_en: "",
    note_ar: "",
    // A one-off made into an event (0032): where to sign up, and the look.
    link_url: "",
    theme: "",
    // Where the steps live, when the coach has published this slot before.
    steps_id: steps ? steps.id : null,
    steps_date: steps ? steps.date : null,
  };
  return change ? applyChange(item, change) : item;
}

/* The fields a one-off change can move, beside the time. */
const MOVABLE = ["place_en", "place_ar", "map_url", "title_en", "title_ar"];
const named = (v) => v !== null && v !== undefined && v !== "";

/* One occurrence moved or called off. Only the fields the change actually
   names: a change that moves the time must not blank the place. */
function applyChange(item, change) {
  if (change.cancelled) item.cancelled = true;
  if (change.at) {
    item.moved = item.at !== change.at;
    item.at = change.at;
  }
  for (const f of MOVABLE) {
    if (!named(change[f])) continue;
    if (item[f] !== change[f]) item.moved = true;
    item[f] = change[f];
  }
  item.link_url = change.link_url || "";
  item.theme = change.theme || "";
  item.note_en = change.note_en || "";
  item.note_ar = change.note_ar || "";
  return item;
}

/**
 * Seven (or however many) days, each with what is on.
 *
 * `dates` are the calendar days the reader is looking at, in their order.
 */
export function buildDays(dates, data) {
  const names = new Map();
  for (const c of data.coaches || []) names.set(c.id, c.name);

  const changeFor = new Map();
  for (const c of data.changes) changeFor.set(c.schedule_id + "|" + c.date, c);

  const slotById = new Map();
  for (const row of data.schedule) slotById.set(row.id, row);

  const week = {
    data: data,
    names: names,
    changeFor: changeFor,
    slotById: slotById,
    publishedFor: groupBy(data.published, (s) => s.date),
    signed: new Set((data.signups || []).map((s) => s.schedule_id + "|" + s.date)),
    coming: data.counts && new Map(data.counts.map((c) => [c.schedule_id + "|" + c.date, c.n])),
    came: data.came && new Map(data.came.n.map((c) => [c.session_id, c.n])),
    today: data.came && data.came.today,
    // Every workout published near this week, grouped by the slot it belongs
    // to. Which one a given day gets is nearestSteps()'s business, per day.
    stepsFor: groupBy(data.nearby || [], (s) => s.schedule_id),
  };
  return dates.map((date) => dayPlan(date, week));
}

/* Rows grouped under a key, each group in the order the rows came. */
function groupBy(rows, keyOf) {
  const out = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    const list = out.get(key) || [];
    list.push(row);
    out.set(key, list);
  }
  return out;
}

/* A slot is on a day when it is on the schedule, or — switched off — when a
   change names that day and does not call it off: the Wadi Hanifa long run
   beside the Shargiyah half marathon on 12 Dec 2026 was made that way, as a
   second option at the same hour without a second slot every Saturday. */
function onThisDay(row, change) {
  return row.active ? true : !!(change && !change.cancelled);
}

/* One day: its standing slots and its published sessions, in time order. */
function dayPlan(date, week) {
  const weekday = weekdayOf(date);
  const sessions = week.publishedFor.get(date) || [];
  // A slot the coach has already published a workout for shows once, as the
  // workout — not twice, as a plan and a workout.
  const taken = new Set(sessions.map((s) => s.schedule_id).filter(Boolean));

  const items = week.data.schedule
    .filter((row) => row.weekday === weekday && !taken.has(row.id) && onThisDay(row, week.changeFor.get(row.id + "|" + date)))
    .map((row) =>
      standingItem(
        row,
        week.changeFor.get(row.id + "|" + date),
        nearestSteps(week.stepsFor.get(row.id), date),
        week.names,
        week.data.window
      )
    )
    .concat(sessions.map((x) =>
      publishedItem(x, week.slotById.get(x.schedule_id), week.names, week.data.window,
        week.changeFor.get(x.schedule_id + "|" + date))
    ));

  items.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  // Whether this athlete has said they are coming. Set here rather than in
  // the two item builders because it is the one field that depends on the
  // date as well as the row, and both kinds answer it the same way: a
  // published session keeps the slot it was published into, so a name put
  // down on Tuesday's slot is still down once the workout goes out.
  for (const item of items) {
    item.registered = !!(item.schedule_id && week.signed.has(item.schedule_id + "|" + date));
    if (week.coming && item.schedule_id) item.coming = week.coming.get(item.schedule_id + "|" + date) || 0;
    if (week.came && date === week.today) item.came = week.came.get(item.id) || 0;
  }
  return { date: date, items: items };
}
