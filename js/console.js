"use strict";

/* =========================================================================
   The coach's screens, the parts both of them need.

   Two pages sit on this: admin.html, which runs the club, and coach.html,
   which only shows what is happening — the head count, the code at the
   track, and who scanned it. There is no bundler here, so this is a plain
   script loaded before each page's own, and everything shares one global
   scope the way index.html's scripts do.

   Each page defines its own load(pw): renderLogin() calls it once the coach
   is through the door, and that is the only thing the two pages differ on
   at this level.

   Every string here goes through t(), the same table the athlete app uses.
   /coach draws in whichever language the reader picked; /admin pins English
   (it sets I18N.lang itself), because its own two thousand lines are English
   and half a translated page is worse than none.
   ========================================================================= */

var app = document.getElementById("app");

/* The password is only ever held here, in memory, for as long as this tab
   stays on the page. Nothing goes into storage, so a reload asks again --
   the right trade for a laptop a club shares. */
var password = null;

function el(tag, attrs) {
  var n = document.createElement(tag);
  attrs = attrs || {};
  for (var k in attrs) putAttr(n, k, attrs[k]);
  for (var i = 2; i < arguments.length; i++) putKid(n, arguments[i]);
  return n;
}

/* One attribute, written as it comes: `class` is the property, `on…` is a
   listener, and anything else — null and false included — is its own text.
   Not the app's el(): that one skips null and false and knows `html`. */
function putAttr(n, k, v) {
  if (k === "class") n.className = v;
  else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), v);
  else n.setAttribute(k, v);
}

/* What a refused sign-in says: the two answers a coach can act on, in words,
   and anything else with its status and code to read out over the phone. */
function signInFailure(status, code) {
  if (code === "bad-login") return t("cBadLogin");
  if (code === "too-often") return t("cErrTooOften");
  return t("cErrServer", { status: status, code: code || "?" });
}

/* A coach, or an admin who does not coach. Before 0010 there is no is_admin,
   and the role alone lets every coach in — the same answer the Worker gives
   in that window. */
function isStaffUser(u) {
  return !!(u && (u.role === "coach" || u.is_admin));
}

/* A child, or an array of them one level deep. Only null and undefined are
   skipped; the browser's own append would write them as words. */
function putKid(n, c) {
  if (c == null) return;
  if (!Array.isArray(c)) {
    n.append(c);
    return;
  }
  for (var j = 0; j < c.length; j++) if (c[j] != null) n.append(c[j]);
}

/* Every console call goes through here, so the coach's login and the club
   password are one decision made in one place rather than in nine. When a
   coach is logged in nothing sends a password at all; the browser carries the
   cookie and the Worker recognises it. */
/* One sentence per code the Worker sends, in the reader's language. Anything
   not in here is a code nobody wrote a sentence for, and says so with its
   number -- which is what a coach reads out over the phone. */
var SAYS = {
  "no-db": "cErrNoDb",
  "has-checkins": "cErrHasCheckins",
  "bad-password": "cErrBadPassword",
  "not-admin": "cErrNotAdmin",
  "not-yourself": "cErrNotYourself",
  "too-often": "cErrTooOften",
  "qr-off": "cErrQrOff",
  "called-off": "cErrCalledOff",
  "not-configured": "cErrNotConfigured",
  "need-location": "e_need-location",
  "too-far": "e_too-far",
  "coach-login": "cErrCoachLogin",
  "not-yet": "cErrNotYet",
  "already": "cErrAlready",
  "asked": "cErrAsked",
  "no-table": "cErrNoTable",
  "decided": "cErrDecided",
  "bad-color": "cErrBadColor"
};

/* Whether /admin has turned the meeting-point check on, learned from
   whichever /api/admin/sessions answer last carried the key (the "list" and
   "open" actions both do) — there is no other moment before qrScreen draws
   to ask separately. Off until told otherwise, matching the setting's own
   default, so a club that has never turned this on never sees a location
   prompt at all. */
var LOCATION_REQUIRED = false;

/* An Error that still says which code the Worker sent, so a caller can tell
   "nobody is logged in here yet" from "the database is missing". */
function coded(code, message) {
  var e = new Error(message);
  e.code = code;
  return e;
}

function api(route, payload) {
  var body = Object.assign({}, payload);
  if (password) body.password = password;
  return fetch(route, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body)
  }).then(function (res) {
    return res.json()["catch"](function () { return {}; }).then(function (data) {
      if (res.ok) {
        if (typeof data.location_required === "boolean") LOCATION_REQUIRED = data.location_required;
        return data;
      }
      var said = SAYS[data.error];
      if (said) throw coded(data.error, t(said));
      var err = new Error(t("cErrServer", { status: res.status, code: data.error || "?" }));
      err.code = data.error;
      throw err;
    });
  });
}

function renderLogin(message) {
  app.textContent = "";

  /* The coach's own account. */
  var email = el("input", { type: "email", autocomplete: "username", placeholder: "you@example.com" });
  var pw = el("input", { type: "password", autocomplete: "current-password", placeholder: t("cPassword"),
    onkeydown: function (e) { if (e.key === "Enter") signIn(); } });
  var signBtn = el("button", { class: "btn primary", onclick: function () { signIn(); } }, t("cSignIn"));
  var signErr = el("p", { class: "err", style: "display:none" });

  function signIn() {
    if (!email.value || !pw.value) return;
    signBtn.disabled = true;
    signErr.style.display = "none";
    fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ email: email.value.trim(), password: pw.value })
    }).then(function (res) {
      return res.json()["catch"](function () { return {}; }).then(function (d) {
        if (!res.ok) throw new Error(signInFailure(res.status, d.error));
        // Coach or admin gets through the door here; which screens open
        // behind it is the Worker's call, not this form's.
        if (!isStaffUser(d.user)) throw new Error(t("cNotStaff"));
        return d;
      });
    }).then(function () {
      password = null; // the cookie is the credential from here on
      load(null)["catch"](function (e) { renderLogin(e.message); });
    })["catch"](function (e) {
      signBtn.disabled = false;
      signErr.textContent = e.message;
      signErr.style.display = "";
    });
  }

  /* The club password: the way in before there is a coach, and the way back
     in if the coach ever loses their account. */
  var input = el("input", {
    type: "password",
    autocomplete: "current-password",
    placeholder: t("cClubPassword"),
    onkeydown: function (e) { if (e.key === "Enter") go(); }
  });
  var btn = el("button", { class: "btn", onclick: function () { go(); } }, t("cUnlock"));

  function go() {
    if (!input.value) return;
    btn.disabled = true;
    load(input.value)["catch"](function (e) {
      renderLogin(e.message);
      var next = app.querySelector("input");
      if (next) next.focus();
    });
  }

  app.append(
    el("div", { class: "card" },
      el("div", { class: "ways" },
        el("div", { class: "way first" },
          el("h3", {}, t("cSignIn")),
          el("p", {}, t("cSignInLead")),
          el("div", { class: "row" },
            el("div", {}, el("label", {}, t("cEmail")), email),
            el("div", {}, el("label", {}, t("cPassword")), pw),
            el("div", { style: "flex:0 0 auto" }, signBtn)),
          signErr),
        el("div", { class: "way" },
          el("h3", {}, t("cOrClub")),
          el("p", {}, t("cOrClubLead")),
          el("div", { class: "row" },
            el("div", {}, el("label", {}, t("cClubPassword")), input),
            el("div", { style: "flex:0 0 auto" }, btn)))),
      message ? el("p", { class: "err" }, message) : null)
  );
  email.focus();
}

/*
 * First paint. The cookie is tried before the form is drawn: a coach who
 * tapped through from the app's Me screen is already logged in, and asking
 * for a password at the gate is the friction this page exists to remove.
 *
 * A refusal that is only "no password was sent" drops quietly to the form.
 * Anything else — no database, not an admin — is worth saying out loud.
 */
function consoleBoot() {
  app.textContent = "";
  app.append(el("p", { class: "muted small" }, t("cOpening")));
  load(null)["catch"](function (e) {
    renderLogin(e.code === "bad-password" || e.code === "not-configured" ? null : e.message);
  });
}

/* The reader's language, or their browser's when it is English: the club's
   English is not necessarily en-GB, and only Arabic needs saying. */
function consoleLocale() {
  return I18N.lang === "ar" ? "ar" : undefined;
}

/* ---- dates, arithmetic rather than wording ----

   The formatting helpers below (stamp, dayStamp, dayHeading) turn an instant
   into words. These two turn one date into another, and they live here for
   the reason everything else does: there is no bundler, and a second copy is
   a second thing to keep in step. Both pages had their own — admin.html had
   three of the same weekday sum — and the club's Sunday-start week was
   written out once per copy.

   The date a session carries is a wall-clock day in one city, never an
   instant, so this is the local Y-M-D and deliberately not toISOString(),
   which would answer in UTC and hand back yesterday for anything before
   03:00 Riyadh. */
function isoDate(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") +
    "-" + String(d.getDate()).padStart(2, "0");
}

/* The next date a weekday falls on, today included — because the morning the
   coach is at the track holding the phone up is the one they mean. */
function nextOfWeekday(weekday) {
  var d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + ((weekday - d.getDay() + 7) % 7));
  return isoDate(d);
}

/* The club's week, Sunday first: it runs Sunday to Thursday and rests on
   Friday, so a Monday-first week would cut its opening session off from the
   rest. The same rule clubWeekStart() keeps on the server. */
function clubWeekDates() {
  var d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  var out = [];
  for (var i = 0; i < 7; i++) {
    out.push(isoDate(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function stamp(iso) {
  if (!iso) return null;
  var d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleString(consoleLocale(), {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit"
  });
}

/* Where this phone is, for the Worker to check against the meeting point.
   Only called when LOCATION_REQUIRED says the admin turned the check on, so
   a club that has not sees no prompt at all. Resolves to {} on any refusal
   or absence rather than rejecting — the Worker decides whether that
   matters. A copy of the one in js/app.js: the two pages share no script
   this belongs in. */
function here() {
  return new Promise(function (ok) {
    if (!navigator.geolocation) return ok({});
    navigator.geolocation.getCurrentPosition(function (p) {
      ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy });
    }, function () { ok({}); }, { enableHighAccuracy: true, maximumAge: 60000, timeout: 10000 });
  });
}

/* ---- the code on the screen ----
   A fresh code every thirty seconds, drawn by js/qr.js rather than fetched,
   so it keeps working when the track has no signal to speak of. The bar
   underneath is the slot running out; the number is who has scanned so far,
   which is the thing a coach actually watches. */
function qrScreen(session) {
  var img = el("div", { class: "code" });
  var count = el("p", { class: "qr-count" }, "0");
  var sub = el("p", { class: "qr-sub" }, t("cScanIt"));
  var bar = el("i", {});
  var screen = el("div", { class: "qr-screen" },
    el("button", { class: "qr-close", onclick: close_ }, t("cDone")),
    el("h2", { class: "qr-name" }, session.name),
    img,
    el("div", { class: "qr-bar" }, bar),
    count, sub);

  var timer = null, tick = null, lock = null, dead = false;
  document.body.append(screen);
  // The coach is holding the phone up; letting it sleep mid-session is the
  // one failure that loses everybody's check-in.
  if (navigator.wakeLock && navigator.wakeLock.request) {
    navigator.wakeLock.request("screen").then(function (l) { lock = l; })["catch"](function () {});
  }

  function close_() {
    dead = true;
    clearTimeout(timer); clearInterval(tick);
    if (lock && lock.release) { try { lock.release(); } catch (e) {} }
    screen.remove();
  }
  document.addEventListener("keydown", function esc(e) {
    if (e.key === "Escape") { close_(); document.removeEventListener("keydown", esc); }
  });

  function refresh() {
    if (dead) return;
    (LOCATION_REQUIRED ? here() : Promise.resolve({})).then(function (at) {
      return api("/api/admin/qr", Object.assign({ id: session.id }, at));
    }).then(function (d) {
      if (dead) return;
      img.innerHTML = qrSvg(d.url, "M");
      count.textContent = String(d.came || 0);
      sub.textContent = d.open ? t("cScanIt") : t("cCheckinShut");
      sub.className = "qr-sub" + (d.open ? "" : " qr-shut");

      // The bar empties over the life of the slot, and the next code is
      // fetched as it runs out.
      var left = Math.max(1, d.seconds);
      var span = 30;
      bar.style.transition = "none";
      bar.style.width = Math.round((left / span) * 100) + "%";
      clearInterval(tick);
      tick = setInterval(function () {
        left -= 1;
        bar.style.transition = "width .95s linear";
        bar.style.width = Math.max(0, Math.round((left / span) * 100)) + "%";
      }, 1000);
      timer = setTimeout(refresh, d.seconds * 1000 + 200);
    })["catch"](function (e) {
      if (dead) return;
      img.textContent = "";
      img.append(el("p", { class: "err" }, e.message));
      timer = setTimeout(refresh, 5000);
    });
  }
  refresh();
}

/* The light switch and the language switch, the same two the athlete app
   carries. Drawn here rather than borrowed from js/brand.js: that one wants
   the app's el(), which understands an `html` attribute this one does not,
   and two buttons are smaller than the difference.

   `rerender` is the page redrawing itself from what it already has: neither
   toggle refetches anything. */
function consoleTools(rerender) {
  var lang = el("button", {
    class: "tool text",
    title: t("langLabel"),
    "aria-label": t("langLabel"),
    onclick: function () { I18N.toggle(); rerender(); }
  }, t("langShort"));

  return el("div", { class: "brand-tools" }, themeTool(rerender), lang);
}

/* The light switch alone, for /admin, which is English and so has no
   language switch beside it. `after` redraws whatever shows the button. */
function themeTool(after) {
  var dark = Theme.current() === "dark";
  var moon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>';
  var sun = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4' +
    'm11.4 11.4 1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';

  var light = el("button", {
    class: "tool",
    title: dark ? t("themeLight") : t("themeDark"),
    "aria-label": dark ? t("themeLight") : t("themeDark"),
    onclick: function () { Theme.toggle(); after(); }
  });
  light.innerHTML = dark ? sun : moon;
  return light;
}

/* ---- the dashboard ----
   How many athletes came: this week as a bar a day, every week as a circle.
   Both pages draw the same two cards. */

/** "Sun 31 Aug", the way a coach reads a date rather than 2026-08-31. */
function dayStamp(iso) {
  var d = new Date(String(iso) + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(consoleLocale(), { weekday: "short", day: "numeric", month: "short" });
}

/** "Sunday 6 September" — the heading a day of the week gets. */
function dayHeading(iso) {
  var d = new Date(String(iso) + "T00:00:00");
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(consoleLocale(), { weekday: "long", day: "numeric", month: "long" });
}

/* This week's head count, big, and a bar a day under it. Tapping a day
   lists its sessions and how many came to each; today is open to start.
   Shared by /coach and /admin, which passes no `week`. */
function athletesCard(stats, week) {
  var dates = clubWeekDates();
  var latest = (stats.weeks || [])[0];
  var mine = latest && latest.start === dates[0] ? latest : { total: 0, sessions: [] };
  var byDay = dates.map(function (d) {
    return mine.sessions.filter(function (s) { return s.date === d; });
  });
  var sums = byDay.map(function (list) {
    return list.reduce(function (n, s) { return n + (s.came || 0); }, 0);
  });
  var peak = Math.max.apply(null, sums.concat(1));
  var today = isoDate(new Date());
  var detail = el("div", { class: "day-detail" });
  var bars = el("div", { class: "daybars" });
  var buttons = [];

  var iv = stats.intervals;
  var ivChip = iv ? el("button", { type: "button", class: "chip chip-btn", "aria-pressed": "false" }, iv.syncing == null
    ? t("cChipIntervals", { n: iv.connected })
    : t("cChipIntervalsSync", { n: iv.connected, s: iv.syncing })) : null;

  function pick(i) {
    buttons.forEach(function (b, j) { b.setAttribute("aria-pressed", i === j ? "true" : "false"); });
    if (ivChip) ivChip.setAttribute("aria-pressed", "false");
    detail.textContent = "";
    detail.append(el("h3", {}, dayHeading(dates[i])));
    if (!byDay[i].length) return detail.append(el("p", { class: "muted small", style: "margin:0" }, t("cNoSessionsDay")));
    byDay[i].forEach(function (s) {
      detail.append(el("div", { class: "dd-row" }, el("span", { dir: "auto" }, s.name), el("b", {}, String(s.came || 0))));
    });
  }

  dates.forEach(function (d, i) {
    var b = el("button", { type: "button", class: "dbar" + (d === today ? " today" : ""), "aria-label": dayHeading(d) + ": " + sums[i] },
      el("span", { class: "dbar-n" }, sums[i] ? String(sums[i]) : ""),
      el("span", { class: "dbar-col" }, el("i", { style: "height:" + Math.round((sums[i] / peak) * 100) + "%" })),
      el("span", { class: "dbar-d" }, new Date(d + "T00:00:00").toLocaleDateString(consoleLocale(), { weekday: "short" })));
    b.addEventListener("click", function () { pick(i); });
    buttons.push(b);
    bars.append(b);
  });
  pick(Math.max(0, dates.indexOf(today)));

  // The chip opens in the same place a day does: a meter of linked athletes
  // filled to the share that synced this week. Tapped again, back to today.
  if (ivChip) ivChip.addEventListener("click", function () {
    if (ivChip.getAttribute("aria-pressed") === "true") return pick(Math.max(0, dates.indexOf(today)));
    buttons.forEach(function (b) { b.setAttribute("aria-pressed", "false"); });
    ivChip.setAttribute("aria-pressed", "true");
    detail.textContent = "";
    detail.append(el("h3", {}, "Intervals.icu"));
    if (iv.syncing != null) {
      var share = iv.connected ? Math.round((iv.syncing / iv.connected) * 100) : 0;
      detail.append(el("div", { class: "iv-meter" }, el("i", { style: "width:" + share + "%" })));
    }
    detail.append(el("div", { class: "dd-row" }, el("span", {}, t("cIvLinked")), el("b", {}, String(iv.connected))));
    if (iv.syncing != null) {
      detail.append(el("div", { class: "dd-row" }, el("span", {}, t("cIvSyncing")), el("b", {}, String(iv.syncing))),
        el("div", { class: "dd-row" }, el("span", {}, t("cIvQuiet")), el("b", {}, String(iv.connected - iv.syncing))));
    }
    detail.append(el("p", { class: "muted small", style: "margin:6px 0 0" }, t("cIvNote")));
  });

  return el("div", { class: "card athletes" },
    el("div", { class: "ath-head" },
      el("div", {}, el("b", { class: "ath-n" }, String(mine.total)), el("span", { class: "ath-l" }, t("cSumCame"))),
      // /coach knows today's sign-ups from its week; /admin has no week, so it
      // says how many sessions have run.
      el("div", { class: "ath-chips" },
        week ? el("span", { class: "chip" }, t("cChipToday", { n: week.comingToday })) : null,
        el("span", { class: "chip" }, t("cChipSessions", { n: week ? week.count : mine.sessions.length })),
        ivChip)),
    bars, detail);
}

/* The last eight weeks as bars, oldest to newest, drawn like this week's
   days above it so the two cards read the same way. Tapping a week lists its
   sessions, a day and a count a line; the newest is open to start. */
function weeksCard(weeks) {
  weeks = weeks.slice(0, 8).reverse();
  var peak = Math.max.apply(null, weeks.map(function (w) { return w.total; }).concat(1));
  var bars = el("div", { class: "daybars", style: "grid-template-columns:repeat(" + weeks.length + ",minmax(0,1fr))" });
  var detail = el("div", { class: "day-detail" });
  var buttons = [];

  function pick(i) {
    buttons.forEach(function (b, j) { b.setAttribute("aria-pressed", i === j ? "true" : "false"); });
    var w = weeks[i];
    detail.textContent = "";
    detail.append(el("h3", {}, t("cWeekOfN", { date: dayStamp(w.start), n: w.total })));
    if (!w.sessions.length) return detail.append(el("p", { class: "muted small", style: "margin:0" }, t("cNoSessionsDay")));
    w.sessions.slice().sort(function (a, b) { return a.starts_at < b.starts_at ? -1 : 1; }).forEach(function (s) {
      var wd = new Date(s.date + "T00:00:00").toLocaleDateString(consoleLocale(), { weekday: "short" });
      detail.append(el("div", { class: "dd-row" },
        el("span", { dir: "auto" }, el("span", { class: "muted" }, wd + " · "), s.name),
        el("b", {}, String(s.came || 0))));
    });
  }

  weeks.forEach(function (w, i) {
    var b = el("button", { type: "button", class: "dbar", "aria-label": dayStamp(w.start) + ": " + w.total },
      el("span", { class: "dbar-n" }, String(w.total)),
      el("span", { class: "dbar-col" }, el("i", { style: "height:" + Math.round((w.total / peak) * 100) + "%" })),
      el("span", { class: "dbar-d" }, new Date(w.start + "T00:00:00").toLocaleDateString(consoleLocale(), { day: "numeric", month: "numeric" })));
    b.addEventListener("click", function () { pick(i); });
    buttons.push(b);
    bars.append(b);
  });
  pick(weeks.length - 1);
  return el("div", { class: "card" }, el("h2", {}, t("cEveryWeek")), bars, detail);
}

/* ---- folding the page up ----
   Thirteen cards open at once is a page nobody scrolls to the bottom of, and
   at the track a coach wants one of them. Every card shuts behind its own
   heading; the head count above keeps its `keep` class and stays open. */
function foldCards(root) {
  var cards = root.querySelectorAll(".card:not(.keep)");
  for (var i = 0; i < cards.length; i++) foldCard(cards[i]);
}

function foldCard(card) {
  if (card.classList.contains("fold")) return;
  var head = card.firstElementChild;
  if (!head) return;
  // A card whose first child is not its heading has nothing to fold behind.
  var h = head.tagName === "H2" ? head : head.querySelector("h2");
  if (!h) return;
  card.classList.add("fold");
  var btn = el("button", {
    class: "fold-btn",
    type: "button",
    "aria-expanded": "false",
    onclick: function () {
      var open = !card.classList.contains("open");
      card.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    }
  });
  h.parentNode.insertBefore(btn, h);
  btn.append(h);
}

/* ---- the row that is happening now ----
   The same glow the athlete's week lights up with, on the same clock: a
   quarter of an hour before the start until check-in shuts. The two screens
   have to agree, or the coach's phone and the athlete's disagree about which
   session is the one in front of them. */
var HOT_BEFORE = 15 * 60000;

function markHot(node) {
  var at = String(node.dataset.hot).split(",");
  var now = Date.now();
  node.classList.toggle("hot", now >= Number(at[0]) - HOT_BEFORE && now <= Number(at[1]));
}

/* One timer for the page rather than one per row. */
var hotTicker = null;
function hotClock(root) {
  clearInterval(hotTicker);
  function tick() {
    var rows = root.querySelectorAll("[data-hot]");
    if (!rows.length) return clearInterval(hotTicker);
    for (var i = 0; i < rows.length; i++) markHot(rows[i]);
  }
  tick();
  hotTicker = setInterval(tick, 30000);
}
