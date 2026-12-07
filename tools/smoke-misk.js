/**
 * Misk City Track: the rules and plate on signing up, and the entry QR that
 * only opens at the gate.
 *
 *   node tools/dev.js              (in one terminal)
 *   node tools/smoke-misk.js       (in another)
 *
 * SMOKE_ADMIN_PASSWORD is the club password (default: the .dev.vars one).
 */
const BASE = (process.argv[2] || "http://127.0.0.1:4323").replace(/\/+$/, "");
const ADMIN = process.env.SMOKE_ADMIN_PASSWORD || "letmein";

let failures = 0;

function who() {
  const it = { cookie: "" };
  it.call = async (method, path, body) => {
    const headers = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (it.cookie) headers.cookie = it.cookie;
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set) {
      const m = /werun_s=([^;]*)/.exec(set);
      if (m) it.cookie = m[1] ? "werun_s=" + m[1] : "";
    }
    let data = null;
    try {
      data = await res.json();
    } catch (e) {}
    return { status: res.status, data };
  };
  return it;
}

function check(name, ok, detail) {
  console.log((ok ? "PASS " : "FAIL ") + name + (ok || !detail ? "" : "  -> " + JSON.stringify(detail).slice(0, 240)));
  if (!ok) failures++;
}

// The club's own day, so the "on the night only" rule lets the test in.
const riyadh = new Date(Date.now() + 3 * 3600000);
const today = riyadh.toISOString().slice(0, 10);
const GATE = { lat: 24.705836, lng: 46.578396 };
// A tiny real picture, as the browser's shrinkPhoto would send it.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

(async () => {
  const stamp = Date.now().toString(36);
  const anon = who();
  const sara = who();
  const omar = who();
  const admin = (path, p) => anon.call("POST", path, Object.assign({ password: ADMIN }, p));

  for (const [it, name] of [[sara, "Sara"], [omar, "Omar"]]) {
    const r = await it.call("POST", "/api/auth/signup", { name, email: name.toLowerCase() + "+" + stamp + "@example.invalid", password: "correct-horse-" + stamp });
    check("athlete " + name, r.status === 200, r);
  }

  let r = await admin("/api/admin/schedule", {
    action: "save",
    entry: {
      weekday: riyadh.getUTCDay(), at: "23:50", active: 1, points: 10,
      title_en: "Misk test " + stamp, title_ar: "تجربة مسك",
      place_en: "Misk City Track", place_ar: "مضمار مدينة مسك",
    },
  });
  const slot = ((r.data && r.data.schedule) || []).find((e) => e.title_en === "Misk test " + stamp);
  check("a Misk slot tonight", !!slot, r);

  /* ---- signing up asks for the rules ---- */
  r = await sara.call("POST", "/api/signups", { action: "join", schedule_id: slot.id, date: today });
  check("no yes to the rules, no signup", r.status === 400 && r.data.error === "rules-needed", r);

  r = await sara.call("POST", "/api/signups", { action: "join", schedule_id: slot.id, date: today, rules: true, plate: "  ABC   1234<script>" });
  check("rules read, plate given: signed up", r.status === 200 && r.data.registered === true, r);

  r = await sara.call("POST", "/api/signups", { action: "join", schedule_id: slot.id, date: today, rules: true, plate: "XYZ 9" });
  check("signing up again changes the plate", r.status === 200, r);

  /* ---- the admin's side ---- */
  r = await sara.call("POST", "/api/admin/misk", {});
  check("an athlete cannot read the admin card", r.status === 401 || r.status === 403, r);

  r = await admin("/api/admin/misk", { action: "upload", data: "data:text/html;base64,PGI+" });
  check("only a picture is kept", r.status === 400, r);

  r = await admin("/api/admin/misk", { action: "upload", data: PNG });
  check("the admin uploads this week's QR", r.status === 200 && r.data.img === PNG, r);
  const mine = ((r.data && r.data.coming) || []).find((c) => c.name === "Sara");
  check("…and sees Sara's plate, cleaned and updated", !!mine && mine.plate === "XYZ 9", r.data && r.data.coming);

  /* ---- the QR at the gate ---- */
  const at = (p) => Object.assign({ schedule_id: slot.id, date: today, acc: 10 }, p);
  r = await omar.call("POST", "/api/misk/entry", at(GATE));
  check("not signed up: no QR", r.status === 403 && r.data.error === "entry-not-signed", r);

  r = await sara.call("POST", "/api/misk/entry", at({ lat: 24.7136, lng: 46.6753 }));
  check("across town: no QR, and how far", r.status === 403 && r.data.error === "entry-far" && r.data.m > 5000, r);

  r = await sara.call("POST", "/api/misk/entry", at({ lat: GATE.lat + 0.002, lng: GATE.lng }));
  check("~220 m from the gate: the QR", r.status === 200 && r.data.img === PNG, r);

  r = await sara.call("POST", "/api/misk/entry", at({ lat: GATE.lat, lng: GATE.lng, date: "2020-01-01" }));
  check("another day: no QR", r.status === 403 && r.data.error === "entry-not-today", r);

  r = await admin("/api/admin/misk", { action: "remove" });
  r = await sara.call("POST", "/api/misk/entry", at(GATE));
  check("taken down: nothing to show", r.status === 404 && r.data.error === "no-entry-code", r);

  // Leave the club's calendar as it was.
  await admin("/api/admin/schedule", { action: "delete", id: slot.id });

  console.log(failures ? "\n" + failures + " failed" : "\nall passed");
  process.exit(failures ? 1 : 0);
})();
