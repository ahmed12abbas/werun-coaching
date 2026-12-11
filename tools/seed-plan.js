/**
 * The eight-week half / full marathon block, and the four-week 5/10k block
 * beside its second month, published against their dates.
 *
 *   node tools/seed-plan.js                              (local dev)
 *   SMOKE_ADMIN_PASSWORD=… node tools/seed-plan.js https://weruncoaching.pages.dev
 *
 * From the coach's sheets (HM_FM_schedule_1.pdf, HM_FM_month2.docx,
 * 5k_month1.docx). Each session goes out once, with the half plan as the
 * session and the full and 5/10k plans beside it (payload_fm, payload_5k),
 * so both groups meet at one place under one code and the app's Home toggle
 * picks which workout a phone shows. The sheet's "Monday" runs twice — Monday
 * evening and Tuesday morning — and Wednesday's easy run both ends of the day.
 * Monday morning, Tuesday evening and Sunday are left to the standing week.
 *
 * Both blocks race on Saturday 12 December, the Sharqiyah half marathon and
 * 5K, then go on into month three (HM_FM_month3 DEC.docx) beside the 5/10k's
 * month two (10k_month2 DEC.docx) from Monday 14 December.
 *
 * Safe to re-run: publishing a slot and date that already has a session
 * rewrites that session rather than adding one. Days already gone are left
 * alone, today included — rewriting one would move its start to the slot's time
 * today, under anybody who already checked in.
 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const BASE = (process.argv[2] || "http://127.0.0.1:4323").replace(/\/+$/, "");
const ADMIN = process.env.SMOKE_ADMIN_PASSWORD || "letmein";
const FIRST_MONDAY = "2026-10-19";
const CLUB_OFFSET = "+03:00"; // Riyadh, no daylight saving

// The real encoder, so these links are the ones the builder would make.
const box = { TextEncoder, TextDecoder, btoa, atob, console, t: (k) => k, I18N: { lang: "en" } };
vm.createContext(box);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/model.js"), "utf8"), box);
const { blankStep, encodeWorkout } = vm.runInContext("({ blankStep, encodeWorkout })", box);

/* ---- step shorthand ---- */
const step = (type, fields) => Object.assign(blankStep(type), fields);
const dist = (m, note) => step("work", { durType: "distance", meters: m, note });
const time = (min, note) => step("work", { durType: "time", seconds: min * 60, note });
const rec = (sec, note) => step("recovery", { durType: "time", seconds: sec, note: note || "jog" });
const lap = (type, note) => step(type, { durType: "open", note });
const rep = (reps, ...steps) => ({ kind: "repeat", reps, steps });
const strides = () => rep(6, dist(100, "stride"), lap("recovery", "walk back"));

// The club's warm up and cool down around every speed session, on the lap
// button — the sheet gives only the main set.
const speed = (...main) => [
  step("warmup", { durType: "open", estSeconds: 900, note: "15 min" }),
  lap("rest", "ABC drills + strides"),
  ...main,
  step("cooldown", { durType: "open", estSeconds: 900, note: "15 min" }),
];
const easy = (min, withStrides) => [time(min, "easy"), ...(withStrides ? [strides()] : [])];
const easyKm = (km, withStrides) => [dist(km * 1000, "easy"), ...(withStrides ? [strides()] : [])];
const long = (min, km) => [time(min, "easy, or " + km + " km")];
// A long run the sheet writes out in kilometres: [km, "easy" | "@HM" | "@FM"]…
const longKm = (...parts) => parts.map(([km, how]) => dist(km * 1000, how));
const race = (m) => [dist(m, "race")];
const HM_M = 21097;
const hills = () =>
  speed(rep(6, dist(100, "hill @best"), lap("recovery", "jog down")), rep(6, dist(200, "hill @best"), lap("recovery", "jog down")));
const hills3 = (n) =>
  rep(n, ...[0.25, 0.5, 0.75].flatMap((m) => [time(m, "hill @best"), lap("recovery", "jog down")]));
const ladderDown = (a, b, c, d) =>
  rep(4, dist(1000, a), rec(120), dist(800, b), rec(120), dist(400, c), rec(90), dist(200, d), rec(90));
const cutback = (p) => [rep(2, dist(800, p), rec(120)), rep(4, dist(400, p), rec(90)), rep(6, dist(200, p), rec(60))];
const progressive = (a, b, c) =>
  rep(2, dist(1500, a), dist(1000, b), dist(500, c), dist(100, "@best"), rec(120, "between sets"));
const ladder = () => [time(4, "@HM"), rec(120), time(6, "@HM"), rec(180), time(8, "@HM"), rec(180)];

/* ---- the sheet, week by week: [name, blocks, note?] for HM, FM, then 5/10k.
   null is "same as the half plan"; month one has no 5/10k column. ---- */
const WEEKS = [
  {
    mon: [
      ["Speed session — 400m ×4 + 200m ×4", speed(rep(4, dist(400, "@10K"), rec(90)), rep(4, dist(200, "@5K"), rec(60)))],
      ["Speed session — 400m ×6 + 200m ×6", speed(rep(6, dist(400, "@10K"), rec(90)), rep(6, dist(200, "@5K"), rec(60)))],
    ],
    wed: [["Easy run — 45 min + strides", easy(45, true)], ["Easy run — 60 min + strides", easy(60, true)]],
    thu: [
      ["Speed session — 1 km ×4 @HM", speed(rep(4, dist(1000, "@HM"), rec(120)))],
      ["Speed session — 1 km ×6 @FM", speed(rep(6, dist(1000, "@FM"), rec(120)))],
    ],
    sat: [["Long run — 65 min / 11 km", long(65, 11)], ["Long run — 75 min / 12 km", long(75, 12)]],
  },
  {
    mon: [
      ["Speed session — 2 min ×4 + 4-6-8 min @HM", speed(rep(4, time(2, "@10K"), rec(60)), ...ladder())],
      ["Speed session — 4-6-8 min @HM ×2", speed(rep(2, ...ladder()))],
    ],
    wed: [["Easy run — 50 min", easy(50)], ["Easy run — 60 min", easy(60)]],
    thu: [["Speed session — Hills 100m ×6 + 200m ×6", hills()], null],
    sat: [["Long run — 70 min / 12 km", long(70, 12)], ["Long run — 90 min / 14 km", long(90, 14)]],
  },
  {
    mon: [
      ["Speed session — 400-800-400 ×3 @10K", speed(rep(3, dist(400, "@10K"), rec(60), dist(800, "@10K"), rec(120), dist(400, "@10K"), rec(180)))],
      ["Speed session — 400-800-400 ×4 @10K", speed(rep(4, dist(400, "@10K"), rec(60), dist(800, "@10K"), rec(120), dist(400, "@10K"), rec(180)))],
    ],
    wed: [["Easy run — 55 min + strides", easy(55, true)], ["Easy run — 60 min + strides", easy(60, true)]],
    thu: [
      ["Speed session — 1.5 km ×4 @HM", speed(rep(4, dist(1500, "@HM"), rec(180)))],
      ["Speed session — 1.5 km ×6 @FM", speed(rep(6, dist(1500, "@FM"), rec(180)))],
    ],
    sat: [["Long run — 75 min / 13 km", long(75, 13)], ["Long run — 1:40 / 16 km", long(100, 16)]],
  },
  {
    // The recovery week.
    mon: [
      ["Speed session — 200m ×10 @10K", speed(rep(10, dist(200, "@10K"), rec(60)))],
      ["Speed session — 200m ×12 @10K", speed(rep(12, dist(200, "@10K"), rec(60)))],
    ],
    wed: [["Easy run — 60 min", easy(60)], null],
    thu: [
      ["Speed session — Fartlek 2 min @HM / 1 min easy ×10", speed(rep(10, time(2, "@HM"), rec(60, "easy")))],
      ["Speed session — Fartlek 2 min @FM / 1 min easy ×12", speed(rep(12, time(2, "@FM"), rec(60, "easy")))],
    ],
    sat: [["Long run — 50 min / 9 km", long(50, 9)], ["Long run — 65 min / 11 km", long(65, 11)]],
  },
  {
    mon: [
      ["Speed session — 2 min ×4 @10K + 4 min ×4 @HM", speed(rep(4, time(2, "@10K"), rec(60)), rep(4, time(4, "@HM"), rec(120)))],
      ["Speed session — 2 min ×6 @10K + 6 min ×3 @FM", speed(rep(6, time(2, "@10K"), rec(60)), rep(3, time(6, "@FM"), rec(180)))],
      [
        "Speed session — 30s ×6 @5K + 1 min ×6 @10K",
        speed(rep(6, time(0.5, "@5K"), rec(60)), rep(6, time(1, "@10K"), rec(120))),
        "Better to do a mile test before starting the program.",
      ],
    ],
    wed: [["Easy run — 60 min", easy(60)], ["Easy run — 10 km", easyKm(10)], ["Easy run — 30 min", easy(30)]],
    thu: [
      ["Speed session — Hills 30s ×12", speed(rep(12, time(0.5, "hill @best"), lap("recovery", "jog down")))],
      null,
      ["Speed session — Hills 30s ×8", speed(rep(8, time(0.5, "hill @best"), lap("recovery", "jog down")))],
    ],
    sat: [
      ["Long run — 14 km, 3 km ×2 @HM", longKm([3, "easy"], [3, "@HM"], [1, "easy"], [3, "@HM"], [4, "easy"]), "Or 1:20 easy."],
      ["Long run — 18 km, 3 km ×3 @FM", longKm([3, "easy"], [3, "@FM"], [1, "easy"], [3, "@FM"], [1, "easy"], [3, "@FM"], [4, "easy"]), "Or 1:50 easy."],
      ["Long run — 45 min / 6 km", long(45, 6)],
    ],
  },
  {
    mon: [
      ["Speed session — 1 km ×6 @HM", speed(rep(6, dist(1000, "@HM"), rec(150)))],
      ["Speed session — 1 km ×8 @FM", speed(rep(8, dist(1000, "@FM"), rec(150)))],
      ["Speed session — 300m ×10 @5K", speed(rep(10, dist(300, "@5K"), rec(90)))],
    ],
    wed: [
      ["Easy run — 10 km + strides", easyKm(10, true)],
      ["Easy run — 12 km + strides", easyKm(12, true)],
      ["Easy run — 30 min + strides", easy(30, true)],
    ],
    thu: [
      ["Speed session — Tempo 20 min @10K", speed(time(20, "tempo @10K"))],
      null,
      ["Speed session — Tempo 3 min ×5 @10K", speed(rep(5, time(3, "tempo @10K"), rec(120)))],
    ],
    sat: [["Long run — 90 min / 15 km", long(90, 15)], ["Long run — 2:00 / 21 km", long(120, 21)], ["Long run — 50 min / 7 km", long(50, 7)]],
  },
  {
    mon: [
      [
        "Speed session — 1 min ×5 @10K, 500m easy, 1 min ×5 @10K",
        speed(rep(5, time(1, "@10K"), rec(60)), step("recovery", { durType: "distance", meters: 500, note: "easy" }), rep(5, time(1, "@10K"), rec(60))),
      ],
      null,
      [
        "Speed session — 1 min ×5 @mile, 500m easy, 1 min ×5 @mile",
        speed(rep(5, time(1, "@mile"), rec(60)), step("recovery", { durType: "distance", meters: 500, note: "easy" }), rep(5, time(1, "@mile"), rec(60))),
      ],
    ],
    wed: [
      ["Easy run — 12 km + strides", easyKm(12, true)],
      ["Easy run — 14 km + strides", easyKm(14, true)],
      ["Easy run — 40 min + strides", easy(40, true)],
    ],
    thu: [
      ["Speed session — Fartlek 4 min @HM / 1 min easy ×6", speed(rep(6, time(4, "@HM"), rec(60, "easy")))],
      ["Speed session — Fartlek 4 min @HM / 1 min easy ×8", speed(rep(8, time(4, "@HM"), rec(60, "easy")))],
      ["Speed session — Fartlek 2 min @5K / 2 min easy ×6", speed(rep(6, time(2, "@5K"), rec(120, "easy")))],
    ],
    sat: [
      ["Long run — 13 km, 4 km ×2 @HM", longKm([2, "easy"], [4, "@HM"], [1, "easy"], [4, "@HM"], [2, "easy"])],
      ["Long run — 15 km, 4 km ×2 @FM", longKm([4, "easy"], [4, "@FM"], [1, "easy"], [4, "@FM"], [2, "easy"])],
      ["Long run — 55 min / 8 km", long(55, 8)],
    ],
  },
  {
    // The second recovery week, and race day.
    mon: [
      ["Speed session — 400m ×4 @10K + 200m ×4 @5K", speed(rep(4, dist(400, "@10K"), rec(90)), rep(4, dist(200, "@5K"), rec(60)))],
      null,
      ["Speed session — 400m ×4 @5K + 200m ×4 @mile", speed(rep(4, dist(400, "@5K"), rec(90)), rep(4, dist(200, "@mile"), rec(60)))],
    ],
    wed: [["Easy run — 45 min", easy(45)], null, ["Easy run — 30 min", easy(30)]],
    thu: [["Easy run — 15 min + strides", easy(15, true)], null, null],
    sat: [["Race day — Sharqiyah HM", race(HM_M)], null, ["Race day — Sharqiyah 5K", race(5000)]],
  },
  // Month three (HM_FM_month3 DEC.docx, weeks 9–12) beside the 5/10k's month
  // two (10k_month2 DEC.docx, its weeks 5–8).
  {
    mon: [
      ["Speed session — 1.6 km ×6 @HM", speed(rep(6, dist(1600, "@HM"), rec(120)))],
      ["Speed session — 1.6 km ×6 @FM", speed(rep(6, dist(1600, "@FM"), rec(120)))],
      ["Speed session — 1.6 km ×4 @10K/5K", speed(rep(4, dist(1600, "@10K/5K"), rec(120)))],
    ],
    wed: [["Easy run — 10 km", easyKm(10)], null, ["Easy run — 60 min", easy(60)]],
    thu: [["Speed session — Hills 15-30-45s ×12", speed(hills3(12))], null, ["Speed session — Hills 15-30-45s ×8", speed(hills3(8))]],
    sat: [
      ["Long run — 18 km, 4 km ×3 @HM", longKm([3, "easy"], [4, "@HM"], [0.5, "easy"], [4, "@HM"], [0.5, "easy"], [4, "@HM"], [2, "easy"])],
      ["Long run — 24 km, 4 km ×4 @FM", longKm([3, "easy"], [4, "@FM"], [1, "easy"], [4, "@FM"], [1, "easy"], [4, "@FM"], [1, "easy"], [4, "@FM"], [2, "easy"])],
      ["Long run — 10 km", longKm([10, "easy"])],
    ],
  },
  {
    mon: [
      ["Speed session — 1k-800-400-200 ×4 @HM", speed(ladderDown("@HM", "@HM", "@HM", "@HM"))],
      ["Speed session — 1k-800-400-200 ×4 @FM", speed(ladderDown("@FM", "@FM", "@FM", "@FM"))],
      ["Speed session — 1k-800 @10K, 400-200 @5K ×4", speed(ladderDown("@10K", "@10K", "@5K", "@5K"))],
    ],
    wed: [["Easy run — 12 km + strides", easyKm(12, true)], null, ["Easy run — 60 min + strides", easy(60, true)]],
    thu: [["Speed session — Tempo 25 min @10K", speed(time(25, "tempo @10K"))], null, null],
    sat: [
      ["Long run — 19 km, 5 km ×2 @HM + 2 km @10K", longKm([3, "easy"], [5, "@HM"], [1, "easy"], [5, "@HM"], [1, "easy"], [2, "@10K"], [2, "easy"])],
      ["Long run — 27 km, 5 km ×3 @FM + 3 km @HM", longKm([3, "easy"], [5, "@FM"], [1, "easy"], [5, "@FM"], [1, "easy"], [5, "@FM"], [1, "easy"], [3, "@HM"], [3, "easy"])],
      ["Long run — 12 km, 3 km ×2 @5K/10K", longKm([3, "easy"], [3, "@5K/10K"], [1, "easy"], [3, "@5K/10K"], [2, "easy"])],
    ],
  },
  {
    mon: [
      ["Speed session — 2 km ×3 @HM + 400m ×6 @10K", speed(rep(3, dist(2000, "@HM"), rec(150)), rep(6, dist(400, "@10K"), rec(90)))],
      ["Speed session — 2 km ×3 @FM + 400m ×6 @10K", speed(rep(3, dist(2000, "@FM"), rec(150)), rep(6, dist(400, "@10K"), rec(90)))],
      ["Speed session — 2 km ×3 @10K/5K + 400m ×6 @5K", speed(rep(3, dist(2000, "@10K/5K"), rec(150)), rep(6, dist(400, "@5K"), rec(90)))],
    ],
    wed: [["Easy run — 14 km + strides", easyKm(14, true)], null, ["Easy run — 60 min + strides", easy(60, true)]],
    thu: [
      ["Speed session — Progressive fartlek 4-3-2 min ×5", speed(rep(5, time(4, "@HM"), time(3, "@10K"), rec(120, "easy")))],
      null,
      ["Speed session — Progressive fartlek 4-3-2 min ×5", speed(rep(5, time(4, "@10K"), time(3, "@5K"), rec(120, "easy")))],
    ],
    sat: [
      ["Long run — 15 km, 10 km @HM", longKm([2.5, "easy"], [10, "@HM"], [2.5, "easy"])],
      ["Long run — 30 km, 10 km ×2 @FM", longKm([5, "easy"], [10, "@FM"], [2.5, "easy"], [10, "@FM"], [2.5, "easy"])],
      ["Long run — 13 km, 5 km @5K/10K", longKm([5, "easy"], [5, "@5K/10K"], [3, "easy"])],
    ],
  },
  {
    // The recovery week.
    mon: [
      ["Speed session — 800m ×2, 400m ×4, 200m ×6 @HM", speed(...cutback("@HM"))],
      ["Speed session — 800m ×2, 400m ×4, 200m ×6 @FM", speed(...cutback("@FM"))],
      ["Speed session — 800m ×2, 400m ×4, 200m ×6 @10K/5K", speed(...cutback("@10K/5K"))],
    ],
    wed: [["Easy run — 8 km + strides", easyKm(8, true)], null, ["Easy run — 5 km + strides", easyKm(5, true)]],
    thu: [
      ["Speed session — Progressive 1.5k-1k-500-100 ×2", speed(progressive("@HM", "@10K", "@5K"))],
      null,
      ["Speed session — Progressive 1.5k-1k-500-100 ×2", speed(progressive("@10K", "@5K", "@mile"))],
    ],
    sat: [["Long run — 12 km easy", longKm([12, "easy"])], ["Long run — 15 km easy", longKm([15, "easy"])], ["Long run — 7 km easy", longKm([7, "easy"])]],
  },
];

/* Which standing slots each line of the sheet goes into: [weekday, morning or
   evening, days after Monday]. Matched on the half of the day, not the minute,
   because the coach retimes slots in /admin and the sheet does not care. */
const SLOTS = {
  mon: [[1, "pm", 0], [2, "am", 1]],
  wed: [[3, "am", 2], [3, "pm", 2]],
  thu: [[4, "am", 3]],
  sat: [[6, "am", 5]],
};
// When a half-day has more than one slot, the one whose standing title fits —
// a Saturday can carry a community run beside the long run.
const LIKE = { mon: /speed/i, wed: /easy/i, thu: /speed/i, sat: /long/i };

const encode = ([name, blocks, note]) =>
  encodeWorkout({ name, date: "", coach: "", note: note || "", units: "km", blocks });

// Today in Riyadh, so a run late in the evening still counts the right day.
const TODAY = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

function addDays(iso, n) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function call(p, payload, retried) {
  const res = await fetch(BASE + p, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(Object.assign({ password: ADMIN }, payload)),
  });
  const data = await res.json().catch(() => ({}));
  // The club password is held to ten tries a minute (lib/crypto.js), and the
  // whole plan is about thirty calls: wait the minute out rather than stop.
  if (res.status === 429 && !retried) {
    console.log("  … the server asked to slow down; waiting a minute");
    await new Promise((r) => setTimeout(r, 61000));
    return call(p, payload, true);
  }
  if (!res.ok) throw new Error(p + " -> HTTP " + res.status + " " + JSON.stringify(data));
  return data;
}

(async () => {
  const slots = (await call("/api/admin/schedule", { action: "list" })).schedule || [];
  const slotAt = (weekday, half, like) => {
    const here = slots.filter((e) => e.weekday === weekday && (e.at < "12:00") === (half === "am"));
    return here.find((e) => like.test(e.title_en || "")) || here[0];
  };
  const placed = new Set(); // date|slot id this run published into

  for (const [w, week] of WEEKS.entries()) {
    const monday = addDays(FIRST_MONDAY, 7 * w);
    console.log("Week " + (w + 1) + " (from " + monday + ")");
    for (const [key, where] of Object.entries(SLOTS)) {
      const [hm, fm, k5] = week[key];
      for (const [weekday, half, offset] of where) {
        const slot = slotAt(weekday, half, LIKE[key]);
        const date = addDays(monday, offset);
        if (date <= TODAY) continue;
        if (!slot) {
          console.log("  ? no " + half + " slot on day " + weekday + " — skipped");
          continue;
        }
        const at = slot.at;
        await call("/api/admin/sessions", {
          action: "publish",
          schedule_id: slot.id,
          date,
          starts_at: new Date(date + "T" + at + ":00" + CLUB_OFFSET).toISOString(),
          points: slot.points,
          name: hm[0],
          payload: encode(hm),
          name_fm: fm ? fm[0] : "",
          payload_fm: fm ? encode(fm) : "",
          name_5k: k5 ? k5[0] : "",
          payload_5k: k5 ? encode(k5) : "",
        });
        placed.add(date + "|" + slot.id);
        console.log("  " + date + " " + at + " [" + slot.title_en + "]  " + hm[0] +
          (fm ? "  |  FM: " + fm[0] : "  (same for FM)") + (k5 ? "  |  5/10k: " + k5[0] : ""));
      }
    }
  }

  // A plan session sitting in a slot this run did not choose is one an earlier
  // run put in the wrong place. Delete refuses a session anybody checked in to.
  const ours = new Set(WEEKS.flatMap((wk) => Object.values(wk).map((pair) => pair[0][0])));
  const last = addDays(FIRST_MONDAY, 7 * WEEKS.length);
  const sessions = (await call("/api/admin/sessions", { action: "list" })).sessions || [];
  for (const x of sessions) {
    if (x.date <= TODAY || x.date >= last || !ours.has(x.name) || placed.has(x.date + "|" + x.schedule_id)) continue;
    try {
      await call("/api/admin/sessions", { action: "delete", id: x.id });
      console.log("  removed a misplaced copy: " + x.date + " " + x.name);
    } catch (e) {
      console.log("  ! could not remove " + x.date + " " + x.name + " (" + e.message + ")");
    }
  }
})().catch((e) => {
  console.error("seed-plan: " + (e.message || e));
  process.exit(1);
});
