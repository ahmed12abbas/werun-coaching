"use strict";

/* =========================================================================
   WE RUN Coaching — the athlete app (app.html).

   One page, hash routes:
     #/login  #/signup            anyone
     #/home                       where the app opens: this week against your
                                  goal, what you are down for, what is left
     #/week   #/week/2026-09-07   the plan, one week at a time   (logged in)
     #/plan/<slot>/<date>         one standing session, at a glance
     #/session/<id>               one session, in full
     #/c/<id>/<slot>/<sig>        what the coach's QR code points at
     #/points                     total, streak, history, the club board
     #/feed                       what the coach has written for the club
     #/verify/<token>             the link in the confirmation email
     #/reset  #/reset/<token>     ask for a new password, then set it
     #/store                      the club shop
     #/order/<id>                 where Stripe sends them back to
     #/me                         name, language, password, log out — normally
                                  opened as a sheet from the badge in the
                                  corner, and still its own address for the
                                  links that point at it

   Everything visible goes through t() in js/i18n.js. The header comes from
   brandBar() like the link page, and its language and theme toggles call
   appBoot() again, so there is one code path that draws the app.
   ========================================================================= */

/* ---------- routing ------------------------------------------------------ */

const PUBLIC_ROUTES = ["login", "signup", "c", "verify", "reset"];

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  return { name: parts[0] || "", args: parts.slice(1) };
}

function go(path) {
  const next = "#/" + path;
  if (location.hash === next) render();
  else location.hash = next;
}

/** First paint: find out who is here, then draw. Also what the toggles call. */
async function appBoot() {
  const app = $("#app");
  if (Auth.user === undefined) {
    app.textContent = "";
    if (headerNode) headerNode.remove();
    app.append(brandBar(null, appBoot), el("p", { class: "muted small" }, t("aLoading")));
    await Auth.load();
  }
  // The language toggle is the athlete's choice for every device, so it
  // follows them to the account. Quietly: the page has already switched.
  if (Auth.user && Auth.user.lang !== I18N.lang) Auth.update({ lang: I18N.lang }).catch(() => {});
  render();
  if (Auth.user) {
    checkFeedGlow();
    maybeNewsPopup();
  }
}

/* ---------- a post the coach wants seen pops up once a day ----------------
   Per device, like the News glow: the last post shown and the day it was shown
   on, kept in localStorage. A different post the same day still shows, since
   the coach has just said something new; the same one waits for tomorrow. With
   storage refused it never shows, rather than on every single open. */
const POPUP_KEY = "werun.newsPopup";

function maybeNewsPopup() {
  API.get("/api/feed")
    .then((d) => {
      const p = (d.posts || []).find((x) => x.popup);
      if (!p || meSheet) return;
      const now = new Date();
      const mark = p.id + "|" + now.getFullYear() + "-" + (now.getMonth() + 1) + "-" + now.getDate();
      try {
        if (localStorage.getItem(POPUP_KEY) === mark) return;
        localStorage.setItem(POPUP_KEY, mark);
      } catch (e) {
        return;
      }
      openSheet(
        side(p, "title"),
        el(
          "div",
          { class: "stack post", dir: "auto" },
          el("div", { class: "post-head" }, published(p.published_at)),
          postTitle(p),
          p.photo_url ? el("img", { class: "post-photo", src: p.photo_url, alt: "" }) : null,
          el("div", { class: "post-body" }, written(side(p, "body"))),
          el("button", { class: "btn primary block", type: "button", onclick: () => { closeMe(); go("feed"); } }, t("navFeed2"))
        )
      );
    })
    .catch(() => {});
}

/* ---------- an unseen post lights the News tab -----------------------------

   Per device, not per account: the same /api/feed call the News tab itself
   makes (API.get memoizes it 30s, so this costs nothing extra when they then
   tap in), compared against the newest thing they have actually opened News
   to see. No server change, no new table — just a clock kept in
   localStorage, cleared the moment SCREENS.feed below draws that content. */
const FEED_SEEN_KEY = "werun.feedSeen";

function feedSeenAt() {
  try {
    return Number(localStorage.getItem(FEED_SEEN_KEY)) || 0;
  } catch (e) {
    return 0;
  }
}

function newestFeedAt(tips, posts) {
  const stamps = (posts || [])
    .map((p) => p.published_at)
    .concat((tips || []).map((a) => a.updated || a.created))
    .map((s) => Date.parse(s))
    .filter(Number.isFinite);
  return stamps.length ? Math.max(...stamps) : 0;
}

function feedTab() {
  return document.querySelector('.appnav a[href="#/feed"]');
}

function checkFeedGlow() {
  API.get("/api/feed")
    .then((d) => {
      const tab = feedTab();
      if (tab && newestFeedAt(d.tips, d.posts) > feedSeenAt()) tab.classList.add("glow");
    })
    .catch(() => {});
}

/** Called once News has actually drawn what came back, so the tap that opens
 * it is also the tap that clears it. */
function markFeedSeen(tips, posts) {
  try {
    localStorage.setItem(FEED_SEEN_KEY, String(newestFeedAt(tips, posts) || Date.now()));
  } catch (e) {}
  const tab = feedTab();
  if (tab) tab.classList.remove("glow");
}

/* A code scanned by someone not logged in yet.

   The link is held for exactly as long as it takes them to log in or join,
   in sessionStorage so it dies with the tab, and then replayed. Without this
   a first-time athlete at the track scans, meets a login form, and loses the
   code — which by the time they are back has expired anyway. */
const PENDING = "werun.checkin";

// The whole route, so a shared news link (#/feed/tip:<id>) survives a login too.
function stashCheckin(r) {
  try {
    sessionStorage.setItem(PENDING, [r.name].concat(r.args).join("/"));
  } catch (e) {}
}

function takeCheckin() {
  try {
    const v = sessionStorage.getItem(PENDING);
    sessionStorage.removeItem(PENDING);
    return v;
  } catch (e) {
    return null;
  }
}

/** After a login, go where they were headed rather than to the home screen. */
function afterLogin() {
  const pending = takeCheckin();
  go(pending || "home");
}

function goHomeFresh() {
  location.hash = "#/home";
  location.reload();
}

/* Where a route sends somebody instead of drawing, or null to draw it. */
function redirectFor(r, user) {
  if (!user) {
    // A shared article or post is read as it is (sharedItem); the login is at its foot.
    if (r.name === "feed" && /^(tip|post):/.test(r.args[0] || "")) return null;
    // A code scanned or a post shared to a stranger: keep it, then ask who they are.
    if (r.name === "c" || (r.name === "feed" && r.args.length)) {
      stashCheckin(r);
      return "login";
    }
    return PUBLIC_ROUTES.includes(r.name) ? null : "login";
  }
  // verify and reset are reachable logged in as well as out: an athlete who
  // is already signed in still clicks the link in their mail.
  return r.name === "login" || r.name === "signup" || !r.name ? "home" : null;
}

/* The mark goes home, and reloads on the way: one tap out of anything. */
function wireHomeMark(bar) {
  const mark = bar.querySelector(".brand-mark");
  if (!mark) return;
  mark.setAttribute("role", "button");
  mark.setAttribute("tabindex", "0");
  mark.setAttribute("title", t("navHome"));
  mark.addEventListener("click", goHomeFresh);
  mark.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goHomeFresh(); }
  });
}

/* The mark in the middle, the badge in the corner it starts from — left in
   English, right in Arabic, because the row turns round with the page. It is
   prepended rather than passed as brandBar's trailing node so that the three
   of them (badge, mark, toggles) are the three columns `.appbar` lays out;
   the link page's own bar is untouched. Me is a sheet over whatever you were
   reading rather than a tab you leave the club to visit. */
function appTop(route, user) {
  const bar = brandBar(null, appBoot);
  if (user) {
    bar.classList.add("appbar");
    bar.prepend(el("div", { class: "appbar-left" }, meBadge(user), searchBtn()));
  }
  wireHomeMark(bar);
  return el("div", { class: "apptop" }, bar);
}

/* The tabs are not part of the header: they are the last child of <body>, below
   the scroller, so the page itself is laid out as a column and they sit flush
   with the bottom edge — a fixed bar was left floating above the phone's
   home-indicator strip. Rebuilt whenever the header is, so a language or theme
   toggle redraws them as before. */
let navNode = null;

function mountNav(route, user) {
  if (navNode) navNode.remove();
  navNode = user ? appNav(route) : null;
  if (navNode) $("#app").after(navNode);
}

/* The header persists across an ordinary tab change instead of being torn
   down and rebuilt: the same <a> elements are what let the current tab's
   flex-grow transition actually animate, and it is what keeps a swipe or a
   pull-to-refresh from ever touching it at all. Rebuilt only when what it
   shows would actually be wrong — a different (or no) user, a language or
   theme toggle — because those change the toggle icons and labels baked
   into it at creation time, not just which tab is current. */
let headerNode = null;
let headerKey = null;

const headerKeyFor = (user) =>
  (user ? String(user.id) : "anon") + "|" + I18N.lang + "|" + Theme.current();

function ensureHeader(app, route, user) {
  const key = headerKeyFor(user);
  if (headerNode && headerKey === key && headerNode.isConnected) {
    if (user && !(navNode && navNode.isConnected)) mountNav(route, user);
    updateNavCurrent(navNode, route);
    return headerNode;
  }
  // A rebuild also clears whatever appBoot()'s "loading…" placeholder or a
  // stale #screenBody left behind — render() below finds no #screenBody and
  // makes a fresh one, same as on the very first load.
  app.textContent = "";
  if (headerNode) headerNode.remove();
  headerNode = appTop(route, user);
  headerKey = key;
  // Before the scroller, not in it, for the same reason the tabs are after it:
  // a pull at the top bounces #app's contents, and anything inside goes too.
  app.before(headerNode);
  mountNav(route, user);
  return headerNode;
}

function updateNavCurrent(nav, route) {
  if (!nav) return;
  for (const a of nav.querySelectorAll("a")) {
    if (a.getAttribute("href").slice(2) === route) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}

/* With the site down, the account screen still works — an athlete must be
   able to log out of a club that is mid-repair — and the coach sees
   everything, since she is the one doing the repairing. */
const siteDown = (route) => Auth.club.maintenance && !Auth.isCoach() && route !== "me";

function downCard() {
  return el(
    "div",
    { class: "card pad stack" },
    el("h2", {}, t("aDown")),
    el("p", { class: "muted" }, t("aDownLead"))
  );
}

// Set by wireSwipeNav just before it changes the route, read (and cleared)
// by the very next render() so only a swipe-driven navigation slides — a tap
// on a nav link or the back button lands with no animation.
let pendingSlide = null;

/* Restarts #app's slide animation: swapping to the same class name twice in
   a row (two swipes the same way back to back) needs a reflow between them
   or the second one is a no-op, since nothing "changed" for the browser. */
function playSlide(app, slide) {
  app.classList.remove("slide-fwd", "slide-back");
  if (!slide) return;
  void app.offsetWidth;
  app.classList.add(slide);
}

function render() {
  const app = $("#app");
  const r = parseRoute();
  const user = Auth.user;
  const slide = pendingSlide;
  pendingSlide = null;

  const to = redirectFor(r, user);
  if (to) return go(to);

  // A new screen starts at its top: with the bar pinned there is nothing to
  // tell you the page changed if you stay halfway down the old one. #app is
  // the page's own scroll container (see app.css), not the window.
  app.scrollTop = 0;
  document.title = "WE RUN Club";
  closeMe();
  ensureHeader(app, r.name, user);

  let body = document.getElementById("screenBody");
  if (!body) {
    body = el("div", { id: "screenBody" });
    app.append(body);
  }
  body.textContent = "";

  // Home and Week carry the line as the plan card's heading instead.
  const banner = r.name === "home" || r.name === "week" ? null : announcement();
  if (banner) body.append(banner);

  if (siteDown(r.name)) {
    body.append(downCard());
    appendFoot(body, r.name);
    playSlide(app, slide);
    return;
  }

  // hasOwn, not a bare lookup: "#/constructor" would otherwise find Object.
  const screen = Object.hasOwn(SCREENS, r.name) ? SCREENS[r.name] : SCREENS.home;
  body.append(screen(r.args, user));
  appendFoot(body, r.name);
  playSlide(app, slide);
  if (user && (r.name === "home" || r.name === "week")) marathonGuide();
}

/* The marathon plan's launch week, Sun 18 – Sat 24 Oct 2026: once a day, a
   sheet pointing at the half / full toggle. Dead after the 24th — delete this
   function, its call in render() and the aGuide* strings. */
function marathonGuide() {
  const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // Riyadh, UTC+3
  if (day < "2026-10-18" || day > "2026-10-24") return;
  try {
    if (localStorage.getItem("werun-mguide") === day) return;
    localStorage.setItem("werun-mguide", day);
  } catch (e) {
    return; // no storage: once a day cannot be kept, so not at all
  }
  openSheet(t("aGuideTitle"), el("div", { class: "card pad stack" },
    el("h2", {}, t("aGuideTitle")),
    el("p", {}, t("aGuideBody")),
    planToggle()));
}

/* The club's accounts, at the foot of every screen — the same row the share
   link ends on, so someone who has read their week has somewhere to go next.

   Not on the session screen: renderViewer already puts them under the rating
   box there, and a second row would only be the same five icons twice.

   Appended rather than returned, because this is the browser's own append and
   not el()'s: handed a null it writes the word "null" onto the page. */
function appendFoot(app, route) {
  if (route === "session") return;
  app.append(el("footer", {}, socialRow(),
    el("a", { href: "/about" }, t("aboutUs")), " · ", el("a", { href: "/privacy" }, t("privacy"))));
}

// Set once the line has run its two crossings and folded away, so the next
// screen does not bring it back until the app is opened again.
let announceDone = false;

/* The coach's line in the reader's language, and where it goes when tapped.
   Only a web address is ever a link; the Worker checks it on the way in and
   this checks again on the way out, since it lands in an href. */
function announceText() {
  return I18N.lang === "ar"
    ? Auth.club.announcement_ar || Auth.club.announcement_en
    : Auth.club.announcement_en || Auth.club.announcement_ar;
}
function announceUrl() {
  const url = Auth.club.announcement_url || "";
  return /^https?:\/\/\S+$/i.test(url) ? url : "";
}

/** The coach's line across the top of the app, in the reader's language. */
function announcement() {
  const text = announceText();
  if (!text || announceDone) return null;
  const url = announceUrl();
  // Runs across like a news ticker; the time grows with the line, so a long
  // one crosses at the same reading speed as a short one.
  const line = el("span", { class: "ticker" }, text);
  const attrs = { class: "announce", dir: "auto", style: "--dur:" + Math.max(8, text.length * 0.22).toFixed(1) + "s" };
  const node = url
    ? el("a", Object.assign(attrs, { class: "announce link", href: url, target: "_blank", rel: "noopener noreferrer" }), line)
    : el("div", attrs, line);
  node.addEventListener("animationend", (e) => {
    if (e.animationName !== "announceOut") return;
    announceDone = true;
    node.remove();
  });
  return node;
}

/* One outline icon a tab, drawn here (24px grid, stroked in currentColor) so
   the bar needs no icon font and no request. */
const TAB_ICON = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  week: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  feed: '<path d="M4 5h13v14a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v10a2 2 0 0 1-2 2M8 9h5M8 13h5M8 17h3"/>',
  points: '<path d="M8 21h8M12 16v5M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  store: '<path d="M6 7h12l1 14H5z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
};

function appNav(current) {
  const link = (name, label) =>
    el(
      "a",
      { href: "#/" + name, "aria-current": current === name ? "page" : null },
      el("span", {
        class: "tab-ic",
        html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + TAB_ICON[name] + "</svg>",
      }),
      el("span", { class: "tab-l" }, label)
    );
  // "Week" rather than "This week" here: with five tabs on a phone the long
  // label is what pushes the row onto two lines.
  //
  // Me is not among them: it is the badge in the corner, because an account
  // screen is somewhere you dip into and come back from, and the tab it used
  // to hold is what the home screen has now.
  return el(
    "nav",
    { class: "appnav" },
    link("home", t("navHome")),
    link("week", t("navWeekShort")),
    link("feed", t("navFeed2")),
    link("points", t("navPointsShort")),
    // Only when there is a shop behind it.
    Auth.club.store ? link("store", t("navStore")) : null
  );
}

/* Who has scanned it, newest at the top: the coach is watching for the name
   that just went in, not reading from the beginning. A check-in the coach
   took back stays on the list, struck through — a name that quietly vanishes
   is a name they will go looking for again. */
function drawRoster(into, rows) {
  into.textContent = "";
  if (!rows.length) return into.append(el("p", { class: "muted small" }, t("cNobodyCame")));
  for (const r of rows.slice().reverse()) into.append(rosterRow(into, r));
}

function rosterRow(into, r) {
  const at = new Date(r.at);
  return el(
    "div",
    { class: "qr-row" + (r.voided_at ? " off" : "") },
    el("span", { class: "grow", dir: "auto" }, r.name),
    el(
      "span",
      { class: "muted small num" },
      clockTime(at, "")
    ),
    // Taking one back is the club's, not every coach's: the route behind
    // it is admin-tier, so offering the button to a coach who cannot use
    // it would only be a refusal one tap later.
    r.voided_at || !Auth.isAdmin() ? null : voidButton(into, r)
  );
}

/* One check-in, taken back. The points go with it as a reversing row, which
   is the Worker's business; here it is a confirm, because the name beside
   the button is somebody who thinks they have their ten points. */
function voidButton(into, row) {
  const btn = el(
    "button",
    {
      class: "btn sm qr-void",
      type: "button",
      onclick: () => {
        if (!confirm(t("aVoidAsk", { name: row.name }))) return;
        btn.disabled = true;
        API.post("/api/admin/sessions", { action: "void", id: row.id })
          .then((d) => drawRoster(into, d.roster || []))
          .catch((e) => {
            btn.disabled = false;
            toast(errorText(e));
          });
      },
    },
    t("aVoid")
  );
  return btn;
}

/* ---------- reminders ------------------------------------------------------

   An hour before a session they are down for, on the phone in their pocket.
   The switch is the whole of it: saying yes asks the browser for permission,
   subscribes with the club's public key and hands the endpoint over; saying
   no takes the row back off. Nothing is remembered on this device — the
   browser's own subscription is the state, so a phone that was wiped or a
   permission that was revoked in Settings shows as off, which is the truth.
   ------------------------------------------------------------------------- */

/* The applicationServerKey the browser wants is bytes, not the base64url the
   club hands out. */
function keyBytes(base64url) {
  const pad = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(pad + "===".slice((pad.length + 3) % 4));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function remindCard() {
  // Not offered where it cannot work: iOS before 16.4, a private window, a
  // desktop browser with push switched off. An athlete meeting a switch that
  // does nothing is worse than not meeting one.
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return null;
  }
  const box = el("input", { type: "checkbox", id: "f-remind" });
  const note = el("p", { class: "muted small" }, t("aRemindHint"));
  const card = el(
    "div",
    { class: "card pad stack" },
    el("h3", {}, t("aRemind")),
    el("label", { class: "sw", for: "f-remind" }, box, el("span", {}, t("aRemindOn"))),
    note
  );

  // What the browser says is the state, not what the club last heard.
  navigator.serviceWorker.ready
    .then((reg) => reg.pushManager.getSubscription())
    .then((sub) => {
      box.checked = !!sub && Notification.permission === "granted";
    })
    .catch(() => {});

  box.addEventListener("change", () => {
    const wanted = box.checked;
    box.disabled = true;
    (wanted ? remindOn() : remindOff())
      .then(() => {
        note.textContent = t("aRemindHint");
        toast(t("aSaved"));
      })
      .catch((e) => {
        box.checked = !wanted;
        note.textContent = errorText(e);
      })
      .finally(() => {
        box.disabled = false;
      });
  });
  return card;
}

async function remindOn() {
  // The key first: a club with no VAPID secrets answers push-off, and asking
  // for permission before finding that out spends the one prompt a browser
  // gives you on nothing.
  const d = await API.post("/api/push", { action: "key" });
  if (Notification.permission !== "granted") {
    const asked = await Notification.requestPermission();
    if (asked !== "granted") throw new Error("push-refused");
  }
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ||
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(d.key) }));
  await API.post("/api/push", { action: "subscribe", endpoint: sub.endpoint });
}

async function remindOff() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  // The club is told first: a browser that has already forgotten the
  // subscription cannot tell us which endpoint to drop.
  await API.post("/api/push", { action: "unsubscribe", endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe();
}

/* ---------- the badge in the corner, and what it opens -------------------- */

/** Their own face, top corner, opposite the logo. Opens the Me sheet. */
function meBadge(user) {
  return el(
    "button",
    { class: "me-badge", type: "button", title: t("navMe"), "aria-label": t("navMe"), onclick: openMe },
    avatarNode(user.avatar, user.name, "sm")
  );
}

/** Beside the badge: find a runner by name, and open their card. */
function searchBtn() {
  return el("button", {
    class: "me-badge search-btn",
    type: "button",
    title: t("aSearch"),
    "aria-label": t("aSearch"),
    onclick: openSearch,
    html:
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">' +
      '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  });
}

function openSearch() {
  const input = el("input", { type: "search", placeholder: t("aSearchPh"), maxlength: "40", autocomplete: "off", dir: "auto", "aria-label": t("aSearch") });
  const list = el("div", { class: "board" });
  let timer = 0;
  let asked = "";
  input.addEventListener("input", () => {
    clearTimeout(timer);
    // One request per pause in typing, not one per letter.
    timer = setTimeout(() => {
      const q = input.value.trim();
      asked = q;
      if (q.length < 2) return (list.textContent = "");
      API.get("/api/members/search?q=" + encodeURIComponent(q))
        .then((d) => {
          if (q !== asked) return; // a slow answer to a question already replaced
          list.textContent = "";
          const rows = d.results || [];
          if (!rows.length) list.append(el("p", { class: "muted small" }, t("aSearchNone")));
          rows.forEach((r) => list.append(boardRow(Object.assign({}, r, { place: r.place || "—" }))));
        })
        .catch(() => {});
    }, 250);
  });
  openSheet(t("aSearch"), el("div", { class: "card pad stack" }, el("h2", {}, t("aSearch")), input, list));
  input.focus();
}

/* One sheet, up from the bottom, over the page rather than instead of it.

   Two things ride in it: the Me screen — the very same node SCREENS.me builds,
   because a second copy of the account screen kept in step by hand is the
   thing that goes wrong — and a runner's card, tapped off the club board.
   The #/me route stays, for links that point at it and for maintenance, where
   an athlete must be able to log out of a club that is mid-repair. */
let meSheet = null;

function closeMe() {
  if (!meSheet) return;
  meSheet.remove();
  document.removeEventListener("keydown", meKey);
  meSheet = null;
}

const meKey = (e) => {
  if (e.key === "Escape") closeMe();
};

/** Whatever the sheet is holding this time, under the grip and a Close. */
function openSheet(label, body) {
  closeMe();
  const card = el(
    "div",
    { class: "sheet-card", role: "dialog", "aria-modal": "true", "aria-label": label },
    el(
      "div",
      { class: "sheet-head" },
      el("span", { class: "sheet-grip", "aria-hidden": "true" }),
      el("button", { class: "btn sm", type: "button", onclick: closeMe }, t("aClose"))
    ),
    body
  );
  meSheet = el("div", { class: "sheet", onclick: (e) => { if (e.target === meSheet) closeMe(); } }, card);
  document.body.append(meSheet);
  document.addEventListener("keydown", meKey);
  dragToClose(card);
  return card;
}

/* Pulled down from the top, the sheet follows the finger and goes away past a
   short distance — the way every phone sheet closes. Only from the top of its
   own scroll, so pulling down inside a long form still scrolls the form. */
const SHEET_CLOSE_AT = 90;
function dragToClose(card) {
  let y0 = null;
  let dy = 0;
  card.addEventListener("touchstart", (e) => {
    y0 = card.scrollTop <= 0 ? e.touches[0].clientY : null;
    dy = 0;
  }, { passive: true });
  card.addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0) { // moving up is scrolling the sheet, not closing it
      card.style.transform = "";
      return;
    }
    e.preventDefault(); // or the page behind takes the pull as a refresh
    card.style.transition = "none";
    card.style.transform = "translateY(" + dy + "px)";
  }, { passive: false });
  card.addEventListener("touchend", () => {
    if (y0 === null) return;
    y0 = null;
    card.style.transition = "transform .2s ease";
    if (dy > SHEET_CLOSE_AT) {
      card.style.transform = "translateY(100%)";
      const sheet = card.parentElement;
      setTimeout(() => { if (meSheet === sheet) closeMe(); }, 180); // not a sheet opened since
    } else card.style.transform = "";
  });
}

/* The badge in the corner opens the same card a board row does — one card for
   a runner, whether the club tapped it or you did — with the account screen a
   button away. The numbers are not on the account, so the card goes up with
   them blank and fills them in when the board answers: a tap that waits on
   the network before anything moves reads as a tap that missed. */
function openMe() {
  const user = Auth.user;
  if (!user) return go("login");
  if (meSheet) return closeMe(); // a second tap on the badge puts it away
  const mine = {
    me: true,
    name: user.name,
    avatar: user.avatar,
    bio: user.bio,
    instagram: user.instagram,
    strava_athlete: user.strava_athlete,
    role: roleOf(user),
    since: String(user.created_at || "").slice(0, 7),
    // Asked once here: the card is drawn twice (again when the points land).
    recent: API.post("/api/intervals", { action: "recent" }).catch(() => null),
  };
  const card = openRunner(mine);
  // The board for the place, /me for the run they are on; either can fail
  // and the card is still their card.
  Promise.all([API.get("/api/points/board").catch(() => null), API.get("/api/points/me").catch(() => null)]).then(([d, me]) => {
    if (!d && !me) return;
    // Off the board by choice still has a total; the row is only the place.
    const row = d ? (d.board || []).find((x) => x.me) || d.mine || {} : {};
    card.lastChild.replaceWith(runnerBody(Object.assign(mine, {
      place: row.place || null,
      points: me ? me.total : row.points || 0,
      sessions: me ? me.sessions : row.sessions,
      streak: me ? me.streak : 0,
    })));
  });
}

/* Their Instagram, under their name, when they have one and have left it
   showing. The club's own icon set already carries the glyph, and the link is
   built here rather than stored, so what the database holds stays a handle. */
const igSvg = () => '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + SOCIAL.find((s) => s.id === "instagram").svg + "</svg>";
const STRAVA_SVG =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169"/></svg>';

function igLink(handle) {
  if (!handle) return null;
  return el("a", {
    class: "social ig-btn",
    href: "https://instagram.com/" + encodeURIComponent(handle),
    target: "_blank",
    rel: "noopener noreferrer",
    title: "@" + handle,
    "aria-label": "@" + handle,
    html: igSvg(),
  });
}

/* Their Strava profile, the same way: the number is stored, the link is built here. */
function stravaLink(athlete) {
  if (!athlete) return null;
  return el("a", {
    class: "social ig-btn strava-btn",
    href: "https://www.strava.com/athletes/" + encodeURIComponent(athlete),
    target: "_blank",
    rel: "noopener noreferrer",
    title: "Strava",
    "aria-label": "Strava",
    html: STRAVA_SVG,
  });
}

/* One runner, as the club sees them: a bib more than a form — the face in the
   middle, the name and their line under it, then where they stand in one row
   of three. Their own card carries the way into the account screen;
   somebody else's carries nothing to press, because this is the whole of
   what the club may know. */
const ROLE_KEY = { athlete: "aRoleAthlete", coach: "aRoleCoach", leader: "aRoleLeader" };
/* A leader is a coach under another label (migration 0024). */
const roleOf = (u) => (u.role !== "coach" ? "athlete" : u.is_leader ? "leader" : "coach");
const roleTag = (role) => el("span", { class: "tag open" }, t(ROLE_KEY[role] || "aRoleAthlete"));

/* undefined is "still asking" and shows a dash; no place at all is somebody
   new to the board, which is a thing to say rather than a blank. */
const rstat = (v, label, isPlace) =>
  el("div", { class: "rstat" },
    el("b", { class: "num" }, v === undefined ? "—" : isPlace && (v === null || v === "—") ? t("aNewRunner") : String(v)),
    el("span", {}, label));

function runnerBody(r) {
  const pace = r.me ? paceCalculator("km") : null;
  const socials = [stravaLink(r.strava_athlete), igLink(r.instagram)].filter(Boolean);
  const when = r.since ? new Date(r.since + "-01T00:00:00") : null;
  const facts = [
    r.streak > 0 ? el("li", { class: "streak" }, t("aStreakNow", { n: r.streak })) : null,
    when && !isNaN(when)
      ? el("li", { class: "since" }, t("aMemberSince", { when: when.toLocaleDateString(locale(), { month: "long", year: "numeric" }) }))
      : null,
  ].filter(Boolean);
  return el(
    "div",
    { class: "card pad stack runner" },
    r.me
      ? el("button", {
          class: "runner-gear",
          type: "button",
          title: t("aEditProfile"),
          "aria-label": t("aEditProfile"),
          html: GEAR_SVG,
          onclick: () => openSheet(t("navMe"), SCREENS.me([], Auth.user)),
        })
      : null,
    pace ? el("div", { class: "runner-pace" }, pace.button) : null,
    pace ? pace.panel : null,
    el(
      "div",
      { class: "runner-hero" },
      avatarNode(r.avatar, r.name, "xl"),
      el("div", { class: "runner-name" }, el("h2", { dir: "auto" }, r.name), roleTag(r.role)),
      r.bio ? el("p", { class: "runner-bio", dir: "auto" }, r.bio) : null,
      socials.length ? el("div", { class: "runner-links" }, socials) : null
    ),
    el("div", { class: "rstats" }, rstat(r.place, t("aPlace"), true), rstat(r.points, t("aPoints")), rstat(r.sessions, t("aSessionsCount"))),
    facts.length ? el("ul", { class: "runner-facts" }, facts) : null,
    r.recent ? recentRuns(r.recent) : null
  );
}

const GEAR_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';

/* Their last three runs from Intervals.icu, each opening the same sheet a day
   on the Home card does. Not linked, or nothing in sixty days: no section. */
function recentRuns(asked) {
  const box = el("div", { class: "recent-runs" });
  asked.then((d) => {
    const runs = (d && d.runs) || [];
    if (!runs.length) return box.remove();
    box.append(el("h3", {}, t("aRecentRuns")));
    for (const run of runs) {
      const date = new Date(run.date + "T00:00:00Z");
      const label = date.toLocaleDateString(locale(), { weekday: "long", timeZone: "UTC" });
      box.append(
        el(
          "button",
          { type: "button", class: "loop-day recent-run", onclick: () => openRuns(label, [run], "Intervals.icu") },
          el("span", { class: "recent-when" }, date.toLocaleDateString(locale(), { day: "numeric", month: "short", timeZone: "UTC" })),
          el("span", { class: "grow", dir: "auto" }, run.name || label),
          el("span", { dir: "ltr" }, (run.distance_m / 1000).toFixed(1) + " km"),
          el("span", { class: "recent-pace", dir: "ltr" }, paceOf(run.distance_m, run.moving_s)),
          el("span", { class: "loop-go", "aria-hidden": "true" }, "›")
        )
      );
    }
  });
  return box;
}

function openRunner(r) {
  return openSheet(r.me ? t("navMe") : r.name, runnerBody(r));
}

/* ---------- small parts -------------------------------------------------- */

function field(labelKey, input, hint) {
  return el("div", {}, el("label", { for: input.id }, t(labelKey)), input, hint ? el("p", { class: "hint" }, hint) : null);
}

/** A form that disables its button while the promise runs and shows the error. */
function submitting(btn, err, work) {
  err.classList.add("hidden");
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = t("aWorking");
  return work().catch((e) => {
    err.textContent = errorText(e);
    err.classList.remove("hidden");
  }).finally(() => {
    btn.disabled = false;
    btn.textContent = label;
  });
}

const localISO = (d) => d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
const locale = () => (I18N.lang === "ar" ? "ar" : undefined);
const HHMM = { hour: "2-digit", minute: "2-digit" };

/* The time of day the reader's way, or `fallback` when the instant will not parse. */
const clockTime = (d, fallback) => (isNaN(d) ? fallback : d.toLocaleTimeString(locale(), HHMM));

/* Sunday, not Monday: the club runs Sunday to Thursday and rests on Friday,
   so a Monday-first week would cut its weekend in half. */
function weekStartOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - x.getDay());
  return x;
}

function addDays(iso, n) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return localISO(d);
}


/* Who is running. Both are optional — someone who would rather not say still
   runs with the club, and a join form that refuses them is one that loses
   them. The year, not the date: it gives the age group a race entry is set
   by, and the club has no use for the day. */
function genderSelect(value) {
  const sel = el("select", { id: "f-gender" });
  // Blank is "rather not say" — there is no second option meaning the same
  // thing, because offering it twice only asks the reader which of two
  // identical answers they meant.
  for (const [v, key] of [["", "aGenderOther"], ["woman", "aWoman"], ["man", "aMan"]]) {
    sel.append(el("option", { value: v }, t(key)));
  }
  // A member who answered "other" before keeps it, without it being offered.
  if (value === "other") sel.append(el("option", { value: "other" }, t("aGenderOther")));
  sel.value = value || "";
  return sel;
}

/* The form asks for an age, because that is the number a runner knows about
   themselves; the database keeps the birth year, because an age written down
   is wrong from the next birthday on and nobody ever comes back to correct
   it. The two meet here and nowhere else. */
const thisYear = () => new Date().getFullYear();
const ageOf = (birthYear) => (birthYear ? thisYear() - birthYear : null);
const yearOfAge = (age) => {
  const n = Math.round(Number(String(age).trim()));
  return String(age).trim() === "" || !Number.isFinite(n) ? "" : String(thisYear() - n);
};

function ageInput(birthYear) {
  // The same window the Worker allows, said in the other unit: 5 to 100.
  const input = el("input", {
    type: "number", id: "f-age", inputmode: "numeric",
    min: "5", max: "100", step: "1", placeholder: "30",
  });
  const age = ageOf(birthYear);
  if (age) input.value = String(age);
  return input;
}

/** The first letter of a name, for a member who has not picked a face. */
const initialOf = (name) => (String(name || "").trim()[0] || "?").toUpperCase();

/** One badge: their avatar if they chose one, their initial if they did not. */
function avatarNode(id, name, size) {
  const box = el("span", { class: "avatar" + (size ? " " + size : "") });
  if (id && Avatars.has(id)) box.innerHTML = Avatars.svg(id);
  else box.append(el("span", { class: "letter" }, initialOf(name)));
  return box;
}

/**
 * Twelve faces and a way out of them.
 *
 * The pick rides on the profile form rather than saving on the tap, so trying
 * them all costs one write and a stray tap costs none. Hands back the node
 * and a reader for what is selected.
 *
 * The twelve tiles wait behind "Change avatar": they took half the screen
 * from somebody who came to change one word. `nameInput` keeps the name
 * beside the face in step with the box below it.
 */
function avatarPicker(user, nameInput) {
  let chosen = Avatars.has(user.avatar) ? user.avatar : "";
  const face = el("span", { class: "avatar lg" });
  const opts = [];

  function paint() {
    face.textContent = "";
    if (chosen) face.innerHTML = Avatars.svg(chosen);
    else face.append(el("span", { class: "letter" }, initialOf(user.name)));
    for (const [id, btn] of opts) btn.setAttribute("aria-pressed", id === chosen ? "true" : "false");
  }

  const opt = (id, cls, kid) => {
    // The drawings carry no words of their own, so the name is the button's.
    const said = Avatars.NAME[id] ? t(Avatars.NAME[id]) : null;
    const btn = el(
      "button",
      { type: "button", class: cls, title: said, "aria-label": said,
        onclick: () => { chosen = id; paint(); } },
      kid
    );
    opts.push([id, btn]);
    return btn;
  };

  const grid = el(
    "div",
    { class: "stack hidden", id: "avgrid" },
    el("div", { class: "avpick" }, Avatars.GROUPS.map((g) =>
      el("div", { class: "avgroup" },
        el("span", { class: "avlabel" }, t(g.label)),
        el("div", { class: "avrow" }, g.ids.map((id) => opt(id, "avopt", avatarNode(id, "", null))))))),
    opt("", "btn sm avnone", t("aAvNone"))
  );
  const toggle = el("button", { type: "button", class: "linkish", "aria-expanded": "false", "aria-controls": "avgrid" }, t("aChangeAvatar"));
  toggle.addEventListener("click", () => {
    const open = grid.classList.toggle("hidden") === false;
    toggle.setAttribute("aria-expanded", String(open));
  });
  const shown = el("b", { class: "me-name", dir: "auto" }, user.name);
  nameInput.addEventListener("input", () => (shown.textContent = nameInput.value));
  const node = el("div", { class: "stack" }, el("div", { class: "me-head" }, face, el("div", { class: "grow" }, shown, toggle)), grid);

  paint();
  return { node: node, value: () => chosen };
}

/* ---------- screens ------------------------------------------------------ */

const SCREENS = {};

SCREENS.login = function () {
  const email = el("input", { type: "email", id: "f-email", autocomplete: "username", inputmode: "email", required: true });
  const pw = el("input", { type: "password", id: "f-pw", autocomplete: "current-password", required: true });
  const err = el("p", { class: "form-err hidden" });
  const btn = el("button", { class: "btn primary lg block", type: "submit" }, t("aLogin"));
  const form = el(
    "form",
    {
      class: "stack",
      onsubmit: (e) => {
        e.preventDefault();
        submitting(btn, err, () => Auth.login(email.value.trim(), pw.value).then(afterLogin));
      },
    },
    field("aEmail", email),
    field("aPassword", pw),
    err,
    btn
  );
  return el(
    "div",
    { class: "card pad stack" },
    el("h2", {}, t("aLogin")),
    form,
    el("p", { class: "switch-link" }, t("aNoAccount") + " ", el("a", { href: "#/signup" }, t("aSignup"))),
    // Only offered when the club can actually send it.
    Auth.club.email === false ? null : el("p", { class: "switch-link" }, el("a", { href: "#/reset" }, t("aForgot")))
  );
};

SCREENS.signup = function () {
  const name = el("input", { type: "text", id: "f-name", autocomplete: "name", placeholder: t("aNamePh"), maxlength: 40, required: true });
  const email = el("input", { type: "email", id: "f-email", autocomplete: "username", inputmode: "email", required: true });
  const pw = el("input", { type: "password", id: "f-pw", autocomplete: "new-password", minlength: 8, required: true });
  const gender = genderSelect("");
  const age = ageInput(null);
  const err = el("p", { class: "form-err hidden" });
  const btn = el("button", { class: "btn primary lg block", type: "submit" }, t("aSignup"));
  const form = el(
    "form",
    {
      class: "stack",
      onsubmit: (e) => {
        e.preventDefault();
        submitting(btn, err, () =>
          Auth.signup(name.value, email.value.trim(), pw.value, {
            gender: gender.value,
            birth_year: yearOfAge(age.value),
          }).then(afterLogin)
        );
      },
    },
    field("aName", name),
    field("aEmail", email),
    field("aPassword", pw, t("aPwHint")),
    el("div", { class: "row" }, el("div", {}, el("label", { for: "f-gender" }, t("aGender")), gender),
      el("div", {}, el("label", { for: "f-age" }, t("aAge")), age)),
    el("p", { class: "hint" }, t("aBirthHint")),
    err,
    btn
  );
  return el(
    "div",
    { class: "card pad stack" },
    el("h2", {}, t("aSignup")),
    el("p", { class: "muted small" }, t("aJoinLead")),
    form,
    el("p", { class: "switch-link" }, t("aHaveAccount") + " ", el("a", { href: "#/login" }, t("aLogin")))
  );
};

/* ---------- home ----------------------------------------------------------

   Where the app opens, and the three questions an athlete has on a Tuesday
   morning, in the order they have them: how am I doing this week, what am I
   down for, and what is left that I could still join.

   One request. /api/week already merges the standing pattern, the changes,
   the published sessions, whether this athlete checked in and now whether
   they have put their name down — so the home screen is that week read three
   ways rather than three endpoints of its own.
   ------------------------------------------------------------------------- */

/* 5/10k, half or full marathon: which group's version of a session this phone
   shows. One calendar and one code for all three — only the workout differs —
   so it is a way of reading the week, kept on the phone, not anything the club
   stores. The half plan is the session itself; the other two ride beside it as
   name_<group> / payload_<group>, blank when the session is the same. */
const PLAN_KEY = "werun-plan";
function planGroup() {
  try {
    const g = localStorage.getItem(PLAN_KEY);
    return g === "fm" || g === "5k" ? g : "hm";
  } catch (e) {
    return "hm";
  }
}

/* The week as this phone's group sees it: a session with this group's version
   takes that title. Done once on the data so every list agrees, and on a copy:
   the answer may be a cached object another plan reads next. */
function weekForPlan(data) {
  const g = planGroup();
  if (g === "hm") return data;
  const swap = (it) => {
    if (!it["title_" + g + "_en"]) return it;
    const mine = Object.assign({}, it, { title_en: it["title_" + g + "_en"], title_ar: it["title_" + g + "_ar"] });
    if (it["desc_" + g + "_en"]) Object.assign(mine, { desc_en: it["desc_" + g + "_en"], desc_ar: it["desc_" + g + "_ar"] });
    return mine;
  };
  return Object.assign({}, data, { days: (data.days || []).map((d) => Object.assign({}, d, { items: (d.items || []).map(swap) })) });
}

/* One /api/session answer as this phone's group runs it, on a copy for the
   same reason as weekForPlan. */
function sessionForPlan(s) {
  const g = planGroup();
  if (g === "hm" || !s["payload_" + g]) return s;
  return Object.assign({}, s, { name: s["name_" + g] || s.name, payload: s["payload_" + g] },
    s["desc_" + g + "_en"] ? { desc_en: s["desc_" + g + "_en"], desc_ar: s["desc_" + g + "_ar"] } : {});
}

/* The plan card on Home and Week: the coach's line as its heading (or just
   "Training plan" when there is none), and the three groups as a pill track
   whose highlight slides to the one tapped before the screen redraws. */
function planToggle() {
  let now = planGroup();
  const thumb = el("span", { class: "plan-thumb", "aria-hidden": "true" });
  // offsetLeft is physical in both directions, and so is the thumb's
  // translate, so Arabic needs nothing of its own.
  const place = () => {
    const on = track.querySelector('[aria-pressed="true"]');
    if (!on || !on.offsetWidth) return;
    track.style.setProperty("--x", on.offsetLeft + "px");
    track.style.setProperty("--w", on.offsetWidth + "px");
    track.classList.add("placed");
    // Slides from the second placing on, not in from nowhere on the first.
    requestAnimationFrame(() => track.classList.add("ready"));
  };
  const pick = (want) => () => {
    if (want === now) return;
    try {
      localStorage.setItem(PLAN_KEY, want);
    } catch (e) {
      return;
    }
    now = want;
    for (const b of track.querySelectorAll("button")) b.setAttribute("aria-pressed", b.dataset.g === want ? "true" : "false");
    place();
    // What the plan changes steps out while the pill slides, so the redraw
    // reads as one set of cards leaving and the next arriving (app.css, .leaving).
    for (const c of document.querySelectorAll("#screenBody .card:not(.plan-card)")) c.classList.add("leaving");
    setTimeout(render, 280); // the length of the slide
  };
  const btn = (g, key) =>
    el("button", { type: "button", "data-g": g, "aria-pressed": g === now ? "true" : "false", onclick: pick(g) }, t(key));
  const track = el("div", { class: "plan-track", role: "group", "aria-label": t("aPlanLabel") },
    thumb, btn("5k", "aPlan5k"), btn("hm", "aPlanHm"), btn("fm", "aPlanFm"));
  if (window.ResizeObserver) new ResizeObserver(place).observe(track);

  const text = announceText();
  const url = text ? announceUrl() : "";
  const head = el("span", { dir: "auto" }, text || t("aPlanLabel"));
  const races = RACES.map(raceCountdown).filter(Boolean);
  // The goal race's own logo beside the heading, while its countdown runs.
  const goal = RACES.find((r) => r.logo && raceCountdown(r));
  return el("div", { class: "plan-card" },
    el("div", { class: "plan-top" },
      el("div", { class: "plan-top-text" },
        url
          ? el("a", { class: "plan-title link", href: url, target: "_blank", rel: "noopener noreferrer" }, head, el("span", { class: "plan-go", "aria-hidden": "true" }, "›"))
          : el("div", { class: "plan-title" }, head),
        races.length ? el("div", { class: "plan-counts" }, races.map((r) => el("p", { class: "plan-count" }, r))) : null),
      goal ? el("img", { class: "plan-logo", src: goal.logo, alt: t(goal.name), decoding: "async" }) : null),
    track);
}

/* The races the plan builds to, nearest first, each its own line with its
   number in its own colour (app.css, .plan-days.blue/.orange). Written here:
   a race that has gone simply drops its line. */
const RACES = [
  { date: "2026-12-12", name: "aRaceSharqiyah", tone: "blue" },
  { date: "2027-02-06", name: "aRaceRiyadh", tone: "orange", logo: "assets/riyadh-marathon-2027.webp" },
];

function raceCountdown(r) {
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // Riyadh, UTC+3
  const days = Math.round((Date.parse(r.date) - Date.parse(today)) / 864e5);
  if (days < 0) return "";
  const race = t(r.name);
  if (days === 0) return t("aRaceToday", { race });
  if (days === 1) return t("aRaceTomorrow", { race });
  // The number picked out of the sentence wherever each language puts it.
  const [before, after] = t("aRaceIn", { race, n: "\u0000" }).split("\u0000");
  return [before, el("b", { class: "plan-days " + r.tone }, String(days)), after];
}

SCREENS.home = function (args, user) {
  const start = localISO(weekStartOf(new Date()));
  const today = localISO(new Date());
  const box = el(
    "div",
    { class: "home-box rise" },
    el("div", { class: "card pad" }, el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })))
  );
  // Two columns on a PC (main: greeting and sessions; side: the plan and the
  // week's ring). On a phone both columns dissolve and `order` keeps the old
  // single-column sequence (app.css, .home-cols).
  const side = el("div", { class: "home-side" }, planToggle());
  const cols = el("div", { class: "home-cols" }, el("div", { class: "home-main" }, greetingHeader(user), box), side);
  // Asked for alongside the week rather than after it, and drawn into the
  // goal card whenever it lands, so a slow watch service holds up nothing.
  const miles = loadMileage();

  API.get("/api/week?start=" + start)
    .then(weekForPlan)
    .then((data) => {
      const week = weekSoFar(data.days, today);
      const going = week.ahead.filter((x) => x.it.registered);
      const open = week.ahead.filter((x) => !x.it.registered);
      // Lifted out of its list rather than shown twice. A list it leaves empty
      // goes too: "nothing down" under a card saying you are down is wrong.
      const next = going[0] || open[0] || null;
      const rest = (rows) => rows.filter((x) => x !== next);
      box.textContent = "";
      // The browser's own append, which would write "null" for a card left out.
      box.append(...[
        next ? nextCard(next) : null,
        going.length && !rest(going).length ? null : homeList("aMySessions", rest(going), "aNoneDown"),
        open.length && !rest(open).length ? null : homeList("aOpenSessions", rest(open), "aNoneOpen"),
      ].filter(Boolean));
      side.append(goalCard(week.done, user, miles));
      lightCoachCode(cols, data.days);
      startCountdowns();
      warmSteps(week.ahead.slice(0, 2));
      // Not before the opening splash has gone (2s, app.css .splash), which
      // it would otherwise sit on top of.
      setTimeout(() => { if (cols.isConnected) installNudge(); }, Math.max(1500, 3000 - performance.now()));
    })
    .catch((e) => {
      box.textContent = "";
      box.append(el("div", { class: "card pad" }, el("p", { class: "form-err" }, errorText(e))));
    });

  return cols;
};

/* Asking a phone that has the app only as a browser tab to put it on the
   Home Screen: the two taps it takes, for iPhone or Android. Not once it is
   installed, not on a computer, and at most once a week — any way the sheet
   is closed counts as "not now" (its own Close is the way out). Chrome on Android offers its own install
   dialog through beforeinstallprompt, kept here so "Install now" can open it
   in place of the two steps. */
const INSTALL_KEY = "werun.installNudge";
const INSTALL_EVERY = 7 * 864e5;
let installAsk = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installAsk = e; });
window.addEventListener("appinstalled", () => { installAsk = null; closeMe(); });

// Drawn as the phone draws them — Safari's Share (an open box with the arrow
// out of it) and the share sheet's Add to Home Screen (a plus in a rounded
// square) — thin lines in the page's own ink, so the step looks like the
// button it is pointing at.
const INSTALL_ICONS = {
  share: '<path d="M12 3.5v11M8.5 7 12 3.5 15.5 7"/><path d="M8.5 10H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1.5"/>',
  add: '<rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M12 8.5v7M8.5 12h7"/>',
  menu: '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>',
};
const installIcon = (name) => {
  const s = el("span", { class: "inst-ico", "aria-hidden": "true" });
  s.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + INSTALL_ICONS[name] + "</svg>";
  return s;
};

function installNudge() {
  if (window.navigator.standalone || matchMedia("(display-mode: standalone)").matches) return;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!ios && !/Android/.test(ua)) return;
  if (meSheet) return; // something else is already open
  try {
    if (Date.now() - Number(localStorage.getItem(INSTALL_KEY) || 0) < INSTALL_EVERY) return;
    localStorage.setItem(INSTALL_KEY, String(Date.now()));
  } catch (e) { return; } // nowhere to remember it: better never than every visit
  const steps = ios ? [["aInstIos1", "share"], ["aInstIos2", "add"]] : [["aInstAnd1", "menu"], ["aInstAnd2", "add"]];
  const ask = installAsk;
  openSheet(t("aInstTitle"), el(
    "div",
    { class: "inst stack" },
    // The same picture the iPhone puts on the Home Screen (apple-touch-icon in
    // app.html), on the white tile it gets there, in either theme.
    el("img", { class: "inst-app", src: "/assets/logo.png", alt: "", width: 72, height: 72 }),
    el("h2", {}, t("aInstTitle")),
    el("p", { class: "muted" }, t("aInstWhy")),
    ask
      ? el("button", { class: "btn primary lg block", type: "button", onclick: () => { ask.prompt(); installAsk = null; closeMe(); } }, t("aInstNow"))
      : el("ol", { class: "inst-steps" }, ...steps.map(([key, icon], n) =>
          el("li", { style: "--d:" + (n * 0.12 + 0.15) + "s" }, el("b", { class: "inst-n num" }, String(n + 1)), el("span", {}, t(key)), installIcon(icon))))
  ));
}

/* The steps for the next two sessions, asked for now so sw.js has them on the
   phone when the track has no signal. Only ones not already there: Home is
   opened often, and each ask is a trip to the database. */
function warmSteps(rows) {
  if (!window.caches) return;
  const ids = new Set(rows.map(({ it }) => (it.kind === "session" ? (it.has_steps ? it.id : null) : it.steps_id)).filter(Boolean));
  for (const id of ids) {
    const url = "/api/session?id=" + encodeURIComponent(id);
    caches
      .match(url)
      .then((hit) => hit || API.get(url))
      .catch(() => {});
  }
}

/* The watch services an athlete can link. Connecting and disconnecting live
   in Settings ("Connect my apps"); Home only shows what they bring in.
   Strava and COROS are no longer offered — Intervals.icu reaches both watches
   and sends the sessions as well — but an athlete already linked keeps the
   mileage and the row to disconnect it, so they have no button here. */
const SERVICES = [
  { name: "Strava", path: "/api/strava" },
  { name: "COROS", path: "/api/coros" },
  {
    name: "Intervals.icu",
    path: "/api/intervals",
    button: () => connectButton("/api/intervals", { type: "button", class: "btn" }, t("aIntervalsConnect")),
  },
];

function connectButton(path, attrs, content) {
  const btn = el("button", attrs, content);
  btn.addEventListener("click", () => {
    btn.disabled = true;
    API.post(path, { action: "connect" })
      .then((d) => {
        window.location.href = d.url;
      })
      .catch((e) => {
        btn.disabled = false;
        toast(errorText(e));
      });
  });
  return btn;
}

/* The week's kilometres for the goal card: `km` is { source, week } from a
   linked service or null, and `offerIv` says Intervals.icu is set up on the
   Worker but this athlete has not linked it, so the card offers the button.
   A service that errors (not configured, or logged out) is simply left out.
   One service, not a sum — two linked apps usually log the same run — and
   Intervals.icu wins, being last in SERVICES and the one still offered. */
function loadMileage() {
  return Promise.allSettled(SERVICES.map((s) => (retired(s) ? Promise.reject(null) : askHome(s)))).then((rs) => {
    const iv = rs[SERVICES.findIndex((s) => s.path === "/api/intervals")];
    const ivUp = !!iv && iv.status === "fulfilled";
    if (ivUp && iv.value.connected) syncIntervals();
    else if (ivUp && !maybeWatchGuide()) ivNudge();
    const km = rs
      .map((r, i) => (r.status === "fulfilled" && r.value.connected && r.value.week ? { source: SERVICES[i].name, week: r.value.week } : null))
      .filter(Boolean)
      .pop();
    return { km: km || null, offerIv: ivUp && !iv.value.connected };
  });
}

/* Strava and COROS can no longer be linked, so once one says "not linked" for
   this athlete it never will again — and asking cost every Home two more
   trips to the database for nothing. Remembered per account, because a phone
   at the club gets passed round. */
const retiredKey = (s) => "werun.unlinked." + ((Auth.user && Auth.user.id) || "") + s.path;
function retired(s) {
  try {
    return !s.button && localStorage.getItem(retiredKey(s)) === "1";
  } catch (e) {
    return false;
  }
}
function askHome(s) {
  return API.post(s.path, { action: "home" }).then((d) => {
    try {
      if (!s.button && d && d.connected === false) localStorage.setItem(retiredKey(s), "1");
    } catch (e) {}
    return d;
  });
}

// Intervals.icu's own mark (their favicon.svg, editor metadata cut), drawn
// here like the avatars rather than fetched from their site on every Home.
const IV_LOGO =
  '<svg viewBox="0 0 163.29 163.29" aria-hidden="true"><circle style="fill:var(--brand)" r="81.64" cx="81.64" cy="81.55"/>' +
  '<g fill="#fff" transform="matrix(1.504571,0,0,1.504571,6.462733,5.414828)"><path d="M 98.569,57.02 77.278,54.093 69.022,17.449 69.01,17.389 C 68.621,15.678 67.296,14.25 65.473,13.817 62.921,13.212 60.361,14.79 59.756,17.342 L 48.048,66.696 37.007,32.288 36.992,32.24 c -0.437,-1.327 -1.514,-2.415 -2.965,-2.803 -2.286,-0.612 -4.636,0.746 -5.247,3.032 L 22.842,54.662 1.464,57.02 c -0.633,0.07 -1.156,0.57 -1.229,1.229 -0.084,0.763 0.466,1.449 1.229,1.534 l 24.618,2.715 c 1.702,0.189 3.342,-0.871 3.825,-2.573 l 0.123,-0.434 3.177,-11.179 11.488,35.134 c 0.433,1.292 1.5,2.371 2.918,2.735 2.224,0.571 4.491,-0.769 5.062,-2.993 l 0.007,-0.026 11.338,-44.156 4.502,20.453 0.132,0.603 c 0.465,2.084 2.459,3.497 4.611,3.201 l 25.302,-3.479 c 0.604,-0.083 1.104,-0.558 1.191,-1.191 0.108,-0.765 -0.426,-1.468 -1.189,-1.573 z"/></g></svg>';

/* Settings, scrolled to the apps card. */
function openApps() {
  const me = SCREENS.me([], Auth.user);
  openSheet(t("navMe"), me);
  const apps = me.querySelector("#apps");
  if (apps) apps.scrollIntoView({ block: "start" });
}

/* Settings' "Sessions on my watch". Athletes were handed two routes at once
   (Intervals.icu and the calendar feed) and did not know which was theirs, so
   the card asks which watch first and shows only that route; once Intervals.icu
   is linked it is one line. If Intervals.icu errors (not set up on the Worker)
   only the calendar is offered. Strava and COROS rows still appear for an
   athlete linked to one, so they can disconnect it. */
// ponytail: asks "home" (which also reads the week) to learn connected-or-not; add a cheap "status" action if that call gets slow.
function appsCard() {
  const iv = SERVICES.find((s) => s.button);
  const body = el("div", { class: "stack" });
  askHome(iv)
    .then((d) =>
      body.append(d.connected
        ? el("div", { class: "row", style: "align-items:center;gap:12px;flex-wrap:wrap" },
            el("strong", { class: "grow" }, "✓ " + t("aWatchDone")), disconnectLink(iv.path))
        : watchPicker()))
    .catch(() => body.append(calendarRow()));
  const rows = el("div", { class: "stack" });
  for (const s of SERVICES) {
    if (s === iv || retired(s)) continue;
    const row = el("div", { class: "row", style: "align-items:center;gap:12px;flex-wrap:wrap" }, el("strong", { class: "grow" }, s.name));
    rows.append(row);
    askHome(s)
      .then((d) => {
        if (d.connected) row.append(el("span", { class: "muted small" }, t("aConnected")), disconnectLink(s.path));
        else row.remove();
      })
      .catch(() => row.remove());
  }
  return el("div", { class: "card pad stack", id: "apps" }, el("h3", {}, t("aApps")), body, rows);
}

/* A session's "Get it on your watch": the same routes as Settings. Apple has
   only the calendar; Garmin and COROS the three steps, or one line once linked. */
function watchRoute(device) {
  const body = el("div", { class: "card pad stack" });
  if (device === "apple") {
    body.append(calendarRow());
    return body;
  }
  const iv = SERVICES.find((s) => s.button);
  askHome(iv)
    .then((d) => body.append(d.connected ? el("strong", {}, "✓ " + t("aWatchDone")) : el("ol", { class: "flow" }, ...ivSteps())))
    .catch(() => body.append(calendarRow()));
  return body;
}

/* "Which watch?" — Garmin and COROS take the same three steps, so they are
   one button; anything else gets the calendar feed. */
function watchPicker() {
  const out = el("div", { class: "stack" });
  const garmin = el("button", { type: "button", class: "btn sm" }, t("aWatchGarmin"));
  const other = el("button", { type: "button", class: "btn sm" }, t("aWatchOther"));
  const choose = (btn, draw) => () => {
    for (const b of [garmin, other]) b.classList.toggle("primary", b === btn);
    out.replaceChildren(draw());
  };
  garmin.addEventListener("click", choose(garmin, () => el("ol", { class: "flow" }, ...ivSteps())));
  other.addEventListener("click", choose(other, calendarRow));
  return el("div", { class: "stack" }, el("p", { class: "muted small" }, t("aAppsHint")),
    el("div", { class: "row", style: "gap:12px;flex-wrap:wrap" }, garmin, other), out);
}

// Sunday-first, matching the club's own week (lib/week.js DAYS is Monday-first for schedule matching only).
// The week has the same shape from every service (lib/week.js weekSummary).
function kmDays(week) {
  const rows = week.days
    .map((distance_m, i) => ({ distance_m, i }))
    .filter((d) => d.distance_m > 0)
    .map((d) => {
      const date = new Date(week.start + "T00:00:00Z");
      date.setUTCDate(date.getUTCDate() + d.i);
      const runs = (week.runs || []).filter((r) => r.day === d.i);
      const label = date.toLocaleDateString(locale(), { weekday: "long", timeZone: "UTC" });
      return el(
        runs.length ? "button" : "div",
        {
          class: "loop-day",
          type: runs.length ? "button" : null,
          onclick: runs.length ? () => openRuns(label, runs, week.source) : null,
        },
        el("span", { class: "grow" }, date.toLocaleDateString(locale(), { weekday: "short", timeZone: "UTC" })),
        el("span", { dir: "ltr" }, (d.distance_m / 1000).toFixed(1) + " km"),
        runs.length ? el("span", { class: "loop-go", "aria-hidden": "true" }, "›") : null
      );
    });
  return rows.length ? el("div", {}, rows) : el("p", { class: "muted small" }, t("aStravaNone"));
}

// Seconds per km, as the watch says it: "4:35 /km".
const paceOf = (m, s) => (m > 0 && s > 0 ? fmtClock((s / m) * 1000) + " /km" : "—");

/* A day's runs, opened from the card. The totals came with the week; the
   route is asked for now — one call, and only for Intervals.icu, the one
   service with a map to read. */
function openRuns(label, runs, source) {
  const body = el("div", { class: "stack" }, el("h2", {}, label));
  for (const r of runs) {
    const map = el("div", { class: "run-map", "aria-hidden": "true" });
    body.append(
      el(
        "div",
        { class: "card pad stack" },
        el("div", { class: "run-head" }, el("h3", { class: "grow" }, r.name || label), runMarks()),
        el(
          "div",
          { class: "run-stats" },
          runStat((r.distance_m / 1000).toFixed(2) + " km", t("aRunDist")),
          runStat(fmtClock(r.moving_s), t("aRunTime")),
          runStat(paceOf(r.distance_m, r.moving_s), t("aRunPace")),
          r.hr ? runStat(r.hr + " bpm", t("aRunHr")) : null,
          map
        ),
        el(
          "div",
          { class: "run-share-row" },
          ...RUN_INKS.map(([ink, key]) =>
            el("button", {
              type: "button",
              class: "run-ink",
              style: "background:" + ink,
              "aria-label": t(key),
              "aria-pressed": String(ink === runInk),
              onclick: (e) => {
                runInk = ink;
                for (const b of e.currentTarget.parentNode.querySelectorAll(".run-ink")) b.setAttribute("aria-pressed", String(b === e.currentTarget));
              },
            })
          ),
          el("button", { type: "button", class: "btn sm run-share", onclick: () => shareRun(r, label) }, t("aShare"))
        )
      )
    );
    if (source === "Intervals.icu" && r.id && !r.points) {
      API.post("/api/intervals", { action: "route", id: r.id })
        .then((d) => {
          r.points = d.points || [];
          drawRoute(map, r.points);
        })
        .catch(() => {});
    } else drawRoute(map, r.points);
  }
  openSheet(label, body);
}

/* The intro's lockup in the corner: the club's logo with the swoosh beside
   it, on the same switch (/admin's intro_swoosh, off on National Day). */
const showSwoosh = () => {
  const h = document.documentElement;
  return h.getAttribute("data-swoosh") !== "off" && h.getAttribute("data-event") !== "nationalday";
};
function runMarks() {
  const marks = el("div", { class: "run-marks" }, logoNode(30));
  if (showSwoosh()) {
    marks.append(
      el("img", { class: "splash-swoosh-light", src: "assets/swoosh-black.webp", alt: "" }),
      el("img", { class: "splash-swoosh-dark", src: "assets/swoosh-white.webp", alt: "" })
    );
  }
  return marks;
}

function runStat(value, label) {
  return el("div", {}, el("b", { class: "num", dir: "ltr" }, value), el("span", { class: "muted small" }, label));
}

/* Lat/lng into a w×h box, north up, kept to scale: a degree of longitude is
   cos(latitude) of a degree of latitude, which in Riyadh is 0.88 — skip it
   and every loop comes out a tenth too wide. */
function fitRoute(pts, w, h, pad) {
  const k = Math.cos((pts[0][0] * Math.PI) / 180);
  const xy = pts.map((p) => [p[1] * k, -p[0]]);
  const xs = xy.map((p) => p[0]);
  const ys = xy.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const dx = Math.max(...xs) - x0 || 1e-9;
  const dy = Math.max(...ys) - y0 || 1e-9;
  const s = Math.min((w - 2 * pad) / dx, (h - 2 * pad) / dy);
  const ox = (w - dx * s) / 2;
  const oy = (h - dy * s) / 2;
  return xy.map((p) => [ox + (p[0] - x0) * s, oy + (p[1] - y0) * s]);
}

function drawRoute(box, pts) {
  if (!pts || pts.length < 2) return box.remove();
  const d = fitRoute(pts, 200, 100, 6).map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
  box.innerHTML =
    '<svg viewBox="0 0 200 100" preserveAspectRatio="xMidYMid meet"><path d="' + d +
    '" fill="none" stroke="var(--brand)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

/* The run as a 16:9 PNG with nothing behind it — one ink on clear, to lay
   over a photo the way Strava's sticker does — handed to the phone's own
   share sheet, or downloaded where there is none. */
const RUN_INKS = [
  ["#ffffff", "aInkWhite"],
  ["#000000", "aInkBlack"],
  ["#8851F4", "aInkPurple"],
];
let runInk = RUN_INKS[0][0];
async function shareRun(r, label) {
  const blob = await runImage(r, label);
  const file = new File([blob], "werun-run.png", { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: "werun-run.png" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function runImage(r, label) {
  const W = 1920;
  const H = 1080;
  const ink = runInk;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  const font = getComputedStyle(document.documentElement).getPropertyValue("--display").trim() || "sans-serif";
  await document.fonts.ready;
  // A soft shadow so white still reads over a bright sky; the darker inks
  // need none.
  if (ink === "#ffffff") {
    g.shadowColor = "rgba(0,0,0,.35)";
    g.shadowBlur = 18;
  }
  g.fillStyle = g.strokeStyle = ink;

  if (r.points && r.points.length > 1) {
    g.lineWidth = 14;
    g.lineCap = g.lineJoin = "round";
    g.beginPath();
    fitRoute(r.points, 840, 880, 20).forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, 1000 + p[0], 100 + p[1]));
    g.stroke();
  }

  // The club's own logo, whatever an admin uploaded — same origin, so the
  // canvas stays exportable. Drawn in its own colours whatever the ink.
  const logo = new Image();
  logo.src = document.documentElement.getAttribute("data-logo") || "assets/logo.png";
  // No swoosh here, unlike the sheet: a shared image leaves the app, and
  // that waits on Nike's approval.
  try {
    await logo.decode();
    const lh = 150;
    g.drawImage(logo, 90, 200, (logo.naturalWidth / logo.naturalHeight) * lh, lh);
  } catch (e) {
    g.font = "600 110px " + font;
    g.fillText("WE RUN", 100, 330);
  }

  g.font = "500 60px " + font;
  g.fillText((r.name || label).toUpperCase(), 100, 440);
  const stats = [
    [(r.distance_m / 1000).toFixed(2) + " km", t("aRunDist")],
    [fmtClock(r.moving_s), t("aRunTime")],
    [paceOf(r.distance_m, r.moving_s), t("aRunPace")],
  ];
  if (r.hr) stats.push([r.hr + " bpm", t("aRunHr")]);
  stats.forEach(([value, name], i) => {
    const x = 100 + (i % 2) * 440;
    const y = 610 + Math.floor(i / 2) * 240;
    g.font = "600 120px " + font;
    g.fillText(value, x, y);
    g.font = "400 44px " + font;
    g.fillText(name, x, y + 64);
  });
  return new Promise((ok) => c.toBlob(ok, "image/png"));
}

// The week's daily split as a ring, conic-gradient rather than drawn SVG —
// CSS already does the arc math.
function kmRing(week) {
  const total = week.total_m;
  if (!(total > 0)) return "var(--line)";
  let acc = 0;
  const stops = week.days
    .map((m, i) => ({ m, i }))
    .filter((d) => d.m > 0)
    .map((d) => {
      const from = (acc / total) * 100;
      acc += d.m;
      const to = (acc / total) * 100;
      const shade = Math.min(100, 35 + d.i * 11); // Sun..Sat, a touch stronger each day
      return "color-mix(in srgb, var(--brand) " + shade + "%, var(--card)) " + from.toFixed(2) + "% " + to.toFixed(2) + "%";
    });
  return "conic-gradient(" + stops.join(",") + ")";
}

// Sessions against the goal as one arc per session, a small gap between —
// the pips this replaced, bent round. A week past the goal grows an arc.
function sessionsRing(done, goal) {
  const n = Math.max(goal, done);
  const seg = 360 / n;
  const gap = n > 1 ? 5 : 0;
  const stops = [];
  for (let i = 0; i < n; i++) {
    const c = i < done ? "var(--brand)" : "var(--line)";
    stops.push(c + " " + (i * seg).toFixed(2) + "deg " + ((i + 1) * seg - gap).toFixed(2) + "deg");
    stops.push("transparent 0 " + ((i + 1) * seg).toFixed(2) + "deg");
  }
  return "conic-gradient(from " + gap / 2 + "deg," + stops.join(",") + ")";
}

// ponytail: a full reload after disconnect rather than re-rendering the card in place — swap if this needs to feel snappier.
function disconnectLink(path) {
  const link = el("a", { href: "#" }, t("aStravaDisconnect"));
  link.className = "muted small";
  link.addEventListener("click", (e) => {
    e.preventDefault();
    API.post(path, { action: "disconnect" })
      .then(() => window.location.reload())
      .catch(() => {});
  });
  return link;
}

/* The club's next five weeks onto the athlete's Intervals.icu calendar, which
   hands them on to the watch they linked there. The phone builds the events
   because it is what decodes a session and writes its .fit; the Worker only
   checks their shape and forwards them. Every six hours at most, from Home —
   ponytail: so a change reaches the watch the next time the app is opened, not
   the moment the coach saves it; a server-side push would need the link
   decoder in the Worker. */
const IV_SYNC_KEY = "werun-iv-sync-5"; // bump to resend everything once after a change to how sessions are written
const IV_SYNC_MS = 6 * 3600 * 1000;
const IV_DAYS = 35; // five weeks, so race week is on the watch before the athlete is in it
const IV_WEEKS = 6; // this club week and five more, so "today + 35 days" is covered even on a Saturday

function syncIntervals() {
  try {
    if (Date.now() - Number(localStorage.getItem(IV_SYNC_KEY) || 0) < IV_SYNC_MS) return;
    localStorage.setItem(IV_SYNC_KEY, String(Date.now()));
  } catch (e) {
    return; // no storage, no memory of the last send: better to skip than send on every visit
  }
  const today = localISO(new Date());
  const first = localISO(weekStartOf(new Date()));
  const weeks = [];
  for (let i = 0; i < IV_WEEKS; i++) weeks.push(API.get("/api/week?start=" + addDays(first, i * 7)).then(weekForPlan));
  const soon = ([date]) => date >= today && date <= addDays(today, IV_DAYS);
  Promise.all(weeks)
    .then((ws) => {
      const keep = [];
      const drop = [];
      for (const w of ws) {
        const p = watchPlan(w.days);
        keep.push(...p.keep.filter(soon));
        drop.push(...p.drop.filter(soon));
      }
      return Promise.all(keep.map(([date, it]) => ivEvent(date, it))).then((events) =>
        API.post("/api/intervals", { action: "sync", events: events, remove: drop.map(([date, it]) => ivId(date, it)) })
      );
    })
    .catch((e) => {
      if (e && e.code === "intervals-reconnect") toast(errorText(e));
      try {
        localStorage.removeItem(IV_SYNC_KEY); // try again next visit
      } catch (x) {}
    });
}

/* Which of one week's sessions go to the watch, and which come off it.

   The same workout twice in a day (Sunday's pair, Wednesday's) goes once.
   The same one on two days (Monday evening, Tuesday morning) stays on both
   until the athlete checks in to one; then the other comes off. "The same" is
   the line after the dash — "400m ×6 + 200m ×6" — which is how the coach
   names a session's work. Called off goes, and so does the walk/run, which
   is a club outing rather than a session to train by. */
// ponytail: the walk/run is told apart by its title; give slots a "main" switch in /admin if more need leaving out.
function watchPlan(days) {
  const keep = [];
  const drop = [];
  const same = new Map();
  for (const d of days) {
    for (const it of d.items) {
      if (it.cancelled || /walk/i.test(it.title_en)) {
        drop.push([d.date, it]);
        continue;
      }
      const k = String(it.desc_en || it.title_en).trim().toLowerCase();
      same.set(k, (same.get(k) || []).concat([[d.date, it]]));
    }
  }
  for (const list of same.values()) {
    const done = list.find(([, it]) => it.checked_in);
    const days = new Set();
    for (const x of list) {
      const ok = done ? x === done : !days.has(x[0]);
      (ok ? keep : drop).push(x);
      days.add(x[0]);
    }
  }
  return { keep: keep, drop: drop };
}

const ivId = (date, it) => "werun-" + String(it.schedule_id || it.id).replace(/[^A-Za-z0-9_-]/g, "") + "-" + date;

/* One day's session as an Intervals.icu event, with its steps written in
   Intervals.icu's own workout text when it has any (intervalsText in
   js/model.js says why not a .fit). Named in English: not every watch draws
   Arabic. */
function ivEvent(date, it) {
  const external_id = ivId(date, it);
  const at = it.kind === "session" && it.starts_at ? new Date(it.starts_at) : null;
  const start = (at && !isNaN(at) ? localISO(at) + "T" + pad2(at.getHours()) + ":" + pad2(at.getMinutes()) : date + "T" + it.at) + ":00";
  const ev = {
    external_id: external_id,
    start: start,
    name: it.title_en + (it.desc_en ? " — " + it.desc_en : ""),
    description: [it.place_en, it.map_url].filter(Boolean).join("\n"),
  };
  // A strength session is not a run: sent as one, the watch showed Tuesday's
  // "45min" as a 45-minute run. It goes as a general workout with its length
  // as a single step, so the watch has a time to count down.
  // ponytail: told apart by its title, like the walk/run in watchPlan.
  if (/strength/i.test(it.title_en)) {
    const min = /(\d+)\s*min/i.exec(it.desc_en || "");
    ev.type = "Workout";
    ev.name = "Strength workout" + (min ? " " + min[1] + "min" : "");
    if (min) ev.description = "- " + min[1] + "m" + (ev.description ? "\n\n" + ev.description : "");
    return Promise.resolve(ev);
  }
  const stepsId = it.kind === "session" ? (it.has_steps ? it.id : null) : it.steps_id;
  if (!stepsId) return Promise.resolve(ev);
  return API.get("/api/session?id=" + encodeURIComponent(stepsId))
    .then((data) => {
      const s = data.session;
      const w = decodeWorkout(sessionForPlan(s).payload);
      // Steps first: the place's map link is only text after them.
      ev.description = intervalsText(w) + (ev.description ? "\n\n" + ev.description : "");
      return ev;
    })
    .catch(() => ev); // no steps beats no session
}

/* The same four weeks as a calendar feed the phone subscribes to — how the
   week reaches an Apple Watch, which has no other way in, and any watch that
   shows the phone's calendar. */
function calendarRow() {
  let url = null;
  const link = () =>
    url
      ? Promise.resolve(url)
      : API.post("/api/calendar").then((d) => (url = d.url + (I18N.lang === "ar" ? "&lang=ar" : "")));
  const add = el("button", { type: "button", class: "btn" }, t("aCalAdd"));
  add.addEventListener("click", () =>
    link()
      .then((u) => (window.location.href = u.replace(/^https?:/, "webcal:")))
      .catch((e) => toast(errorText(e)))
  );
  const copy = el("button", { type: "button", class: "btn" }, t("aCalCopy"));
  copy.addEventListener("click", () =>
    link()
      .then((u) => navigator.clipboard.writeText(u))
      .then(() => toast(t("aCalCopied")))
      .catch((e) => toast(errorText(e)))
  );
  return el(
    "div",
    { class: "stack" },
    el("p", { class: "muted small" }, t("aCalHint")),
    el("div", { class: "row", style: "gap:12px;flex-wrap:wrap" }, add, copy)
  );
}

/* How a session reaches the watch, as four boxes and three arrows: the steps
   happen on two different sites, and a list of sentences did not make that
   clear. Opens by itself once per phone for an athlete not yet linked (from
   loadMileage, which already knows); Settings shows the same steps inline. */
const WATCH_GUIDE_KEY = "werun-watch-guide";

const flowStep = (n, title, body, extra) =>
  el("div", { class: "flow-step" }, el("span", { class: "flow-n", "aria-hidden": "true" }, n),
    el("div", { class: "stack", style: "gap:4px" }, el("strong", {}, title), el("p", { class: "muted small" }, body), extra));
const flowArrow = () => el("div", { class: "flow-arrow", "aria-hidden": "true" }, "↓");

// The three Intervals.icu steps, shared by the guide and the Settings card.
function ivSteps() {
  return [
    el("li", {}, flowStep("1", t("aFlow1"), t("aFlow1b"),
      el("a", { class: "btn sm", href: "https://intervals.icu", target: "_blank", rel: "noopener noreferrer" }, "intervals.icu"))),
    flowArrow(),
    el("li", {}, flowStep("2", t("aFlow2"), t("aFlow2b"))),
    flowArrow(),
    el("li", {}, flowStep("3", t("aFlow3"), t("aFlow3b"),
      connectButton("/api/intervals", { type: "button", class: "btn sm primary" }, t("aIntervalsConnect")))),
  ];
}

function watchGuide() {
  openSheet(t("aFlowTitle"), el("div", { class: "card pad stack" },
    el("h2", {}, t("aFlowTitle")),
    el("ol", { class: "flow" }, ...ivSteps(), flowArrow(), el("li", {}, flowStep("✓", t("aFlow4"), t("aFlow4b")))),
    el("p", { class: "muted small" }, t("aFlowApple"))));
}

function maybeWatchGuide() {
  if (meSheet) return true; // another sheet is up; try again next visit
  try {
    if (localStorage.getItem(WATCH_GUIDE_KEY)) return false;
    localStorage.setItem(WATCH_GUIDE_KEY, "1");
  } catch (e) {
    return false;
  }
  watchGuide();
  return true;
}

/* After that first guide, an athlete still without Intervals.icu gets a
   bubble from the badge in the corner — the way to Settings — for ten
   seconds, once each time the app is opened rather than on every Home. */
let IV_NUDGED = false;
function ivNudge() {
  const badge = document.querySelector(".appbar .me-badge:not(.search-btn)");
  if (IV_NUDGED || !badge) return;
  IV_NUDGED = true;
  const r = badge.getBoundingClientRect();
  const rtl = document.documentElement.getAttribute("dir") === "rtl";
  const tip = el("button", { type: "button", class: "nudge", onclick: () => { tip.remove(); openApps(); } }, t("aIvNudge"));
  tip.style.top = r.bottom + 10 + "px";
  // From the badge's own edge, so the arrow sits under it in either direction.
  tip.style.insetInlineStart = (rtl ? innerWidth - r.right : r.left) + "px";
  tip.style.setProperty("--arrow", r.width / 2 - 7 + "px");
  document.body.append(tip);
  setTimeout(() => tip.remove(), 10000);
}

/* "Good morning, Sara" — the greeting swaps with the clock, not with data
   that needs a fetch, so it draws before the week does. */
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";

function greetingHeader(user) {
  const hour = new Date().getHours();
  const key = hour < 12 ? "aGreetMorning" : hour < 18 ? "aGreetAfternoon" : "aGreetEvening";
  return el(
    "div",
    { class: "greet" },
    el("span", { class: "greet-date" }, new Date().toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" })),
    el("h1", {}, t(key, { name: firstName(user.name) }), " ", roleTag(roleOf(user)))
  );
}

/* The week read two ways: how many sessions they have checked in to, and
   what is still ahead of them to join or turn up for. */
function weekSoFar(days, today) {
  // Not called off, not on a day already gone, and not this morning's session
  // two hours after it started — that is behind them however much of today
  // is left.
  const stillToCome = (it, date) => {
    if (it.cancelled || date < today) return false;
    const shuts = closesTime(it, date);
    return shuts === null || Date.now() <= shuts;
  };
  let done = 0;
  const ahead = [];
  for (const d of days || []) {
    for (const it of d.items || []) {
      if (it.checked_in) done++;
      if (stillToCome(it, d.date)) ahead.push({ it: it, date: d.date });
    }
  }
  return { done: done, ahead: ahead };
}

/* Sessions run against sessions meant, and the kilometres they came to, as
   two rings one inside the other: the outer is the goal, one arc a session
   (three of five is a thing you count at a glance and 60% is not), the inner
   the week's daily split. Tapping the rings swaps which one the centre reads
   out. The kilometres land on their own (`miles`, see loadMileage) and are
   drawn in when they do; until then, or without any, the rings are sessions. */
function goalCard(done, user, miles) {
  const goal = Math.max(1, Number(user.week_goal) || 3);
  const inner = el("span", { class: "loop-in" });
  const n = el("span", { class: "loop-n num", dir: "ltr" });
  const unit = el("span", { class: "loop-u" });
  const ring = el(
    "button",
    { type: "button", class: "loop", disabled: true, "aria-label": t("aLoopSwap") },
    el("span", { class: "loop-out", style: "background:" + sessionsRing(done, goal) }),
    inner,
    el("span", { class: "loop-hole" }, n, unit)
  );
  const source = el("span", { class: "loop-src muted small" });
  const kmStat = el("div", { class: "loop-stat km" });
  const detail = el("div", {});
  const sStat = el(
    "div",
    { class: "loop-stat on" },
    el("b", { class: "num", dir: "ltr" }, done + " / " + goal),
    el("span", { class: "muted small" }, t("aLoopSessions"))
  );
  let week = null;
  let km = false;

  const draw = () => {
    ring.classList.toggle("km", km);
    // Two numbers and a slash read backwards in an Arabic line otherwise.
    n.textContent = km ? (week.total_m / 1000).toFixed(1) : done + "/" + goal;
    unit.textContent = km ? "km" : t("aLoopSessions");
    sStat.classList.toggle("on", !km);
    kmStat.classList.toggle("on", km);
    detail.textContent = "";
    detail.append(km ? kmDays(week) : el("p", { class: "muted small" }, done >= goal ? t("aGoalHit") : t("aGoalLeft", { n: goal - done })));
  };
  ring.addEventListener("click", () => {
    km = !km;
    draw();
  });
  draw();

  miles.then((r) => {
    const m = r.km;
    // Not on Intervals.icu: the one-tap way on, in the corner the logo
    // takes once they are.
    if (r.offerIv) {
      source.append(
        connectButton("/api/intervals", { type: "button", class: "btn sm iv-connect", "aria-label": t("aIntervalsConnect") },
          [el("span", { class: "iv-logo", html: IV_LOGO }), t("aConnectShort")])
      );
    }
    if (m) {
      week = Object.assign({}, m.week, { total_m: m.week.total_m || 0, source: m.source });
      if (m.source === "Intervals.icu") source.append(el("span", { class: "iv-logo", title: m.source, html: IV_LOGO }));
      else source.prepend(m.source);
      inner.style.background = kmRing(week);
      kmStat.append(
        el("b", { class: "num", dir: "ltr" }, (week.total_m / 1000).toFixed(1)),
        el("span", { class: "muted small" }, "km")
      );
      ring.disabled = false;
    }
  });

  return el(
    "div",
    { class: "card pad stack" },
    el("div", { class: "goal-head" }, el("h2", { class: "grow" }, t("aThisWeek")), source),
    el(
      "div",
      { class: "loop-wrap" },
      ring,
      el("div", { class: "loop-side" }, sStat, kmStat, detail, coachCodeButton())
    )
  );
}

/* The coach's way to the track screen, on the screen they open on.

   It lights up when a session they put themselves down for is the one lighting
   up in the week — the same quarter-hour window every hot row answers from —
   so the coach standing at the track finds the code lit. Every other coach has
   the same button, unlit: any of them can hand out a code, only one of them is
   there. Not offered to athletes at all. */
function coachCodeButton() {
  if (!Auth.isCoach()) return null;
  return el("button", { class: "btn sm code-btn", type: "button", onclick: openCode }, t("aWeekCode"));
}

/* Which of this coach's own ticks the button should burn for: the first one
   whose window has not shut yet. The ticker does the rest, so a button drawn
   an hour early lights itself when the hour comes.

   The rota arrived after the code that reads it and its table may not be
   there yet, so a refusal here leaves an ordinary button rather than no
   button — see lib/weekplan.js for the same shape. */
function lightCoachCode(root, days) {
  const btn = root.querySelector(".code-btn");
  if (!btn || !Auth.user) return;

  // The club's next session is what the button opens until the rota names a
  // better answer, so a coach standing in for somebody still has a code to
  // hand out.
  const ahead = sessionsAhead(days);
  CODE_TARGET = ahead[0] || null;

  API.post("/api/coach/rota", { action: "list" })
    .then((d) => armForTick(btn, ahead, d))
    .catch(() => {});
}

/* Everything still to come this week, soonest first. */
function sessionsAhead(days) {
  const ahead = [];
  for (const day of days || []) {
    for (const it of day.items || []) {
      const next = stillAhead(it, day.date);
      if (next) ahead.push(next);
    }
  }
  return ahead.sort((a, b) => a.from - b.from);
}

/* One session with its window, unless it is called off or already shut. */
function stillAhead(it, date) {
  if (it.cancelled) return null;
  const from = startsAt(it, date);
  const till = closesTime(it, date);
  if (!from || till === null || Date.now() > till) return null;
  return { it: it, date: date, from: from, till: till };
}

/* The first session this coach has ticked on the rota, lit on the button. */
function armForTick(btn, ahead, d) {
  const mine = new Set(
    (d.rota || []).filter((r) => r.user_id === Auth.user.id).map((r) => r.schedule_id + "|" + r.date)
  );
  const ticked = ahead.find((x) => x.it.schedule_id && mine.has(x.it.schedule_id + "|" + x.date));
  if (!ticked) return;
  CODE_TARGET = ticked;
  btn.dataset.hot = ticked.from.getTime() + "," + ticked.till;
  markHot(btn);
  startCountdowns();
}

/* ---------- the code, in the app ------------------------------------------

   What /coach does for the whole week, for the one session the button is
   armed for: a fresh signature every thirty seconds, drawn here by js/qr.js
   rather than fetched as an image, and the count of who has scanned it. The
   coach is already holding this phone; walking them to another page to hold
   it up was one tap too many.
   ------------------------------------------------------------------------- */

/* Which session the button opens: the one this coach is down for, or failing
   that the club's next. Set when the home screen draws. */
let CODE_TARGET = null;

function openCode() {
  const target = CODE_TARGET;
  if (!target) return toast(t("aNoCode"));
  const box = el(
    "div",
    { class: "card pad stack qr-card" },
    el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" }))
  );
  openSheet(t("aWeekCode"), box);

  // A standing slot has no session row until somebody asks for a code, which
  // is what this is: find-or-create, the same call the console makes.
  const session =
    target.it.kind === "session" && target.it.id
      ? Promise.resolve(target.it.id)
      : API.post("/api/admin/sessions", {
          action: "open",
          schedule_id: target.it.schedule_id,
          date: target.date,
        }).then((d) => d.session.id);

  session
    .then((id) => codeLoop(box, id, target.date))
    .catch((e) => {
      box.textContent = "";
      box.append(el("p", { class: "form-err" }, errorText(e)));
    });
}

/* Where this phone is, for the Worker to check against the meeting point.
   Only called when Auth.club.location_required says the admin turned the
   check on — otherwise no prompt at all. A copy of the one in js/console.js:
   the two pages share no script this belongs in. */
const here = () =>
  new Promise((ok) => {
    if (!navigator.geolocation) return ok({});
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      () => ok({}),
      { enableHighAccuracy: true, maximumAge: 60000, timeout: 10000 }
    );
  });

/* A new code every thirty seconds until the sheet goes away. The sheet being
   off the page is the stop signal — there is one sheet and closing it is the
   only way out — and the screen is held awake while it is up, because a phone
   that sleeps mid-session is the one failure that loses everybody's check-in. */
function codeLoop(box, id, date) {
  const name = el("h2", { dir: "auto" });
  // Which morning this code is for, under the name it is for: two sessions
  // in a week carry the same title, and the one on the screen has to say
  // which of them the coach is holding up.
  const day = new Date(date + "T00:00:00");
  const when = el(
    "p",
    { class: "qr-when" },
    isNaN(day)
      ? ""
      : day.toLocaleDateString(locale(), { weekday: "short" }) +
        " " +
        day.toLocaleDateString(locale(), { day: "2-digit", month: "2-digit" })
  );
  const code = el("div", { class: "qr-code" });
  const came = el("p", { class: "qr-came num" });
  const note = el("p", { class: "muted small" });
  const who = el("div", { class: "qr-who" });
  box.textContent = "";
  box.append(name, when, code, came, note, el("h3", {}, t("cWhoCame")), who);

  let lock = null;
  if (navigator.wakeLock && navigator.wakeLock.request) {
    navigator.wakeLock.request("screen").then((l) => { lock = l; }).catch(() => {});
  }
  const stop = () => {
    if (lock && lock.release) { try { lock.release(); } catch (e) {} }
    lock = null;
  };

  const tick = () => {
    if (!box.isConnected) return stop();
    (Auth.club.location_required ? here() : Promise.resolve({}))
      .then((at) => API.post("/api/admin/qr", Object.assign({ id: id }, at)))
      .then((d) => {
        if (!box.isConnected) return stop();
        name.textContent = d.name || "";
        code.innerHTML = qrSvg(d.url, "M");
        came.textContent = t("cCame", { n: d.came || 0 });
        note.textContent = d.open ? t("cScanIt") : t("cCheckinShut");
        // Names on the same beat as the code: the count above already says how
        // many, and the coach ticking people off wants to read who.
        API.post("/api/admin/sessions", { action: "roster", id: id })
          .then((r) => {
            if (box.isConnected) drawRoster(who, r.roster || []);
          })
          .catch(() => {}); // the code is the point; the list can miss a beat
        setTimeout(tick, (d.seconds || 30) * 1000 + 200);
      })
      .catch((e) => {
        if (!box.isConnected) return stop();
        code.textContent = "";
        note.textContent = errorText(e);
        setTimeout(tick, 5000);
      });
  };
  tick();
}

/* The one session that matters most right now, big, at the top of Home: the
   next one they are down for, or failing that the next one they could join.
   Everything needed to act on it is on the card, so most mornings Home is
   one tap. */
/* Laid out like the club's own session clips: a band down the start side
   with the day, and over the picture a glass box (the place on a purple pill,
   the title) with the time in a box of its own beside it. In the reader's
   language only. Two looks, as the clips have: night for an evening session
   (purple band, dark glass) and morning for one before noon (white band,
   white glass, a yellow clock). Under those, what the clip has no room for:
   the steps, the points, and staff's head count. */
function nextCard(x) {
  const it = x.it;
  const day = new Date(x.date + "T00:00:00");
  const place = side(it, "place");
  const what = side(it, "desc");
  const gif = nextGif(it);
  const time = nextTime(it, x.date);
  const dayName = day.toLocaleDateString(locale(), { weekday: "long" });
  const at = startsAt(it, x.date);
  const morning = at ? at.getHours() < 12 : false;
  const flow = isFlow(it, x.date);
  const pill = place
    ? el(
        it.map_url ? "a" : "span",
        it.map_url
          ? { class: "next-pill", href: it.map_url, target: "_blank", rel: "noopener noreferrer", title: t("aOpenMap") }
          : { class: "next-pill" },
        place
      )
    : null;
  return el(
    "div",
    { class: "card next-card" + (gif ? " has-media" : "") + (morning ? " morning" : "") + (flow ? " flow-run" : "") + (it.theme === "blue" ? " blue" : "") },
    el(
      "div",
      { class: "next-band" },
      el("div", { class: "next-kicker" }, t("aNextUp")),
      el(
        "div",
        { class: "next-day" },
        flow ? el("img", { class: "next-logo", src: "/assets/flow-logo.webp", alt: "Flow", decoding: "async" }) : null,
        // The length rides along so the CSS can size the word to fill the
        // band, as the clip does: "Monday" big, "Wednesday" as big as fits.
        el("b", { style: "--n:" + dayName.length }, dayName),
        countdownPill(it, x.date)
      ),
      it.schedule_id && !it.cancelled ? storyRing("slot:" + it.schedule_id + ":" + x.date) : null
    ),
    el(
      "div",
      { class: "next-stage" },
      gif,
      el(
        "div",
        { class: "next-row" },
        el(
          "div",
          { class: "next-box" },
          pill,
          el("button", { class: "next-title", type: "button", onclick: () => openItem(it, x.date) }, side(it, "title"))
        ),
        el(
          "div",
          { class: "next-clock" },
          el("span", { class: "next-clock-ico", "aria-hidden": "true", html: CLOCK_SVG }),
          el("b", {}, time.main),
          time.period ? el("span", {}, time.period) : null
        )
      ),
      el(
        "div",
        { class: "next-info" },
        what ? el("div", { class: "next-steps", dir: "auto" }, nextSteps(what)) : null,
        el("div", { class: "next-pts" }, el("bdi", { dir: "ltr" }, "+" + (it.points || 0)), " ", t("aPoints")),
        nextStaff(it)
      ),
      homeActions(x)
    )
  );
}

/* "8:00" and "PM" apart, as the clip sets them: the hour big, the half of
   the day small under it. */
function nextTime(it, date) {
  const at = startsAt(it, date);
  if (!at) return { main: prettyTime(it, date), period: "" };
  const parts = new Intl.DateTimeFormat(locale(), { hour: "numeric", minute: "2-digit" }).formatToParts(at);
  return {
    main: parts.filter((p) => p.type !== "dayPeriod").map((p) => p.value).join("").trim(),
    period: parts.filter((p) => p.type === "dayPeriod").map((p) => p.value).join(""),
  };
}

const CLOCK_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">' +
  '<path d="M9 6v7h7"/></svg>';

/* The slot's line read as the session's parts in order — "1 min ×5 @10K,
   500m easy, 1 min ×5 @10K" is three things to do, not one sentence. A line
   with no comma ("Long run 80min") stays one part. */
const nextSteps = (what) =>
  what.split(/\s*[,،]\s*/).filter(Boolean).flatMap((s, i) => [
    i ? el("span", { class: "next-sep", "aria-hidden": "true" }, "›") : null,
    el("span", { class: "next-step" }, s),
  ]);

/* Staff only (the Worker sends the counts to nobody else): how many are down
   for it, and on the day how many of them have scanned, as a bar filling up. */
function nextStaff(it) {
  if (it.coming == null && it.came == null) return null;
  const coming = it.coming || 0;
  const came = it.came;
  const bar = came != null
    ? el("div", { class: "next-bar" }, el("i", { style: "width:" + Math.min(100, Math.round((100 * came) / Math.max(coming, came, 1))) + "%" }))
    : null;
  return el(
    "div",
    { class: "next-staff" },
    bar,
    el(
      "div",
      { class: "next-staff-t" },
      el("span", {}, t("aComing", { n: coming })),
      came != null ? el("span", { class: "came" }, t("aCame", { n: came })) : null
    )
  );
}

/* ---- Session stories: the circle at the foot of the Next Up band ----
   What the group says about this one session, as speech bubbles that pop up
   over the card one after another (STORY_MS each). They start a moment after
   Home opens (STORY_START) and go through all of them once, then stop;
   scrolled away or the app in the background, they wait, and carry on when
   the card is back. A tap on the circle plays them through once more; the
   "+" on it opens a small box on the card to add one. Any member
   can; each shows for 24 hours (the Worker's rule, routes/comments.js). They
   are the comments table under a "slot:<id>:<date>" target, so there is no
   second store to keep in step. */
const STORY_MS = 2600;
const STORY_START = 1500;
const storySeenKey = (target) => "werun.story." + target;
const storySeen = (target) => {
  try { return localStorage.getItem(storySeenKey(target)) || ""; } catch (e) { return ""; }
};

function storyRing(target) {
  const face = el("span", { class: "story-face" });
  const label = el("span", { class: "story-label" });
  const ring = el("button", { class: "story-ring", type: "button", "aria-label": t("aStories") }, face, label);
  const plus = el("button", { class: "story-plus", type: "button", "aria-label": t("aStoryAdd") }, "+");
  const wrap = el("div", { class: "story-wrap" }, ring, plus);
  const born = Date.now();
  let rows = [];
  let player = null;
  let showing = null; // the story in the bubble now, whose face the circle wears

  const draw = (list) => {
    rows = list || [];
    const last = rows[rows.length - 1];
    const who = (showing && rows.find((r) => r.id === showing.id)) || last;
    face.textContent = "";
    if (last) {
      face.append(avatarNode(who.avatar, who.name, "sm"));
      if (rows.length > 1) face.append(el("span", { class: "story-n num" }, String(rows.length)));
    } else face.append(el("span", { class: "story-empty", "aria-hidden": "true" }));
    label.textContent = last ? t("aStories") : t("aStoryAdd");
    wrap.classList.toggle("has", !!last);
    wrap.classList.toggle("fresh", !!last && last.at > storySeen(target));
  };

  // One player per card, reading `rows` as it stands, so a story posted or
  // taken down joins or leaves the round without starting it again.
  const play = () => {
    const card = wrap.closest(".next-card");
    if (!card || !rows.length) return null;
    if (!player) player = storyLoop(card, target, () => rows, (list) => draw(list || rows), (s) => { showing = s; draw(rows); });
    return player;
  };
  const playFrom = (n) => { const p = play(); if (p) p.from(n); };

  // Each tap on the circle is one story: the first, then the next, round to
  // the first again after the last.
  ring.addEventListener("click", () => (rows.length ? play() && player.step() : storyCompose(wrap, target, afterPost)));
  plus.addEventListener("click", () => storyCompose(wrap, target, afterPost));
  function afterPost(list) {
    draw(list);
    playFrom(rows.length - 1); // just the one you posted
  }

  draw([]);
  API.post("/api/comments", { action: "list", target: target })
    .then((d) => {
      draw(d.comments);
      if (!rows.length) return;
      // STORY_START from when the card was drawn, not from when the list came
      // back, so a slow answer does not add its wait on top.
      setTimeout(() => {
        if (wrap.isConnected && !player) playFrom(0);
      }, Math.max(0, STORY_START - (Date.now() - born)));
    })
    .catch(() => {}); // no signal, or no table yet: the circle still lets you add one
  return wrap;
}

/* The bubbles themselves: a layer over the card's picture, each story a
   speech bubble with its tail towards the circle, from `from(n)` to the
   last, once, each sliding in as the one before slides away. Only
   while the card is at least partly on the screen and the app is in front:
   an IntersectionObserver and visibilitychange hold it, and both are let go
   once the card has gone from the page (Home redrawn, or another screen). A
   tap on a bubble or on the circle (step) shows the next one, round to the
   first after the last, and only that one: the round stops for the reader
   who has taken it over. `onShow` is told whose story is up (null once the
   bubble has gone), so the circle can wear that face. Your own (or any, for a coach or an admin)
   carries a Delete. */
function storyLoop(card, target, getRows, redraw, onShow) {
  const stage = card.querySelector(".next-stage");
  let layer = stage.querySelector(".story-layer");
  if (!layer) {
    layer = el("div", { class: "story-layer", "aria-live": "polite" });
    stage.append(layer);
  }
  let i = 0;
  let timer = null;
  let started = false; // a pass is under way, and has not reached the end
  let manual = false; // the reader is tapping through: one at a time
  let onScreen = true;

  const live = () => started && onScreen && !document.hidden;
  const io = "IntersectionObserver" in window
    ? new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; onScreen ? resume() : hold(); }, { threshold: 0.3 })
    : null;
  if (io) io.observe(card);
  const onVis = () => (document.hidden ? hold() : resume());
  document.addEventListener("visibilitychange", onVis);
  const alive = () => {
    if (card.isConnected) return true;
    clearTimeout(timer);
    if (io) io.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    return false;
  };

  // Every bubble still showing slides away; the next one, if any, is
  // already on its way in over the same spot (the layer is one grid cell).
  const clear = (now) => {
    onShow(null);
    if (now) { layer.textContent = ""; return; }
    for (const old of layer.querySelectorAll(".story-bubble:not(.out)")) {
      old.classList.add("out");
      setTimeout(() => old.remove(), 300);
    }
  };
  function hold() {
    clearTimeout(timer);
    timer = null;
    clear();
  }
  function resume() {
    if (!alive() || !live() || timer) return;
    timer = setTimeout(show, 300);
  }
  const after = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(show, ms);
  };

  function show() {
    timer = null;
    if (!alive() || !live()) return;
    const rows = getRows();
    if (i >= rows.length) { started = false; return clear(); } // the end of the pass
    const s = rows[i++];
    clear();
    const bubble = el(
      "div",
      { class: "story-bubble", role: "status" },
      avatarNode(s.avatar, s.name, "sm"),
      el("div", { class: "story-say" }, el("b", {}, s.name), el("p", { dir: "auto" }, s.body))
    );
    if (s.can_delete) {
      bubble.append(el("button", { class: "story-del", type: "button", onclick: (e) => {
        e.stopPropagation();
        clearTimeout(timer);
        timer = null;
        if (!confirm(t("aCommentDelQ"))) return after(1200);
        API.post("/api/comments", { action: "delete", id: s.id })
          .then((d) => {
            i = Math.max(0, i - 1); // the ones after it have moved up one
            clear();
            redraw(d.comments || []);
            after(300);
          })
          .catch((err) => { toast(errorText(err)); after(300); });
      } }, t("aCommentDel")));
    }
    // A tap is the next one now, round to the first after the last, and
    // carries the pass on from there; with only one there is nothing to
    // change to, so it just goes.
    bubble.addEventListener("click", step);
    // Sat just above whatever is lowest on the card — the buttons, or the
    // box for writing one when that is open — rather than over either.
    const foot = storyFoot(stage);
    if (foot) layer.style.bottom = Math.round(stage.getBoundingClientRect().bottom - foot.getBoundingClientRect().top + 10) + "px";
    layer.append(bubble);
    onShow(s);
    if (s.at > storySeen(target)) {
      try { localStorage.setItem(storySeenKey(target), s.at); } catch (e) {}
      redraw(null); // the ring goes quiet once the newest has been shown
    }
    // Tapped to, it stays a little longer: the reader is reading at their own pace.
    timer = manual ? setTimeout(() => { timer = null; started = false; clear(); }, STORY_MS + 1500) : setTimeout(show, STORY_MS);
  }

  function step() {
    const n = getRows().length;
    if (!n) return;
    i %= n;
    started = true;
    manual = true;
    clearTimeout(timer);
    show();
  }

  return {
    step,
    from(n) {
      i = Math.max(0, n);
      started = true;
      manual = false;
      clearTimeout(timer);
      timer = null;
      clear(true);
      resume();
    },
  };
}

/* The lowest thing on the card that a bubble must not cover: the box for
   writing a story when it is open, otherwise the buttons (homeActions). */
const storyFoot = (stage) => stage.querySelector(":scope > .story-add") || stage.querySelector(":scope > .hrow-do, :scope > .tag");

/* The small box on the card for adding one: a line of text and Post, just
   above the card's buttons, gone again once it has posted or been closed. */
function storyCompose(wrap, target, after) {
  const card = wrap.closest(".next-card");
  if (!card) return;
  const stage = card.querySelector(".next-stage");
  const open = stage.querySelector(".story-add");
  if (open) return open.querySelector("input").focus();

  const input = el("input", { type: "text", maxlength: "150", placeholder: t("aStoryPh"), dir: "auto", "aria-label": t("aStoryPh") });
  const send = el("button", { class: "btn primary sm", type: "submit" }, t("aStorySend"));
  const shut = el("button", { class: "story-shut", type: "button", "aria-label": t("aClose") }, "×");
  const form = el("form", { class: "story-add" }, input, send, shut);
  shut.addEventListener("click", () => form.remove());
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const body = input.value.trim();
    if (!body) return input.focus();
    send.disabled = true;
    API.post("/api/comments", { action: "add", target: target, text: body })
      .then((d) => {
        form.remove();
        after(d.comments || []);
      })
      .catch((err) => toast(errorText(err)))
      .finally(() => { send.disabled = false; });
  });
  // Just above the card's buttons.
  stage.insertBefore(form, storyFoot(stage));
  input.focus();
}

/* The animation an admin put on this session's weekly slot (/admin, Theme),
   behind the card while it is the one Next Up shows. A GIF or animated WebP
   rather than a video, because an iPhone in Low Power Mode will not start a
   video by itself and puts a play button on it instead; a picture just plays.
   Not at all for somebody who asked for less motion or less data. */
function nextGif(it) {
  const src = it.schedule_id && (Auth.club.nextup_gifs || {})[it.schedule_id];
  if (!src || matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  if (navigator.connection && navigator.connection.saveData) return null;
  // Fades in once it has arrived (app.css, .next-gif.on), never as a half-drawn frame.
  const img = el("img", { class: "next-gif", alt: "", "aria-hidden": "true", decoding: "async" });
  img.addEventListener("load", () => requestAnimationFrame(() => img.classList.add("on")), { once: true });
  img.src = src;
  return img;
}

function homeList(titleKey, rows, emptyKey) {
  return el(
    "div",
    { class: "card pad stack" },
    el("h3", {}, t(titleKey)),
    rows.length ? el("div", { class: "hrows" }, rows.map(homeRow)) : el("p", { class: "empty" }, t(emptyKey))
  );
}

/** The way in to whatever a row is: a workout, or a standing slot's summary. */
const openItem = (item, date) =>
  go(item.kind === "session" ? "session/" + item.id : "plan/" + item.schedule_id + "/" + date);

function homeRow(x) {
  const it = x.it;
  const day = new Date(x.date + "T00:00:00");
  const place = side(it, "place");
  const what = side(it, "desc");

  // No coach name here. The home screen is the athlete's own three lines —
  // where, what it is worth, how long until it starts — and who is taking it
  // is the same name on nearly every row of the week; it is on the session's
  // own card a tap away, where it means something.
  // Everything under the title on one wrapping line, so a row is two lines
  // and the week reads straight down. A coach or leader also sees how many
  // are down for it — nobody's name; an athlete gets no such field at all.
  const meta = el(
    "div",
    { class: "slot-meta" },
    place && it.map_url
      ? el("a", { class: "place", href: it.map_url, target: "_blank", rel: "noopener noreferrer",
                  title: t("aOpenMap"), onclick: (e) => e.stopPropagation() }, place)
      : place ? el("span", { class: "place" }, place) : null,
    what ? el("span", { dir: "auto" }, what) : null,
    el("span", {}, t("aPts", { n: it.points })),
    it.coming != null ? el("span", { class: "coming" }, t("aComing", { n: it.coming })) : null,
    it.came != null ? el("span", { class: "coming" }, t("aCame", { n: it.came })) : null
  );
  const soon = countdownPill(it, x.date);
  if (soon) meta.append(soon);

  return el(
    "div",
    // Not down for it yet: one button, small, at the end of the row.
    { class: "hrow" + (it.registered || it.checked_in ? "" : " open") + (isFlow(it, x.date) ? " flow-run" : "") + (it.theme === "blue" ? " blue" : "") },
    el(
      "div",
      { class: "hrow-when" },
      el("span", { class: "wd" }, day.toLocaleDateString(locale(), { weekday: "short" })),
      el("span", { class: "num" }, prettyTime(it, x.date))
    ),
    el(
      "div",
      { class: "grow" },
      el("button", { class: "hrow-title", type: "button", onclick: () => openItem(it, x.date) }, side(it, "title")),
      meta
    ),
    homeActions(x)
  );
}

/* What you can do about a row, from where you stand: nothing once you have
   scanned, the code and a way out once you are down for it, and otherwise
   the one tap that puts you down. */
function homeActions(x) {
  const it = x.it;
  if (it.checked_in) return el("span", { class: "tag done" }, t("aCheckedIn"));

  if (!it.registered) return el("div", { class: "hrow-do" }, signupButton(x, true));

  return el(
    "div",
    { class: "hrow-do" },
    // The same scan the session screen offers, off until the code is live —
    // the Worker refuses a code outside the window either way.
    el(
      "button",
      {
        class: "btn sm primary",
        type: "button",
        disabled: !checkinLive(it, x.date),
        onclick: () => Scan.open((c) => go("c/" + c.session + "/" + c.slot + "/" + c.sig)),
      },
      t("aCheckIn")
    ),
    miskEntryButton(it, x.date),
    signupButton(x, false)
  );
}

/* Putting a name down, and taking it off again. Nothing to offer on a session
   the coach opened outside the standing week: it has no slot to sign against,
   and turning up to it was never something you said in advance. */
function signupButton(x, on) {
  if (!x.it.schedule_id) return null;
  const btn = el("button", { class: "btn sm" + (on ? " primary" : ""), type: "button" }, t(on ? "aRegister" : "aCancelReg"));
  btn.addEventListener("click", () =>
    on && isMisk(x.it) ? miskSheet(btn, x.it.schedule_id, x.date) : saveSignup(btn, x.it.schedule_id, x.date, on));
  return btn;
}

/* The one write behind every one of these buttons. Redraws the screen from
   the server by default — the home screen moves the row between two lists,
   which is not something a caller can patch in place — but a caller with a
   lighter answer of its own may pass one: a plan or session page is one card
   whose shape does not change, and re-running the whole route just to flip
   one control is a second network trip an athlete's tap has to wait through. */
function saveSignup(node, scheduleId, date, on, after, extra) {
  node.disabled = true;
  API.post("/api/signups", Object.assign({ action: on ? "join" : "leave", schedule_id: scheduleId, date: date }, extra))
    .then(() => {
      toast(t(on ? "aRegistered" : "aCancelled"));
      (after || render)();
    })
    .catch((e) => {
      node.disabled = false;
      // A slot the Worker knows is at Misk, on a day this page did not
      // (moved there for one evening): ask the Misk questions after all.
      if (e.code === "rules-needed") return miskSheet(node, scheduleId, date, after);
      toast(errorText(e));
    });
}

/* Misk City Track lets nobody in who has not read its rules, and lets a car
   in only by its plate — so a signup there goes through a sheet asking both.
   The plate is optional (plenty come on foot) and remembered on this phone
   for next Monday. The Worker holds the same line (routes/signups.js). */
/* Wednesday morning is run with Flow, so every one of them wears Flow's brown
   and the Next Up card carries their mark (app.css, .flow-run). Read from the day
   and the hour rather than a slot id, so a retimed or republished Wednesday
   morning stays Flow's; a race or Pink Run that takes the morning keeps its own. */
function isFlow(it, date) {
  if (!it || it.theme) return false;
  const at = startsAt(it, date);
  return !!at && at.getDay() === 3 && at.getHours() < 12;
}

const isMisk = (it) => /misk/i.test(String((it && it.place_en) || ""));
const PLATE_KEY = "werun_plate";

function miskSheet(node, scheduleId, date, after) {
  let saved = "";
  try {
    saved = localStorage.getItem(PLATE_KEY) || "";
  } catch (e) {}
  const plate = el("input", { type: "text", id: "f-plate", maxlength: "16", autocomplete: "off", dir: "auto", value: saved, placeholder: t("aPlatePh") });
  const agree = el("input", { type: "checkbox", id: "f-rules" });
  const send = el("button", { class: "btn primary lg block", type: "submit", disabled: true }, t("aRegister"));
  agree.addEventListener("change", () => (send.disabled = !agree.checked));
  const form = el(
    "form",
    {
      class: "stack misk-form",
      onsubmit: (e) => {
        e.preventDefault();
        if (!agree.checked) return;
        const p = plate.value.trim();
        try {
          if (p) localStorage.setItem(PLATE_KEY, p);
          else localStorage.removeItem(PLATE_KEY);
        } catch (err) {}
        closeMe();
        saveSignup(node, scheduleId, date, true, after, { rules: true, plate: p });
      },
    },
    el("h2", {}, t("aMiskTitle")),
    el("ul", { class: "misk-rules" }, ["aMiskRule1", "aMiskRule2", "aMiskRule3", "aMiskRule4", "aMiskRule5"].map((k) => el("li", {}, t(k)))),
    field("aPlate", plate),
    el("label", { class: "sw", for: "f-rules" }, agree, el("span", {}, t("aMiskAgree"))),
    send
  );
  openSheet(t("aMiskTitle"), el("div", { class: "card pad" }, form));
}

/* The week's Misk entry QR, for someone down for tonight's Misk session —
   shown only when the phone says it is within 300 m of the gate; the Worker
   checks the distance and the day, and holds the picture until then. */
function miskEntryButton(it, date) {
  if (!isMisk(it) || !it.registered || it.cancelled) return null;
  const btn = el("button", { class: "btn sm", type: "button" }, t("aMiskEntry"));
  btn.addEventListener("click", () => openMiskEntry(btn, it.schedule_id, date));
  return btn;
}

function openMiskEntry(btn, scheduleId, date) {
  if (!navigator.geolocation) return toast(t("aMiskGeoFail"));
  btn.disabled = true;
  const done = () => (btn.disabled = false);
  navigator.geolocation.getCurrentPosition(
    (p) =>
      API.post("/api/misk/entry", { schedule_id: scheduleId, date: date, lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy })
        .then((r) => {
          done();
          openSheet(
            t("aMiskEntry"),
            el(
              "div",
              { class: "card pad stack misk-entry" },
              el("h2", {}, t("aMiskEntry")),
              el("img", { class: "misk-qr", src: r.img, alt: t("aMiskEntry") }),
              el("p", { class: "muted small" }, t("aMiskShow"))
            )
          );
        })
        .catch((e) => {
          done();
          const m = e.data && e.data.m;
          toast(e.code === "entry-far" && m ? t("aMiskFar", { d: m >= 1000 ? (m / 1000).toFixed(1) + " km" : m + " m" }) : errorText(e));
        }),
    (err) => {
      done();
      toast(t(err && err.code === 1 ? "aMiskGeoDenied" : "aMiskGeoFail"));
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
  );
}

/* The same choice, in the corner of a session's own card: "I'm coming", and
   your own face once you are. It writes the row the home screen writes, so
   the two can never disagree — and tapping the face takes the name off.
   Nothing to offer on a session called off, or on one the coach opened
   outside the standing week, which has no slot to sign against.

   Swapped in place rather than through render(): the card around it does not
   change shape either way, so there is nothing a full-page redraw buys here
   beyond a second wait for /api/week or /api/session to come back — on a slow
   connection that gap reads as the tap not having worked at all. */
function signupControl(item, date) {
  if (!item.schedule_id || item.cancelled) return null;
  const wrap = el("span", {});
  const draw = () => {
    wrap.textContent = "";
    wrap.append(signupNode(item, date, draw));
    const entry = miskEntryButton(item, date);
    if (entry) wrap.append(entry);
  };
  draw();
  return wrap;
}

function signupNode(item, date, draw) {
  const on = !item.registered;
  const node = item.registered
    ? el(
        "button",
        { class: "signup-on", type: "button", title: t("aCancelReg"), "aria-label": t("aCancelReg") },
        avatarNode(Auth.user.avatar, Auth.user.name, "sm")
      )
    : el("button", { class: "btn sm primary", type: "button" }, t("aRegister"));
  const after = () => {
    item.registered = on;
    draw();
  };
  node.addEventListener("click", () =>
    on && isMisk(item) ? miskSheet(node, item.schedule_id, date, after) : saveSignup(node, item.schedule_id, date, on, after)
  );
  return node;
}

/* The week: seven cards, Monday first, the coach's sessions on the days
   they happen. Today is outlined; a session is a button into its detail. */
SCREENS.week = function (args) {
  const today = localISO(new Date());
  const thisWeek = localISO(weekStartOf(new Date()));
  const start = /^\d{4}-\d{2}-\d{2}$/.test(args[0] || "") ? localISO(weekStartOf(new Date(args[0] + "T00:00:00"))) : thisWeek;

  // icon() hands back markup, so it goes in through `html` rather than as text.
  const arrow = (dir) => el("span", { style: "display:inline-flex", html: icon(dir < 0 ? ICON_PATH.left : ICON_PATH.right) });
  const head = el(
    "div",
    { class: "week-head" },
    el("button", { class: "btn icon", "aria-label": t("aPrevWeek"), onclick: () => go("week/" + addDays(start, -7)) }, arrow(-1)),
    el("h2", {}, start === thisWeek ? t("aThisWeek") : t("aWeekOf", { date: shortDate(start) })),
    el("button", { class: "btn icon", "aria-label": t("aNextWeek"), onclick: () => go("week/" + addDays(start, 7)) }, arrow(1))
  );
  const list = el("div", { class: "days rise" }, el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));
  const strip = el("div", { class: "daystrip" });
  const card = el("div", { class: "card pad stack" }, head, strip, list);

  API.get("/api/week?start=" + start)
    .then(weekForPlan)
    .then((data) => {
      list.textContent = "";
      const any = data.days.some((d) => d.items && d.items.length);
      const cards = data.days.map((d) => dayCard(d, today));
      list.append(...cards);
      strip.append(...data.days.map((d, i) => stripDay(d, today, cards[i])));
      if (!any) list.append(el("p", { class: "empty" }, t("aNothingWeek")));
      startCountdowns();
    })
    .catch((e) => {
      list.textContent = "";
      list.append(el("p", { class: "form-err" }, errorText(e)));
    });
  return el("div", { class: "stack week-screen" }, planToggle(), card);
};

function longDate(iso) {
  const d = new Date(iso + "T00:00:00");
  return isNaN(d) ? iso : d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });
}

function shortDate(iso) {
  const d = new Date(iso + "T00:00:00");
  return isNaN(d) ? iso : d.toLocaleDateString(locale(), { day: "numeric", month: "short" });
}

/* One day: its name across the top, so the sessions under it have the whole
   width of a phone rather than what a date column leaves them. Days already
   gone are dimmed, so the eye lands on what is still to run. */
function dayCard(d, today) {
  const date = new Date(d.date + "T00:00:00");
  const when = el(
    "div",
    { class: "day-date" },
    el("span", { class: "wd" }, date.toLocaleDateString(locale(), { weekday: "long" })),
    el("span", { class: "dm" }, date.toLocaleDateString(locale(), { day: "numeric", month: "short" })),
    d.date === today ? el("span", { class: "tag open" }, t("aToday")) : null
  );
  const cls = "day" + (d.date === today ? " today" : d.date < today ? " past" : "");
  const items = d.items || [];
  if (!items.length) return el("div", { class: cls + " rest" }, when, el("div", { class: "day-rest" }, t("aRestDay")));
  return el("div", { class: cls }, when, el("div", { class: "day-body slots" }, items.map((it) => slotRow(it, d.date))));
}

/* The week at a glance above the list: a letter, the date, and a dot for each
   session. Tapping one brings that day up and lights it for a moment. */
function stripDay(d, today, card) {
  const date = new Date(d.date + "T00:00:00");
  const n = (d.items || []).filter((it) => !it.cancelled).length;
  const done = (d.items || []).some((it) => it.checked_in);
  return el(
    "button",
    {
      type: "button",
      class: "sday" + (d.date === today ? " today" : d.date < today ? " past" : ""),
      "aria-label": longDate(d.date),
      onclick: () => {
        card.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        card.classList.remove("flash");
        void card.offsetWidth;
        card.classList.add("flash");
      },
    },
    el("span", { class: "sd-wd" }, date.toLocaleDateString(locale(), { weekday: "narrow" })),
    el("span", { class: "sd-n num" }, String(date.getDate())),
    el("span", { class: "sd-dots" + (done ? " done" : "") }, Array.from({ length: Math.min(n, 3) }, () => el("i")))
  );
}

/* One thing on one day, and always a way in: a published workout opens the
   whole session, a standing one opens its summary. Only a session called off
   stays flat, because there is nothing left to say about it. */
function slotRow(item, date) {
  const meta = slotMeta(item, side(item, "place"));
  // What the session is, under the name. The title says which session this
  // is and this says what it asks of you — "45min + strides" — so a reader
  // scanning the week can tell Sunday's easy 45 from Saturday's long 80
  // without opening either.
  const what = side(item, "desc");
  const note = side(item, "note");

  const body = el(
    "div",
    { class: "grow" },
    el("div", { class: "slot-title" }, side(item, "title")),
    what ? el("div", { class: "slot-desc", dir: "auto" }, what) : null,
    meta,
    note ? el("div", { class: "slot-note" }, note) : null,
    raceLink(item) ? el("div", { class: "race-cta" }, t("aRaceRegister")) : null
  );

  const clock = el("div", { class: "slot-at num" }, prettyTime(item, date));
  const tag = slotTag(item, date);
  // Not on one that has been called off: there is nothing to count down to.
  const soon = item.cancelled ? null : countdownPill(item, date);
  if (soon) meta.append(soon);

  const node = item.theme === "race" ? raceNode(item, date, clock, body, tag) : slotNode(item, date, clock, body, tag);
  if (item.theme === "pink" || item.theme === "blue") node.classList.add(item.theme);
  if (isFlow(item, date)) node.classList.add("flow-run");
  lightWhenLive(node, item, date);
  return node;
}

/* The club's race, in place of an ordinary session that one day: purple, with
   its mark, and the whole row opens the sign-up page rather than the plan. The
   address is checked again here because it goes straight into window.open. */
const raceLink = (item) => (item.theme === "race" && /^https:/i.test(item.link_url || "") ? item.link_url : "");

/* A background rather than an <img>, so it is never a stray image to the page. */
const raceMark = () => el("span", { class: "race-mark", "aria-hidden": "true" });

function raceNode(item, date, clock, body, tag) {
  const link = raceLink(item);
  const go_ = link
    ? () => window.open(link, "_blank", "noopener,noreferrer")
    : () => go("plan/" + item.schedule_id + "/" + date);
  if (item.cancelled) return el("div", { class: "slot off" }, clock, body, tag);
  // Clock and tag ride in the text column, so the mark and the words share the
  // row's width instead of the clock taking a third of it.
  body.prepend(clock);
  if (tag) body.append(tag);
  return el("button", { class: "slot race", type: "button", onclick: go_ }, raceMark(), body);
}

/* The line under the title: where, what it is worth, and who has it. */
function slotMeta(item, place) {
  const meta = el("div", { class: "slot-meta" });
  if (place) {
    meta.append(
      item.map_url
        ? el("a", { class: "place", href: item.map_url, target: "_blank", rel: "noopener noreferrer",
                    title: t("aOpenMap"), onclick: (e) => e.stopPropagation() }, place)
        : el("span", { class: "place" }, place)
    );
  }
  if (item.kind === "session") meta.append(el("span", {}, t("aPts", { n: item.points })));
  // Who is taking it, when it has been said. Most slots have the same coach
  // every week, and a row that repeats the name four times down one day is
  // noise — so this is left off until somebody fills it in.
  if (item.coach) meta.append(el("span", { class: "who", dir: "auto" }, t("aWithCoach", { name: item.coach })));
  if (item.coming != null) meta.append(el("span", { class: "coming" }, t("aComing", { n: item.coming })));
  if (item.came != null) meta.append(el("span", { class: "coming" }, t("aCame", { n: item.came })));
  return meta;
}

/* The row itself: a published workout opens the session, a standing one its
   summary, and one called off opens nothing. */
function slotNode(item, date, ...parts) {
  if (item.kind === "session") {
    return el("button", { class: "slot open", type: "button", onclick: () => go("session/" + item.id) }, ...parts);
  }
  if (item.cancelled) return el("div", { class: "slot off" }, ...parts);
  return el("button", { class: "slot", type: "button", onclick: () => go("plan/" + item.schedule_id + "/" + date) },
    ...parts);
}

/* Lit from a quarter of an hour out until check-in shuts. On a phone held at
   the track the row you want is the one glowing, and it is the same window
   the check-in tag is already answering from. */
function lightWhenLive(node, item, date) {
  if (item.cancelled) return;
  const from = startsAt(item, date);
  const till = closesTime(item, date);
  if (!from || till === null) return;
  node.dataset.hot = from.getTime() + "," + till;
  markHot(node);
}

/* The glow on or off, from the window written on the row. Fifteen minutes,
   because that is when people are arriving, not when they are deciding. */
const HOT_BEFORE = 15 * 60000;
function markHot(node) {
  const at = String(node.dataset.hot).split(",");
  const now = Date.now();
  node.classList.toggle("hot", now >= Number(at[0]) - HOT_BEFORE && now <= Number(at[1]));
}

/* ---------- one standing session -----------------------------------------

   What the week row cannot hold: the whole place, what it is worth, how long
   until it starts, and the way in at the track. The slots the coach has
   published a workout for skip this and open the workout itself.
   ------------------------------------------------------------------------- */

SCREENS.plan = function (args) {
  const id = String(args[0] || "");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(args[1] || "") ? args[1] : localISO(new Date());
  const box = el("div", { class: "stack" }, el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));

  // The week the day belongs to: /api/week is the one endpoint that merges
  // the pattern, the changes and the published sessions, and a second way of
  // resolving a single day would be a second answer waiting to disagree.
  API.get("/api/week?start=" + localISO(weekStartOf(new Date(date + "T00:00:00"))))
    .then(weekForPlan)
    .then((data) => {
      const day = (data.days || []).find((d) => d.date === date);
      const item = day && (day.items || []).find((it) => String(it.schedule_id) === id);
      box.textContent = "";
      if (!item) return box.append(el("div", { class: "card pad" }, el("p", { class: "empty" }, t("aNoSuchSlot"))));
      // Published between the week screen and this one: the workout says more.
      if (item.kind === "session") return go("session/" + item.id);
      box.append(planCard(item, date));
      startCountdowns();
    })
    .catch((e) => {
      box.textContent = "";
      box.append(el("div", { class: "card pad" }, el("p", { class: "form-err" }, errorText(e))));
    });

  return el(
    "div",
    { class: "stack" },
    el("button", { class: "btn sm backlink", onclick: () => go("week") }, t("aBack")),
    box
  );
};

/* The facts every session has, whether or not it carries a workout: the
   place — tappable when the coach has dropped a pin on it — what the session
   is, and the points. */
function whereAndWorth(item) {
  const facts = el("div", { class: "plan-facts" });
  const place = side(item, "place");
  if (place) {
    facts.append(
      el(
        "div",
        {},
        el("span", { class: "l" }, t("aWhere")),
        item.map_url
          ? el("a", { class: "place", href: item.map_url, target: "_blank", rel: "noopener noreferrer", title: t("aOpenMap") }, place)
          : el("span", {}, place)
      )
    );
  }
  // What it is, in a line: "80 min easy on the trail". The coach writes it
  // once on the standing slot and every session published into that slot
  // carries it, so nothing shows here until somebody has written one.
  const what = side(item, "desc");
  if (what) {
    facts.append(el("div", {}, el("span", { class: "l" }, t("aDetails")), el("span", { dir: "auto" }, what)));
  }
  if (item.coach) {
    facts.append(el("div", {}, el("span", { class: "l" }, t("aCoach")), el("span", { dir: "auto" }, item.coach)));
  }
  facts.append(el("div", {}, el("span", { class: "l" }, t("aWorth")), el("span", {}, t("aPts", { n: item.points }))));
  return facts;
}

function planCard(item, date) {
  const soon = item.cancelled ? null : countdownPill(item, date);
  const note = side(item, "note");
  return el(
    "div",
    { class: "card pad stack" },
    planHead(item, date),
    planWhen(item, date),
    soon,
    whereAndWorth(item),
    note ? el("p", { class: "slot-note" }, note) : null,
    joinParts(item, date),
    stepsLink(item)
  );
}

/* The title, whether this one occurrence is off or has moved, and the
   control for putting your name down. */
function planHead(item, date) {
  return el("div", { class: "plan-head" }, el("h2", {}, side(item, "title")), planTag(item), signupControl(item, date));
}

function planTag(item) {
  if (item.cancelled) return el("span", { class: "tag miss" }, t("aCalledOff"));
  if (item.moved && !item.theme) return el("span", { class: "tag open" }, t("aChanged"));
  return null;
}

function planWhen(item, date) {
  const day = new Date(date + "T00:00:00");
  return el(
    "div",
    { class: "plan-when" },
    el("span", { class: "num" }, prettyTime(item, date)),
    el("span", { class: "muted" }, day.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" }))
  );
}

/* The steps the coach has for this slot on some other date. The club runs the
   same speed session three times a week, so the workout is nearly always the
   one an athlete came for — say plainly which date it is from rather than let
   them read it as this one's. Steps stay on a session that has been called
   off, where Join does not: there is no code to scan for a session nobody is
   holding, but the workout is still a workout and an athlete may well go and
   run it alone. */
function stepsLink(item) {
  if (!item.steps_id) return [];
  return [
    el("p", { class: "muted small" }, t("aStepsLead", { date: longDate(item.steps_date) })),
    el(
      "button",
      { class: "btn block", type: "button", onclick: () => go("session/" + item.steps_id) },
      t("aSteps")
    ),
  ];
}

/* Join, and the line under it. Yesterday's session is over: check-in shut two
   hours after it started, and a live button on it is an invitation to scan a
   code that no longer exists. Called off is called off for the same reason —
   there is no code to scan for a session nobody is holding. Before it opens
   is as dead as after it shuts — the Worker refuses both — so the button says
   so rather than sending an athlete at a code that will be turned away. */
function joinParts(item, date) {
  if (item.cancelled) return [];
  const opens = opensTime(item, date);
  const early = opens !== null && Date.now() < opens;
  const shut = checkinShut(item, date) || early;
  return [joinButton(shut), el("p", { class: "hint" }, joinHint(item, date, opens, early, shut))];
}

function joinHint(item, date, opens, early, shut) {
  if (early) {
    return t("aOpensAt", { time: new Date(opens).toLocaleTimeString(locale(), HHMM) });
  }
  if (shut) return t("aClosedAt", { time: closesAt(item, date) });
  return t("aScanLead");
}

/* A published session with no steps behind it: the same four facts the
   week's summary gives, and no pretence that a workout is coming. */
function noStepsCard(s) {
  const at = new Date(s.starts_at);
  return el(
    "div",
    { class: "card pad stack" },
    el("div", { class: "plan-head" }, el("h2", { dir: "auto" }, s.name)),
    el(
      "div",
      { class: "plan-when" },
      el("span", { class: "num" }, clockTime(at, "")),
      el("span", { class: "muted" }, longDate(s.date))
    ),
    whereAndWorth(s)
  );
}

/* The way in at the track. The coach holds up the code; this reads it with
   the phone's own camera and hands the result to the very same #/c/ route the
   camera app would have followed, so nothing about check-in itself changes.

   Off only where the window is known to be shut — on a standing slot it stays
   live, because the coach may have published the session since this page was
   drawn and the code carries its own id either way. */
/* Down to the workout. The check-in card says "tap Steps" and until now
   there was no Steps to tap — the card is already on the page, so this
   only takes the athlete to it. It glows because on a session with steps
   it is the second thing worth doing after joining. */
function stepsButton() {
  const btn = el(
    "button",
    {
      class: "btn block steps-btn",
      type: "button",
      "aria-expanded": "false",
      "aria-controls": "stepsWrap",
      // Its own two sounds, opening and closing, so the document listener
      // does not put a click on top of the pop.
      "data-sfx": "off",
      onclick: () => {
        const wrap = document.getElementById("stepsWrap");
        if (!wrap) return;
        const open = wrap.hidden;
        wrap.hidden = !open;
        btn.setAttribute("aria-expanded", open ? "true" : "false");
        btn.classList.toggle("on", open);
        if (open) {
          SFX.pop();
          wrap.scrollIntoView({ behavior: "smooth", block: "start" });
        } else {
          SFX.unpop();
          btn.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      },
    },
    t("aSteps")
  );
  return btn;
}

function joinButton(off) {
  return el(
    "button",
    {
      class: "btn primary lg block",
      type: "button",
      disabled: !!off,
      onclick: () => Scan.open((c) => go("c/" + c.session + "/" + c.slot + "/" + c.sig)),
    },
    t("aJoin")
  );
}

/* A standing session carries a wall-clock time; a published one carries a
   real instant, which is the one to trust. */
function prettyTime(item, date) {
  if (item.starts_at) {
    const at = new Date(item.starts_at);
    if (!isNaN(at)) return at.toLocaleTimeString(locale(), HHMM);
  }
  const at = new Date(date + "T" + item.at + ":00");
  return clockTime(at, item.at);
}

function slotTag(item, date) {
  return item.kind === "standing" ? standingTag(item, date) : statusTag(item);
}

/* A slot the coach has not published a workout for is still a session with a
   code at the track, so it says when that code is live — the same window a
   published one is answering from, and "upcoming" before it, so a row without
   a published workout does not read as the one dead line in the week. Still
   nothing after: "missed" on every past standing slot would paint half the
   week red. */
function standingTag(item, date) {
  if (item.cancelled) return el("span", { class: "tag miss" }, t("aCalledOff"));
  if (item.moved && !item.theme) return el("span", { class: "tag open" }, t("aChanged"));
  const from = opensTime(item, date);
  const till = closesTime(item, date);
  if (from === null || till === null) return null;
  const now = Date.now();
  if (now >= from && now <= till) return el("span", { class: "tag open" }, t("aOpenNow"));
  if (now < from) return el("span", { class: "tag soon" }, t("aUpcoming"));
  return null;
}

/** Where this session stands for this athlete, right now. */
function statusTag(s) {
  if (s.checked_in) return el("span", { class: "tag done" }, t("aCheckedIn"));
  const now = Date.now();
  const open = Date.parse(s.window_open_at);
  const close = Date.parse(s.window_close_at);
  if (now >= open && now <= close) return el("span", { class: "tag open" }, t("aOpenNow"));
  if (now > close) return el("span", { class: "tag miss" }, t("aMissed"));
  return el("span", { class: "tag soon" }, t("aUpcoming"));
}

/* One session, in full: the same timeline and pace calculator the share link
   gives, drawn by the very same code, with the app's own watch routes and a
   check-in button on top while the window is open. */
SCREENS.session = function (args) {
  const box = el("div", { class: "stack" }, el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));

  API.get("/api/session?id=" + encodeURIComponent(args[0] || ""))
    .then((data) => {
      const s = sessionForPlan(data.session);
      box.textContent = "";
      box.append(checkinCard(s));
      // A session the coach opened only to hand out a code carries no
      // workout. There is nothing to decode and nothing broken about it — it
      // says what it is, where, and what it is worth, like the week's summary.
      if (!s.payload) {
        box.append(noStepsCard(s));
        return;
      }
      let w = null;
      try {
        w = decodeWorkout(s.payload);
      } catch (e) {
        box.append(el("div", { class: "card pad" }, el("p", { class: "form-err" }, t("brokenLead"))));
        return;
      }
      // The date and the name the coach published it under, not whatever the
      // link carried. One workout can be published to several slots — the club
      // runs the same speed session three times a week — and a page headed
      // "Monday | WeRUN" on a Thursday is the link's name outliving its use.
      w.date = s.date;
      if (s.name) w.name = s.name;
      // Folded away until the Steps button asks for it: an athlete standing
      // at the track wants the code, not twenty-seven steps, and the ones
      // who want the steps say so.
      const wrap = el("div", { id: "stepsWrap", class: "stack", hidden: true });
      box.append(wrap);
      renderViewer(wrap, w, appBoot, { chrome: false, watch: watchRoute });
    })
    .catch((e) => {
      box.textContent = "";
      box.append(el("div", { class: "card pad" }, el("p", { class: "form-err" }, errorText(e))));
    });

  return el(
    "div",
    { class: "stack" },
    el("button", { class: "btn sm backlink", onclick: () => go("week") }, t("aBack")),
    box
  );
};

/** The strip above a session: checked in, open now, or when it opens. */
function checkinCard(s) {
  const at = new Date(s.starts_at);
  const time = clockTime(at, "");
  // The workout draws its own screen below this strip and says nothing about
  // who is taking the session, so this is the only place left to say it.
  const who = s.coach ? t("aWithCoach", { name: s.coach }) : "";

  const soon = countdownPill({ starts_at: s.starts_at }, s.date);
  if (soon) setTimeout(startCountdowns, 0);

  // What the session is — "80min", "45min easy + strides" — the coach line off
  // the standing slot. A session that carries a workout has only this strip
  // above it, and the timeline below says how to run the thing without ever
  // saying what it is. A session with no steps prints the same line among its
  // own facts, so saying it here too would say it twice. Only one of the two
  // cards below is ever built, so the node is safe to share between them.
  const what = s.payload ? side(s, "desc") : "";
  // Where, for the same reason: noStepsCard already says it among its facts.
  const place = s.payload ? side(s, "place") : "";
  const whatLine = what || place
    ? el("div", { class: "ci-what", dir: "auto" },
      what ? el("div", {}, what) : null,
      place && s.map_url
        ? el("a", { class: "place", href: s.map_url, target: "_blank", rel: "noopener noreferrer", title: t("aOpenMap") }, place)
        : place || null)
    : null;

  if (s.checked_in) return checkedInCard(s, who ? time + " · " + who : time, whatLine);
  return windowCard(s, who, whatLine, soon);
}

/* Checked in with the run still ahead: the steps stay. The card said to tap
   Steps a second ago, and scanning must not take the button away. */
function checkedInCard(s, line, whatLine) {
  return el(
    "div",
    { class: "card pad stack" },
    el(
      "div",
      { class: "checkin-strip done" },
      el("div", { class: "grow" }, el("div", { class: "ci-title" }, t("aCheckedIn")),
        el("div", { class: "muted small", dir: "auto" }, line),
        whatLine),
      el("span", { class: "tag done" }, t("aPts", { n: s.points }))
    ),
    s.payload ? stepsButton() : null
  );
}

/* When it opens, when it shut, or to scan now. */
function windowNote(s, now, open, close) {
  const when = (iso) => new Date(iso).toLocaleTimeString(locale(), HHMM);
  if (now < open) return t("aOpensAt", { time: when(s.window_open_at) });
  if (now > close) return t("aClosedAt", { time: when(s.window_close_at) });
  return t("aCheckInLead");
}

/* Not checked in yet: the window, the way to scan, and the steps. */
function windowCard(s, who, whatLine, soon) {
  const now = Date.now();
  const open = Date.parse(s.window_open_at);
  const close = Date.parse(s.window_close_at);
  const note = windowNote(s, now, open, close);
  const live = now >= open && now <= close;
  return el(
    "div",
    { class: "card pad stack checkin-card" + (live ? " open" : "") },
    el(
      "div",
      { class: "checkin-strip" },
      el(
        "div",
        { class: "grow" },
        el("div", { class: "ci-title" }, live ? t("aCheckIn") : t("aWindowShut")),
        el("div", { class: "muted small", dir: "auto" }, who ? note + " · " + who : note),
        whatLine,
        soon
      ),
      el(
        "div",
        { class: "ci-side" },
        el("span", { class: "tag " + (live ? "open" : "soon") }, t("aPts", { n: s.points })),
        signupControl(s, s.date)
      )
    ),
    joinButton(!live),
    s.payload ? stepsButton() : null
  );
}

/* ---------- the scanned code --------------------------------------------- */

/*
 * What the QR points at. By the time an athlete lands here they have already
 * done the only thing they need to do, so this screen asks nothing: it posts
 * the code and says what happened.
 */
/**
 * Three shells over the check-in card. Canvas rather than a pile of divs:
 * ninety sparks each moving every frame is one draw call here and ninety
 * style recalculations there. It takes no clicks, cleans itself up when the
 * last spark has fallen, and does nothing at all for an athlete who has
 * asked for less movement.
 */
function fireworks() {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const cv = el('canvas', { class: 'fireworks', 'aria-hidden': 'true' });
  cv.width = innerWidth * 2;
  cv.height = innerHeight * 2;
  document.body.append(cv);

  const g = cv.getContext('2d');
  const colours = ['#8851f4', '#f5b841', '#ffffff', '#c7a4ff', '#ff7ab8'];
  const bits = [];
  const shell = (x, y, n) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.2 + Math.random() * 4.2;
      bits.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.2,
        life: 1, fade: 0.008 + Math.random() * 0.012, r: 1.4 + Math.random() * 2.4,
        c: colours[(Math.random() * colours.length) | 0] });
    }
  };
  shell(cv.width * 0.5, cv.height * 0.34, 70);
  setTimeout(() => shell(cv.width * 0.26, cv.height * 0.26, 45), 170);
  setTimeout(() => shell(cv.width * 0.75, cv.height * 0.3, 45), 300);

  const born = performance.now();
  (function frame() {
    g.clearRect(0, 0, cv.width, cv.height);
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i];
      b.x += b.vx; b.y += b.vy; b.vy += 0.075; b.vx *= 0.992; b.life -= b.fade;
      if (b.life <= 0) { bits.splice(i, 1); continue; }
      g.globalAlpha = b.life;
      g.fillStyle = b.c;
      g.beginPath();
      g.arc(b.x, b.y, b.r * b.life + 0.4, 0, 6.284);
      g.fill();
    }
    g.globalAlpha = 1;
    // The two later shells have not been fired yet on the first few frames,
    // so an empty list is only the end after they have been.
    if (bits.length || performance.now() - born < 500) requestAnimationFrame(frame);
    else cv.remove();
  })();
}

/* The steps of what was just checked in to, or null when there are none (an
   easy run the coach never published steps for) or they will not load: the
   check-in has already gone through and must not read as failed over this. */
function stepsPreview(r) {
  if (!r.steps_id) return Promise.resolve(null);
  return API.get("/api/session?id=" + encodeURIComponent(r.steps_id))
    .then(({ session }) => {
      const s = sessionForPlan(session);
      return el(
        "div",
        { class: "card pad stack" },
        el("h2", { dir: "auto" }, s.name),
        s.date !== r.date ? el("p", { class: "muted small" }, t("aStepsLead", { date: longDate(s.date) })) : null,
        timeline(decodeWorkout(s.payload))
      );
    })
    .catch(() => null);
}

SCREENS.c = function (args, user) {
  const box = el(
    "div",
    { class: "card pad stack" },
    el("h2", {}, t("aCheckingIn")),
    el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" }))
  );
  if (!user) return box; // render() has already sent them to log in

  API.post("/api/checkin", { session: args[0], slot: Number(args[1]), sig: args[2] })
    .then((r) => {
      box.textContent = "";
      // The same workout's other day comes off the watch on the next Home
      // visit, not up to six hours later (watchPlan).
      try {
        localStorage.removeItem(IV_SYNC_KEY);
      } catch (e) {}
      // The noise the share button makes: the one on this site that means
      // "that went through". Nothing was clicked, so it is played by hand.
      SFX.checkin();
      fireworks();
      const actions = el("div", { class: "row-wrap" },
        el("button", { class: "btn primary", onclick: () => go("points") }, t("aSeePoints")),
        el("button", { class: "btn", onclick: () => go("week") }, t("aSeeWeek")));
      box.append(
        el("div", { class: "landed" }, "🎉"),
        el("h2", {}, t("aWelcomeBack")),
        el("p", { class: "muted" }, r.session),
        el(
          "div",
          { class: "chips" },
          r.earned ? el("span", { class: "chip big" }, t("aEarned", { n: r.earned })) : null,
          r.bonus ? el("span", { class: "chip big" }, t("aStreakBonus", { n: r.bonus })) : null
        ),
        el("p", { class: "muted small" }, t("aStreakNow", { n: r.streak }) + " · " + t("aTotalNow", { n: r.total })),
        actions
      );
      // The workout they just checked in for, after the points have landed.
      // The button stays for when the feedback box below takes that moment.
      stepsPreview(r).then((node) => {
        if (!node) return;
        const open = () => openSheet(t("aSteps"), node);
        actions.prepend(el("button", { class: "btn", type: "button", onclick: open }, t("aSteps")));
        if (!r.ask_feedback) setTimeout(() => { if (box.isConnected) open(); }, 1200);
      });
      // An admin asked, off a session's "Who came" list, how it went. The
      // Worker has already spent the ask, so this shows once — after the
      // points have landed, not over them.
      if (r.ask_feedback) {
        setTimeout(() => {
          if (box.isConnected) openSheet(t("fbTitle"), feedbackCard({ name: r.session }, { who: user.name }));
        }, 1200);
      }
    })
    .catch((e) => {
      box.textContent = "";
      box.append(
        el("h2", {}, t("aCheckIn")),
        el("p", { class: "form-err" }, errorText(e)),
        el("div", { class: "row-wrap" }, el("button", { class: "btn", onclick: () => go("week") }, t("aSeeWeek")))
      );
    });

  return box;
};



/* ---------- the address, and the way back in ------------------------------ */

/* Both of these are opened from a mail app, which may be a browser that has
   never seen this site and has nobody logged in. So they are public routes
   and the token in the link is the whole proof. */

SCREENS.verify = function (args) {
  const box = el("div", { class: "card pad stack" }, el("h2", {}, t("aConfirming")),
    el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));

  API.post("/api/auth/verify", { token: args[0] })
    .then((r) => {
      // The link may have been opened in the browser they are logged into,
      // in which case the app now knows more than it did a moment ago.
      if (r.user) Auth.user = r.user;
      box.textContent = "";
      box.append(
        el("div", { class: "landed" }, "✅"),
        el("h2", {}, t("aConfirmed")),
        el("div", { class: "row-wrap" },
          el("button", { class: "btn primary", onclick: () => go(Auth.user ? "week" : "login") },
            Auth.user ? t("aSeeWeek") : t("aLogin")))
      );
    })
    .catch(() => {
      box.textContent = "";
      box.append(
        el("h2", {}, t("aConfirmEmail")),
        el("p", { class: "form-err" }, t("aConfirmBad")),
        el("div", { class: "row-wrap" },
          el("button", { class: "btn", onclick: () => go(Auth.user ? "me" : "login") }, t("aBackToLogin")))
      );
    });

  return box;
};

/* With no token this is the "send me a link" form; with one it is the
   "type the new password" form. One route, because they are one errand. */
SCREENS.reset = function (args) {
  return args[0] ? resetForm(args[0]) : resetRequestForm();
};

function resetRequestForm() {
  const email = el("input", { type: "email", id: "f-email", autocomplete: "username", inputmode: "email", required: true });
  const err = el("p", { class: "form-err hidden" });
  const ok = el("p", { class: "form-ok hidden" });
  const btn = el("button", { class: "btn primary lg block", type: "submit" }, t("aSendLink"));

  const form = el("form", {
    class: "stack",
    onsubmit: (e) => {
      e.preventDefault();
      ok.classList.add("hidden");
      submitting(btn, err, () =>
        API.post("/api/auth/reset/request", { email: email.value.trim() }).then(() => {
          ok.textContent = t("aResetSent");
          ok.classList.remove("hidden");
        })
      );
    },
  }, field("aEmail", email), err, ok, btn);

  return el("div", { class: "card pad stack" },
    el("h2", {}, t("aResetTitle")),
    el("p", { class: "muted small" }, t("aResetLead")),
    form,
    el("p", { class: "switch-link" }, el("a", { href: "#/login" }, t("aBackToLogin"))));
}

function resetForm(token) {
  const pw = el("input", { type: "password", id: "f-new", autocomplete: "new-password", minlength: 8, required: true });
  const err = el("p", { class: "form-err hidden" });
  const btn = el("button", { class: "btn primary lg block", type: "submit" }, t("aResetTitle"));
  const card = el("div", { class: "card pad stack" });

  const form = el("form", {
    class: "stack",
    onsubmit: (e) => {
      e.preventDefault();
      submitting(btn, err, () =>
        API.post("/api/auth/reset", { token: token, password: pw.value }).then(() => {
          card.textContent = "";
          card.append(
            el("div", { class: "landed" }, "✅"),
            el("h2", {}, t("aResetDone")),
            el("div", { class: "row-wrap" },
              el("button", { class: "btn primary", onclick: () => go("login") }, t("aLogin")))
          );
        })
      );
    },
  }, field("aNewPassword", pw, t("aPwHint")), err, btn);

  card.append(el("h2", {}, t("aResetTitle")), form,
    el("p", { class: "switch-link" }, el("a", { href: "#/login" }, t("aBackToLogin"))));
  return card;
}

/* The line asking an athlete to confirm their address — only once the club
   can actually send it, because otherwise it is a request nobody can act on. */
function confirmCard() {
  const err = el("p", { class: "form-err hidden" });
  const ok = el("p", { class: "form-ok hidden" });
  const btn = el("button", { class: "btn", type: "button" }, t("aSendLink"));
  btn.addEventListener("click", () => {
    ok.classList.add("hidden");
    submitting(btn, err, () =>
      API.post("/api/auth/verify/send", {}).then(() => {
        ok.textContent = t("aLinkSent");
        ok.classList.remove("hidden");
      })
    );
  });
  return el("div", { class: "card pad stack unconfirmed" },
    el("h3", {}, t("aConfirmEmail")),
    el("p", { class: "muted small" }, t("aConfirmLead")),
    err, ok,
    el("div", { class: "row" }, btn));
}



/* ---------- how long until it starts -------------------------------------

   Eight hours out, a session starts counting down. That is the window where
   it is worth knowing — the evening session while you are at work, the
   morning one before you go to bed — and outside it a countdown is noise on
   every row of the week.

   One ticker for the whole screen rather than one per row: it redraws the
   text in place, so a week with fourteen sessions still has one timer.
   ------------------------------------------------------------------------- */

const COUNTDOWN_FROM = 8 * 3600 * 1000;
let countdownTicker = null;

/** When a slot actually starts, as an instant on the reader's clock. */
function startsAt(item, date) {
  if (item.starts_at) {
    const at = new Date(item.starts_at);
    if (!isNaN(at)) return at;
  }
  const at = new Date(date + "T" + item.at + ":00");
  return isNaN(at) ? null : at;
}

/* When check-in shuts, as an instant.

   A published session carries one outright. A standing slot carries the club's
   rule instead — a wall-clock "04:55" is not an instant until somebody says
   which day and whose clock, and that is this page, not the Worker. */
const SHUTS_AFTER = 120 * 60000; // only if the week did not say
const OPENS_BEFORE = 60 * 60000; // ditto

/** When check-in opens, as an instant — the mirror of closesTime(). */
function opensTime(item, date) {
  if (item.window_open_at) {
    const at = Date.parse(item.window_open_at);
    if (Number.isFinite(at)) return at;
  }
  const when = startsAt(item, date);
  if (!when) return null;
  const before = Number(item.window_before_min);
  return when.getTime() - (Number.isFinite(before) ? before * 60000 : OPENS_BEFORE);
}

function closesTime(item, date) {
  if (item.window_close_at) {
    const at = Date.parse(item.window_close_at);
    if (Number.isFinite(at)) return at;
  }
  const when = startsAt(item, date);
  if (!when) return null;
  const after = Number(item.window_after_min);
  return when.getTime() + (Number.isFinite(after) ? after * 60000 : SHUTS_AFTER);
}

/** Is this one over — too late to scan anything? */
function checkinShut(item, date) {
  const close = closesTime(item, date);
  return close !== null && Date.now() > close;
}

/** Is the code live right now — opened and not yet shut? */
function checkinLive(item, date) {
  const opens = opensTime(item, date);
  const shuts = closesTime(item, date);
  return opens !== null && shuts !== null && Date.now() >= opens && Date.now() <= shuts;
}

/** The hour it shut, for the line that says so. */
function closesAt(item, date) {
  const close = closesTime(item, date);
  return close === null
    ? ""
    : new Date(close).toLocaleTimeString(locale(), HHMM);
}

/** "in 7h 20m", "in 45 min", or "starting now" once it is under way. */
function countdownText(when) {
  const left = when.getTime() - Date.now();
  if (left <= 0) return t("aStartingNow");
  const mins = Math.floor(left / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return t("aStartsIn", { t: h ? t("aHrsMins", { h: h, m: m }) : t("aMins", { m: Math.max(1, m) }) });
}

/**
 * A pill that counts down, or nothing at all when the start is further off
 * than the window — or already well past, when the check-in tag says more.
 */
function countdownPill(item, date) {
  const when = startsAt(item, date);
  if (!when) return null;
  const left = when.getTime() - Date.now();
  if (left > COUNTDOWN_FROM || left < -30 * 60000) return null;

  const pill = el("span", { class: "countdown" + (left <= 0 ? " now" : "") }, countdownText(when));
  pill.dataset.at = String(when.getTime());
  return pill;
}

/* Every thirty seconds: enough for a countdown measured in minutes, and
   little enough that a phone left on the week screen is not kept awake by
   it. Cleared whenever the screen is redrawn so they never stack up. */
function startCountdowns() {
  clearInterval(countdownTicker);
  countdownTicker = setInterval(() => {
    const pills = document.querySelectorAll(".countdown");
    const hot = document.querySelectorAll("[data-hot]");
    if (!pills.length && !hot.length) return clearInterval(countdownTicker);
    for (const node of hot) markHot(node);
    for (const pill of pills) {
      const when = new Date(Number(pill.dataset.at));
      pill.textContent = countdownText(when);
      pill.classList.toggle("now", when.getTime() - Date.now() <= 0);
    }
  }, 30000);
}

/* ---------- the shop ------------------------------------------------------ */

/* Pay here, collect at the track. The card itself is handled entirely by
   Stripe on a page of its own — this screen's whole job is to pick a thing
   and a size and then get out of the way. */

/** Smallest units to something a person reads, in their own language. */
function money(amount, currency) {
  try {
    return new Intl.NumberFormat(locale(), { style: "currency", currency: (currency || "usd").toUpperCase() })
      .format(amount / 100);
  } catch (e) {
    // An unknown currency code should not take the price off the page.
    return (amount / 100).toFixed(2) + " " + String(currency || "").toUpperCase();
  }
}

SCREENS.store = function () {
  const list = el("div", { class: "stack" }, el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));

  API.get("/api/store")
    .then((d) => {
      list.textContent = "";
      list.append(el("div", { class: "card pad stack" },
        el("h2", {}, t("aStore")),
        el("p", { class: "muted small" }, d.open ? t("aStoreLead") : t("aStoreShut"))));

      if (d.open) {
        for (const p of d.products) list.append(productCard(p, d.currency));
        if (!d.products.length) list.append(el("div", { class: "card pad" }, el("p", { class: "empty" }, t("aStoreEmpty"))));
      }
      if (d.orders.length) list.append(myOrders(d.orders));
    })
    .catch((e) => {
      list.textContent = "";
      list.append(el("div", { class: "card pad" }, el("p", { class: "form-err" }, errorText(e))));
    });

  return list;
};

function productCard(p, currency) {
  const err = el("p", { class: "form-err hidden" });
  let picked = p.options.length === 1 ? p.options[0] : "";
  const sizes = sizePicker(p.options, picked, (size) => {
    picked = size;
  });

  const qty = el("select", { class: "qty" });
  for (let n = 1; n <= 5; n++) qty.append(el("option", { value: String(n) }, String(n)));

  const buy = el("button", { class: "btn primary lg block" }, t("aBuy"));
  buy.addEventListener("click", () => {
    submitting(buy, err, () =>
      API.post("/api/store/checkout", { product: p.id, variant: picked, qty: Number(qty.value) }).then((r) => {
        buy.textContent = t("aTaking");
        // Stripe's own page, on Stripe's own domain. Nothing about the card
        // ever passes through this site.
        location.href = r.url;
      })
    );
  });

  return el(
    "article",
    { class: "card pad stack product" + (p.sold_out ? " gone" : ""), dir: "auto" },
    el("div", { class: "post-head" },
      el("h3", { class: "grow" }, side(p, "name")),
      el("span", { class: "price num" }, money(p.price, currency))),
    side(p, "desc") ? el("p", { class: "muted small" }, side(p, "desc")) : null,
    p.low ? el("p", { class: "few" }, t("aFewLeft", { n: p.low })) : null,
    buyArea(p, sizes, qty, err, buy)
  );
}

/* One button per size; pressing one picks it and lets go of the others. */
function sizePicker(options, picked, onPick) {
  const sizes = el("div", { class: "seg sizes" });
  for (const size of options) {
    const b = el("button", { type: "button", "aria-pressed": picked === size ? "true" : "false" }, size);
    b.addEventListener("click", () => {
      onPick(size);
      for (const other of sizes.children) other.setAttribute("aria-pressed", other === b ? "true" : "false");
    });
    sizes.append(b);
  }
  return sizes;
}

/* Sold out says so; otherwise the size, how many, and the button. */
function buyArea(p, sizes, qty, err, buy) {
  if (p.sold_out) return el("p", { class: "muted" }, t("aSoldOut"));
  return el("div", { class: "stack" },
    p.options.length ? el("div", {}, el("label", {}, t("aSize")), sizes) : null,
    el("div", { class: "row" },
      el("div", { style: "flex:0 0 92px" }, el("label", {}, t("aQty")), qty)),
    err,
    buy);
}

const ORDER_STATE = { paid: "aOrderPaid", handed: "aOrderHanded", pending: "aOrderPending", cancelled: "aOrderCancelled" };

/* "Tee · M × 2": the product, the size when there is one, and how many when
   it is more than one. */
const orderLabel = (o) => o.name + (o.variant ? " · " + o.variant : "") + (o.qty > 1 ? " × " + o.qty : "");

function myOrders(orders) {
  const box = el("div", { class: "card pad stack" }, el("h3", {}, t("aMyOrders")));
  for (const o of orders) {
    box.append(
      el("div", { class: "order-row" },
        el("span", { class: "grow", dir: "auto" }, orderLabel(o)),
        el("span", { class: "muted small" }, money(o.amount, o.currency)),
        el("span", { class: "tag " + (o.status === "handed" ? "done" : o.status === "paid" ? "open" : "soon") },
          t(ORDER_STATE[o.status] || "aOrderPending")))
    );
  }
  return box;
}

/* What the order page says once the order has settled: thanks for one that
   is paid for, otherwise where it stands. The parts it has nothing to say
   for are null, and go through filter(Boolean) on the way to the browser's
   own append — which, unlike el(), would write them out as the word "null". */
function orderView(o) {
  const done = o.status === "paid" || o.status === "handed";
  return [
    done ? el("div", { class: "landed" }, "🎉") : null,
    el("h2", {}, done ? t("aOrderThanks") : t(ORDER_STATE[o.status] || "aOrderPending")),
    el("p", { class: "muted" }, orderLabel(o)),
    el("p", { class: "muted small" }, money(o.amount, o.currency)),
    done ? el("p", {}, t("aOrderThanksLead")) : null,
    el("div", { class: "row-wrap" },
      el("button", { class: "btn primary", onclick: () => go("store") }, t("aBackToStore"))),
  ];
}

/* Where Stripe sends them back to. The webhook may not have landed yet, so a
   pending order is an ordinary answer here and the page keeps looking. */
SCREENS.order = function (args) {
  const box = el("div", { class: "card pad stack" }, el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));
  let tries = 0;

  function look() {
    API.get("/api/store/order?id=" + encodeURIComponent(args[0] || ""))
      .then((d) => {
        const o = d.order;
        // Still pending: ask again for about half a minute, then leave the
        // page saying so rather than spinning at them forever.
        if (o.status === "pending" && tries < 10) {
          tries++;
          box.textContent = "";
          box.append(el("h2", {}, t("aOrderPending")), el("p", { class: "muted small" }, t("aOrderWaiting")),
            el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));
          setTimeout(look, 3000);
          return;
        }
        box.textContent = "";
        box.append(...orderView(o).filter(Boolean));
      })
      .catch((e) => {
        box.textContent = "";
        box.append(el("p", { class: "form-err" }, errorText(e)),
          el("div", { class: "row-wrap" }, el("button", { class: "btn", onclick: () => go("store") }, t("aBackToStore"))));
      });
  }
  look();
  return box;
};

/* ---------- the feed ------------------------------------------------------ */

/* The coach's posts, and the article she has live, on one screen. Both are
   written in two languages; an athlete reads whichever theirs is, falling
   back to the other rather than to nothing — a notice in Arabic only is
   still a notice, and hiding it from an English reader helps nobody. */
SCREENS.feed = function (args, user) {
  if (!user) return sharedItem(args[0]);
  const list = el("div", { class: "stack" }, el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));

  API.get("/api/feed")
    .then((d) => {
      list.textContent = "";
      FEED_FACES = { counts: d.reactions || {}, mine: d.my_reactions || {}, said: d.comments || {} };
      list.append(telegramButton(), ...feedCards(d.tips || [], d.posts));
      list.classList.add("rise");
      markFeedSeen(d.tips, d.posts);
      // A shared link (#/feed/post:<id>) lands on the card it was shared from.
      const shared = args && args[0] && list.querySelector('[data-target="' + CSS.escape(args[0]) + '"]');
      if (shared) shared.scrollIntoView({ block: "start" });
    })
    .catch((e) => {
      list.textContent = "";
      list.append(el("div", { class: "card pad" }, el("p", { class: "form-err" }, errorText(e))));
    });

  return list;
};

/* Posts and articles in one list: pinned posts at the top, then everything
   else newest first by the day it went up. */
function feedCards(tips, posts) {
  const when = (iso) => Date.parse(iso) || 0;
  const items = tips
    .map((tip) => ({ pinned: false, at: when(tip.created || tip.updated), card: tipCard(tip) }))
    .concat(posts.map((p) => ({ pinned: !!p.pinned, at: when(p.published_at), card: postCard(p) })));
  items.sort((a, b) => b.pinned - a.pinned || b.at - a.at);
  const cards = items.map((i) => i.card);
  return cards.length ? cards : [el("div", { class: "card pad" }, el("p", { class: "empty" }, t("aNoNews")))];
}

/* The club's official Telegram channel, at the top of the news it is the
   other half of. The address is the one the footer's icon row already uses
   (SOCIAL, js/brand.js), so there is one place to change it. */
function telegramButton() {
  const tg = SOCIAL.find((s) => s.id === "telegram");
  return el("a", { class: "btn block tg-btn", href: tg.href, target: "_blank", rel: "noopener noreferrer" },
    el("span", { class: "tg-icon", html: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + tg.svg + "</svg>" }), t("aTelegram"));
}

/** Whichever side the reader can read, theirs first. */
function side(obj, key) {
  const mine = I18N.lang === "ar" ? key + "_ar" : key + "_en";
  const other = I18N.lang === "ar" ? key + "_en" : key + "_ar";
  return obj[mine] || obj[other] || "";
}

/* The same paragraph and **bold** rules the tips use, from js/tipfmt.js, so
   the coach writes one way for both. */
function written(text) {
  const out = [];
  for (const b of tipBlocks(text)) {
    if (b.kind === "ul") {
      const ul = el("ul", { class: "post-ul" });
      for (const item of b.items) ul.append(el("li", {}, runs(item)));
      out.push(ul);
    } else out.push(el("p", {}, runs(b.text)));
  }
  return out;
}

function runs(text) {
  return tipRuns(text).map((r) => (r.bold ? el("b", {}, r.text) : document.createTextNode(r.text)));
}

/* The day a thing went up, in the reader's own calendar. The year only when
   it is not this one: a notice from last Tuesday does not need "2026" on it,
   and an article from last winter does. */
function published(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d)) return null;
  const how = { day: "numeric", month: "long" };
  if (d.getFullYear() !== new Date().getFullYear()) how.year = "numeric";
  return el("span", { class: "muted small" }, d.toLocaleDateString(locale(), how));
}

/* A post's title, a link when the coach gave it one. The Worker only keeps a
   web address, and this looks again on the way out because it lands in an href. */
function postTitle(p) {
  const title = side(p, "title");
  // The reader's own language's link, else the other's — the rule side() keeps
  // for the words. link_url is the English one; it was the only one before 0039.
  const href = (I18N.lang === "ar" ? p.link_url_ar || p.link_url : p.link_url || p.link_url_ar) || "";
  const ok = /^https?:/i.test(href);
  return el("h2", { dir: "auto" }, ok ? el("a", { class: "post-link", href: href, target: "_blank", rel: "noopener noreferrer" }, title) : title);
}

/* A long post shows its first few lines and a "Read more"; a short one shows
   all of itself and no button. Whether it is long is only known once it is on
   the page, so the button decides after the first paint. */
function foldBody(kids) {
  const body = el("div", { class: "post-body folded" }, kids);
  const more = el("button", { type: "button", class: "linkish read-more hidden" }, t("aReadMore"));
  more.addEventListener("click", () => {
    const open = body.classList.toggle("folded") === false;
    more.textContent = t(open ? "aShowLess" : "aReadMore");
  });
  requestAnimationFrame(() => {
    if (body.scrollHeight > body.clientHeight + 4) more.classList.remove("hidden");
    else body.classList.remove("folded");
  });
  return el("div", {}, body, more);
}

function postCard(p) {
  return reactable(
    "post:" + p.id,
    { title: side(p, "title") },
    el(
      "article",
      { class: "card pad stack post" + (p.photo_url ? " has-photo" : ""), dir: "auto" },
      // The photo first and edge to edge: it is what stops the thumb.
      p.photo_url ? el("img", { class: "post-photo", src: p.photo_url, alt: "", loading: "lazy" }) : null,
      el(
        "div",
        { class: "post-head" },
        p.pinned ? el("span", { class: "tag open" }, t("aPinned")) : null,
        published(p.published_at)
      ),
      postTitle(p),
      foldBody(written(side(p, "body")))
    )
  );
}

/* ---------- reactions ------------------------------------------------------
   Three faces along the foot of every card, each with how many chose it, so
   what a tap does is there to be seen. Tapping your own again takes it back.
   A double tap anywhere on the card is the shortcut for 💜, with a heart that
   pops where it landed.
   ------------------------------------------------------------------------- */

const FACES = ["👍", "💜", "🔥"];
let FEED_FACES = { counts: {}, mine: {}, said: {} };

/* One face on a card's foot, with how many chose it. */
function reactButton(target, face, n, mine, draw) {
  return el(
    "button",
    {
      class: "react" + (mine === face ? " mine" : ""),
      type: "button",
      "aria-pressed": mine === face ? "true" : "false",
      onclick: (e) => {
        e.stopPropagation();
        react(target, face, draw);
      },
    },
    face,
    n ? el("span", { class: "num" }, String(n)) : null
  );
}

/** The card, with its row of faces, its comments and a share, and the double
    tap that sends a heart. */
function reactable(target, words, card) {
  const bar = el("div", { class: "reacts" });
  const draw = () => {
    bar.textContent = "";
    const counts = FEED_FACES.counts[target] || {};
    const mine = FEED_FACES.mine[target] || null;
    for (const face of FACES) bar.append(reactButton(target, face, counts[face] || 0, mine, draw));
    const n = FEED_FACES.said[target] || 0;
    bar.append(
      el("button", { class: "react talk", type: "button", "aria-label": t("aComments"), onclick: () => openComments(target, words.title, draw) },
        el("span", { html: FEED_ICON.talk }), n ? el("span", { class: "num" }, String(n)) : null),
      el("button", { class: "react share", type: "button", "aria-label": t("aShare"), onclick: () => sharePost(target, words) },
        el("span", { html: FEED_ICON.share }))
    );
  };
  card.dataset.target = target;
  draw();

  const heart = (x, y) => {
    const box = card.getBoundingClientRect();
    const pop = el("span", { class: "heart-pop", "aria-hidden": "true", style: "left:" + (x - box.left) + "px;top:" + (y - box.top) + "px" }, "💜");
    card.append(pop);
    setTimeout(() => pop.remove(), 800);
    // A heart already given stays given: a double tap is a yes, never a take-back.
    if (FEED_FACES.mine[target] !== "💜") react(target, "💜", draw);
  };

  card.classList.add("reactable");
  card.append(bar);
  // Not on a link or a button: those taps are for what they are.
  const onCard = (e) => !e.target.closest("a,button");
  card.addEventListener("dblclick", (e) => {
    if (onCard(e)) heart(e.clientX, e.clientY);
  });
  // A phone sends no dblclick on some browsers, so two taps inside a third of
  // a second count as one here too.
  let last = 0;
  card.addEventListener("touchend", (e) => {
    const now = Date.now();
    const tch = e.changedTouches[0];
    if (now - last < 350 && onCard(e) && tch) {
      e.preventDefault(); // or the browser zooms, and then sends the dblclick too
      heart(tch.clientX, tch.clientY);
      last = 0;
    } else last = now;
  });
  return card;
}

/* The server's answer is what is drawn — a reaction that did not save must
   not sit on screen looking as though it did. */
function react(target, face, draw) {
  API.post("/api/reactions", { target: target, emoji: face })
    .then((d) => {
      FEED_FACES.counts[target] = d.counts || {};
      if (d.mine) FEED_FACES.mine[target] = d.mine;
      else delete FEED_FACES.mine[target];
      draw();
    })
    .catch((e) => toast(errorText(e)));
}

/* ---------- comments and sharing ------------------------------------------ */

const FEED_ICON = {
  heart: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.4-9.3C1.2 8.2 3.4 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.6 0 5.8 3.7 4.4 7.2C19.5 16.4 12 21 12 21z"/></svg>',
  talk: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
  share: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
};

/* The thread in a sheet, oldest first, with a box at the foot. What is drawn
   is always the server's answer, so a comment that did not save is not shown. */
function openComments(target, title, redrawBar) {
  const list = el("div", { class: "stack cm-list" }, el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));
  const box = el("textarea", { rows: "2", maxlength: "500", placeholder: t("aCommentPh"), dir: "auto" });
  const send = el("button", { class: "btn primary", type: "submit" }, t("aCommentSend"));
  const err = el("p", { class: "form-err hidden" });

  const draw = (rows) => {
    list.textContent = "";
    FEED_FACES.said[target] = rows.length;
    redrawBar();
    if (!rows.length) list.append(el("p", { class: "empty" }, t("aNoComments")));
    for (const c of rows) {
      const when = new Date(c.at).toLocaleString(locale(), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
      list.append(
        el("div", { class: "cm" },
          avatarNode(c.avatar, c.name, "sm"),
          el("div", { class: "cm-main" },
            el("div", { class: "cm-head" }, el("b", {}, c.name), el("span", { class: "muted small" }, when),
              c.can_delete ? el("button", { class: "linkish small cm-del", type: "button", onclick: () => {
                if (confirm(t("aCommentDelQ"))) API.post("/api/comments", { action: "delete", id: c.id }).then((d) => draw(d.comments)).catch((e) => toast(errorText(e)));
              } }, t("aCommentDel")) : null),
            el("p", { class: "cm-body", dir: "auto" }, c.body)))
      );
    }
  };

  const form = el("form", { class: "stack cm-form" }, box, err, send);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = box.value.trim();
    if (!text) return;
    submitting(send, err, () =>
      API.post("/api/comments", { action: "add", target: target, text: text }).then((d) => {
        box.value = "";
        draw(d.comments);
        list.lastChild && list.lastChild.scrollIntoView({ block: "nearest" });
      })
    );
  });

  openSheet(t("aComments"), el("div", { class: "stack" }, el("h3", {}, title || t("aComments")), list, form));
  API.post("/api/comments", { action: "list", target: target })
    .then((d) => draw(d.comments))
    .catch((e) => {
      list.textContent = "";
      list.append(el("p", { class: "form-err" }, errorText(e)));
    });
}

/* The phone's own share sheet where there is one, the clipboard where there
   is not. The link and nothing else: iOS glues any `text` onto the url, so
   "Copy" handed over a paragraph that a browser's address bar searched for
   rather than opened. Whoever is not logged in reads it as it is
   (sharedItem), with the login at its foot. */
async function sharePost(target, words) {
  const url = location.origin + location.pathname + "#/feed/" + target;
  if (navigator.share) {
    try {
      await navigator.share({ title: words.title || "WE RUN", url: url });
      countShare(target);
      return;
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
  }
  copyText(url, t("linkCopied"));
  countShare(target);
}

/* An article or a news post passed on, counted for the lists on /tips and
   /admin. Quietly: a visitor reading a shared link is not logged in and is
   refused, and a share that did not get counted is nothing the sharer needs
   to hear about. */
function countShare(target) {
  if (/^(tip|post):/.test(target)) API.post("/api/shares", { target: target }).catch(() => {});
}

/* The live article, shown here as well as beside the session — the same
   words, and the same byline the cloud carries. */
/* The reader's language when it has a title, English when that does, Arabic
   otherwise — and an empty side when there is nothing at all. */
function tipInLang(tip) {
  const mine = tip[I18N.lang];
  if (mine && mine.title) return mine;
  return (tip.en.title ? tip.en : tip.ar) || {};
}

function tipCard(tip) {
  const s = tipInLang(tip);
  if (!s.title && !s.body) return el("div");
  return reactable(
    "tip:" + tip.id,
    { title: s.title },
    el(
    "article",
    { class: "card pad stack post tip" + (tip.photo ? " has-photo" : ""), dir: "auto" },
    // The day it went up, not the day it was last touched: fixing a typo in
    // an article does not republish it.
    tip.photo ? el("img", { class: "post-photo", src: tip.photo, alt: "", loading: "lazy" }) : null,
    el("div", { class: "post-head" },
      el("span", { class: "cloud-kicker" }, t("aCoachTip")),
      published(tip.created || tip.updated)),
    s.title ? el("h2", {}, s.title) : null,
    foldBody(written(s.body)),
    // The coach's name and nothing else. The byline icon that goes with it
    // elsewhere carries no size of its own, and there is no rule here to give
    // it one, so it drew the width of the card.
    el(
      "div",
      { class: "sign-wrap" },
      el("a", { class: "sign", href: tipSignUrl(tip), target: "_blank", rel: "noopener noreferrer" }, tipSignName(I18N.lang, tip))
    )
    )
  );
}

/* A tip or a post shared to somebody not logged in. The item in full — it is
   what they tapped for — laid out like the club's Instagram posts its
   followers already know: the club up top, the photo, the counts, the words.
   Liking, comments and the rest of the news are a login away, and the route
   is kept so the login comes straight back to this card in the real feed. */
function sharedItem(target) {
  const box = el("div", { class: "stack rise" }, el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));
  const isPost = /^post:/.test(target);
  const id = target.slice(target.indexOf(":") + 1);
  const toLogin = (to) => () => {
    stashCheckin(parseRoute());
    go(to || "login");
  };

  API.get((isPost ? "/api/post?id=" : "/api/tips?id=") + encodeURIComponent(id))
    .then((d) => {
      box.textContent = "";
      // A post and a tip, in the one shape this card draws.
      const p = d.post;
      const tip = isPost
        ? p && { photo: p.photo_url, created: p.published_at, title: postTitle(p) }
        : d.article;
      const s = !tip ? {} : isPost ? { title: side(p, "title"), body: side(p, "body") } : tipInLang(tip);
      if (!s.title && !s.body) {
        box.append(el("div", { class: "card pad" }, el("p", { class: "empty" }, t("aSharedGone"))), joinCard(toLogin));
        return;
      }
      document.title = s.title || "WE RUN Club";
      box.append(
        // dir only on the article's own words: on the whole card the Latin
        // "WE RUN" in the header came first and turned Arabic text left to right.
        el("article", { class: "card ig" },
          el("header", { class: "ig-head" },
            el("img", { class: "ig-av", src: document.documentElement.getAttribute("data-logo") || "assets/logo.png", alt: "" }),
            el("div", { class: "ig-who" }, el("b", {}, "WE RUN"), el("span", { class: "cloud-kicker" }, t(isPost ? "navFeed2" : "aCoachTip")))),
          tip.photo ? el("img", { class: "ig-photo", src: tip.photo, alt: "" }) : null,
          el("div", { class: "ig-acts" },
            el("button", { class: "ig-act", type: "button", "aria-label": "💜", onclick: toLogin(), html: FEED_ICON.heart }),
            el("button", { class: "ig-act", type: "button", "aria-label": t("aComments"), onclick: toLogin(), html: FEED_ICON.talk }),
            el("button", { class: "ig-act", type: "button", "aria-label": t("aShare"), onclick: () => sharePost(target, { title: s.title }), html: FEED_ICON.share })),
          el("div", { class: "ig-text stack" },
            d.likes ? el("b", {}, t("aSharedLikes", { n: d.likes })) : null,
            // A post's title carries its link; a tip's has none.
            s.title ? tip.title || el("h2", { dir: "auto" }, s.title) : null,
            el("div", { class: "post-body", dir: "auto" }, written(s.body)),
            isPost ? null : el("div", {}, el("a", { class: "sign", href: tipSignUrl(tip), target: "_blank", rel: "noopener noreferrer" }, tipSignName(I18N.lang, tip))),
            d.comments ? el("button", { class: "linkish muted ig-more", type: "button", onclick: toLogin() }, t("aSharedComments", { n: d.comments })) : null,
            el("div", {}, published(tip.created || tip.updated)))),
        joinCard(toLogin)
      );
    })
    .catch((e) => {
      box.textContent = "";
      box.append(el("div", { class: "card pad" }, el("p", { class: "form-err" }, errorText(e))));
    });
  return box;
}

function joinCard(toLogin) {
  return el("div", { class: "card pad stack" },
    el("p", {}, t("aSharedJoin")),
    el("div", { class: "row-wrap" },
      el("button", { class: "btn primary grow", type: "button", onclick: toLogin("login") }, t("aLogin")),
      el("button", { class: "btn grow", type: "button", onclick: toLogin("signup") }, t("aSignup"))));
}

/* ---------- points -------------------------------------------------------- */

const REASON_KEY = { checkin: "rCheckin", streak: "rStreak", adjust: "rAdjust", void: "rVoid" };

SCREENS.points = function () {
  const mine = el("div", { class: "card pad stack pts-hero" }, el("div", { class: "row", style: "justify-content:center" }, el("span", { class: "spin" })));
  const board = el("div", { class: "card pad stack" }, el("h3", {}, t("aBoard")));
  const wrap = el("div", { class: "stack rise points-cols" }, mine, board);

  // Both answers draw the top card: /me has the total, the board has the
  // place and who is just ahead. Each draws what it can as it lands.
  const meP = API.get("/api/points/me");
  const boardP = API.get("/api/points/board");

  meP
    .then((d) => {
      mine.textContent = "";
      const head = el("div", { class: "pts-head" },
        el("div", {}, el("b", { class: "pts-big num", "data-to": d.total }, "0"), el("span", { class: "pts-unit" }, t("aPoints"))),
        el("span", { class: "pts-place num" }, "#…"));
      const chase = el("p", { class: "pts-chase" });
      const chips = el("div", { class: "pts-chips" },
        el("span", { class: "chip" + (d.streak > 0 ? " hot" : "") }, el("b", { class: "num" }, String(d.streak)), " ", t("aStreak")),
        el("span", { class: "chip" }, el("b", { class: "num" }, String(d.sessions)), " ", t("aSessionsCount")));
      mine.append(el("h2", {}, t("aYourPoints")), head, chase, chips);
      countUp(head.querySelector(".pts-big"));

      // This week, folded: the sum on the row, the lines under it.
      const week = d.history.reduce((s, r) => s + r.delta, 0);
      if (!d.history.length) mine.append(el("p", { class: "muted small" }, t("aNoPoints")));
      else {
        const rows = el("div", { class: "ledger" }, d.history.map(ledgerRow));
        mine.append(el("details", { class: "more" },
          el("summary", {}, el("span", {}, t("aHistory"), " ", el("span", { class: "delta num up", dir: "ltr" }, (week > 0 ? "+" : "") + week))),
          rows));
      }

      boardP.then((b) => {
        const place = b.mine && b.mine.place;
        const ahead = place > 1 ? b.board[place - 2] : null;
        head.querySelector(".pts-place").textContent = place ? "#" + place : "—";
        // Off the board by choice is not a thing to be nudged about.
        chase.textContent = b.hidden ? "" : !place ? t("aGetOnBoard")
          : place === 1 ? t("aTopClub")
          : t("aToPass", { n: ahead.points - d.total + 1, name: firstName(ahead.name) });
      }).catch(() => {});
    })
    .catch((e) => {
      mine.textContent = "";
      mine.append(el("p", { class: "form-err" }, errorText(e)));
    });

  boardP
    .then((d) => {
      board.textContent = "";
      board.append(el("h3", {}, t("aBoard")));
      if (!d.board.length) board.append(el("p", { class: "muted small" }, t("aBoardEmpty")));
      else {
        board.append(podium(d.board.slice(0, 3)));
        const rest = d.board.slice(3);
        if (rest.length) board.append(el("div", { class: "board" }, rest.map((r) => boardRow(r))));
      }
      board.append(boardToggle(d.hidden));
    })
    .catch((e) => {
      board.append(el("p", { class: "form-err" }, errorText(e)));
    });

  return wrap;
};

/* The top three on steps, first in the middle and tallest. Each opens the
   runner's card, as a board row does. CSS puts them in 2-1-3 order, so the
   list stays in place order for a screen reader. */
function podium(top) {
  return el("ol", { class: "podium" }, top.map((r) =>
    el("li", { class: "pod p" + r.place + (r.me ? " me" : "") },
      el("button", { type: "button", class: "pod-btn", onclick: () => openRunner(r), "aria-label": r.place + ". " + r.name + ", " + r.points },
        avatarNode(r.avatar, r.name, r.place === 1 ? "lg" : null),
        el("span", { class: "pod-name", dir: "auto" }, r.me ? t("aYouAre") : firstName(r.name)),
        el("span", { class: "pod-pts num" }, String(r.points)),
        el("span", { class: "pod-step num" }, String(r.place))))));
}

/* A number climbing to itself once, the way /about's do. Straight to the end
   for a reader who asked for less motion. */
function countUp(node) {
  const to = Number(node.dataset.to) || 0;
  if (!to || matchMedia("(prefers-reduced-motion: reduce)").matches) return (node.textContent = String(to));
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 900);
    node.textContent = String(Math.round(to * (1 - Math.pow(1 - k, 3))));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const tile = (n, label) =>
  el("div", { class: "tile" }, el("div", { class: "n num" }, String(n)), el("div", { class: "l" }, label));

/* One runner on the board. The whole row opens them, by tap or by key. */
function boardRow(r) {
  return el(
    "div",
    {
      class: "board-row" + (r.me ? " me" : ""),
      role: "button",
      tabindex: "0",
      onclick: () => openRunner(r),
      onkeydown: (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openRunner(r); }
      },
    },
    el("span", { class: "place num" }, String(r.place)),
    avatarNode(r.avatar, r.name, "sm"),
    // The name, and under it the line they wrote about themselves.
    // This is the club looking at itself, so it is the one place a
    // bio is worth anything — a row of names is a row of names.
    el(
      "div",
      { class: "grow" },
      el("span", { class: "who", dir: "auto" }, r.me ? t("aYouAre") : r.name,
        // Most of the board is athletes; only the exceptions get a tag.
        r.role === "coach" || r.role === "leader" ? [" ", roleTag(r.role)] : null),
      r.bio ? el("div", { class: "board-bio", dir: "auto" }, r.bio) : null
    ),
    el("span", { class: "pts num" }, String(r.points))
  );
}

function ledgerRow(row) {
  const key = REASON_KEY[row.reason] || "rAdjust";
  const label =
    row.reason === "checkin"
      ? t("rCheckin", { n: row.delta, name: row.note || "" })
      : row.reason === "adjust" && row.note
      ? t("rAdjustNote", { note: row.note })
      : t(key);
  const when = new Date(row.at);
  return el(
    "div",
    { class: "ledger-row" },
    el("span", { class: "grow", dir: "auto" }, label),
    el("span", { class: "muted small" }, isNaN(when) ? "" : when.toLocaleDateString(locale(), { day: "numeric", month: "short" })),
    // dir, not an isolate: this one is built here rather than in the table,
    // and a signed number in an Arabic line reads backwards without it.
    el("span", { class: "delta num " + (row.delta < 0 ? "down" : "up"), dir: "ltr" }, (row.delta > 0 ? "+" : "") + row.delta)
  );
}

/** One tick: on the board, or not. Their own points never change either way. */
function boardToggle(hidden) {
  const box = el("input", { type: "checkbox", id: "on-board" });
  if (!hidden) box.setAttribute("checked", "");
  const note = el("p", { class: "muted small" }, hidden ? t("aBoardHiddenNote") : "");
  box.addEventListener("change", () => {
    box.disabled = true;
    API.post("/api/points/board-visibility", { hidden: !box.checked })
      .then((r) => {
        note.textContent = r.hidden ? t("aBoardHiddenNote") : "";
        toast(t("aSaved"));
      })
      .catch((e) => toast(errorText(e)))
      .finally(() => {
        box.disabled = false;
      });
  });
  return el("div", { class: "stack" }, el("label", { class: "sw", for: "on-board" }, box, el("span", {}, t("aOnBoard"))), note);
}

/* Who may see a thing, as a switch under the box it is about: whether it is
   for anybody else is decided while you are typing it, not on another screen. */
function showSwitch(id, on, labelKey) {
  const box = el("input", { type: "checkbox", id: id, role: "switch" });
  if (on) box.setAttribute("checked", "");
  return { box: box, node: el("label", { class: "sw switch", for: id }, el("span", {}, t(labelKey)), box) };
}

/* A box with the service's mark inside its start edge, so a row of links
   reads at a glance without a label over each. */
const iconField = (svg, input, cls) => el("div", { class: "icon-field" + (cls ? " " + cls : "") }, el("span", { class: "if-icon", html: svg }), input);

/* A line about themselves. One line: the Worker squeezes whatever arrives
   onto one and cuts it at 160, and a box that looks like an essay invites
   one. It saves with the rest of the form, unlike the board tick on the
   points screen, which is its own errand. */
function bioBlock(user) {
  const input = el("textarea", { id: "f-bio", rows: "2", maxlength: "160", placeholder: t("aBioPh") });
  input.value = user.bio || "";
  const count = el("span", { class: "count num", dir: "ltr" });
  const tally = () => (count.textContent = input.value.length + "/160");
  input.addEventListener("input", tally);
  tally();
  const show = showSwitch("f-bio-show", !user.bio_hidden, "aBioShow");
  const node = el("div", { class: "stack tight" }, el("label", { class: "with-count", for: "f-bio" }, t("aBio"), count), input, show.node);
  return { input: input, show: show.box, node: node };
}

/* Their Instagram, and whether the club may have it. The box takes a pasted
   address as happily as a handle — the Worker keeps the handle out of
   whatever arrives. */
function igBlock(user) {
  const input = el("input", { type: "text", id: "f-ig", value: user.instagram || "", maxlength: "90", placeholder: t("aIgPh"), autocapitalize: "none", spellcheck: "false", "aria-label": t("aIg") });
  const show = showSwitch("f-ig-show", !user.instagram_hidden, "aIgShow");
  return { input: input, show: show.box, node: el("div", { class: "stack tight" }, iconField(igSvg(), input, "ig"), show.node) };
}

/* The coach's way to the track screen. Here rather than in the tab row: it is
   for the four people who take the sessions, and a sixth tab on a phone is a
   cost the whole club pays for them. Straight to coach.html, which is where
   this week's codes and rosters are.

   Admins also get /admin beside it; a coach who is not one would only meet
   its door, so the button is not offered to them. */
function coachToolsCard() {
  if (!Auth.isCoach() && !Auth.isAdmin()) return null;
  return el(
    "div",
    { class: "card pad stack" },
    el("h3", {}, t("aCoachTools")),
    el("p", { class: "muted" }, t("aCoachLead")),
    el(
      "div",
      { class: "row-wrap" },
      el("a", { class: "btn primary", href: "coach.html" }, t("aCoachCodes")),
      Auth.isAdmin() ? el("a", { class: "btn", href: "admin.html" }, t("aAdminOpen")) : null
    )
  );
}

/* A row with an arrow that opens onto what is under it. The browser's own
   <details>, so it opens by key and says so to a screen reader for nothing. */
const moreRow = (labelKey, ...kids) => el("details", { class: "more" }, el("summary", {}, t(labelKey)), el("div", { class: "stack" }, kids));

SCREENS.me = function (args, user) {
  /* name + language */
  const name = el("input", { type: "text", id: "f-name", value: user.name, maxlength: 40, autocomplete: "name" });
  const gender = genderSelect(user.gender);
  const age = ageInput(user.birth_year);
  const bio = bioBlock(user);
  const avatar = avatarPicker(user, name);
  const ig = igBlock(user);
  const stravaId = el("input", {
    type: "text", id: "f-strava", inputmode: "url", value: user.strava_athlete || "",
    maxlength: "80", placeholder: t("aStravaIdPh"), autocapitalize: "none", spellcheck: "false", dir: "ltr",
    "aria-label": t("aStravaId"),
  });
  // The same switch Instagram has, under the box for the same reason.
  const strava = showSwitch("f-strava-show", !user.strava_hidden, "aStravaShow");
  const stravaShow = strava.box;

  // What the home screen counts against. The club runs ten sessions a week
  // and nobody runs all ten, so the bounds are the ones the Worker keeps.
  const goal = el("input", {
    type: "number", id: "f-goal", inputmode: "numeric",
    min: "1", max: "10", step: "1", value: String(user.week_goal || 3),
  });
  const saveErr = el("p", { class: "form-err hidden" });
  const saveOk = el("p", { class: "form-ok hidden" });
  const saveBtn = el("button", { class: "btn primary", type: "submit" }, t("aSave"));
  const langSeg = el(
    "div",
    { class: "seg" },
    ["en", "ar"].map((l) =>
      el(
        "button",
        {
          type: "button",
          "aria-pressed": I18N.lang === l ? "true" : "false",
          onclick: () => {
            if (I18N.lang === l) return;
            I18N.apply(l);
            appBoot();
          },
        },
        l === "en" ? "English" : "العربية"
      )
    )
  );
  const profileForm = el(
    "form",
    {
      class: "stack",
      onsubmit: (e) => {
        e.preventDefault();
        saveOk.classList.add("hidden");
        submitting(saveBtn, saveErr, () =>
          Auth.update({
            name: name.value,
            gender: gender.value,
            birth_year: yearOfAge(age.value),
            avatar: avatar.value(),
            bio: bio.input.value,
            bio_hidden: !bio.show.checked,
            instagram: ig.input.value,
            instagram_hidden: !ig.show.checked,
            strava_athlete: stravaId.value,
            strava_hidden: !stravaShow.checked,
            week_goal: goal.value,
          }).then(() => {
            saveOk.textContent = t("aSaved");
            saveOk.classList.remove("hidden");
            toast(t("aSaved"));
          })
        );
      },
    },
    avatar.node,
    field("aName", name),
    bio.node,
    el("div", { class: "row" }, el("div", {}, el("label", { for: "f-gender" }, t("aGender")), gender),
      el("div", {}, el("label", { for: "f-age" }, t("aAge")), age)),
    // Both links under one heading, each box marked with its own service.
    el("div", { class: "stack" }, el("label", {}, t("aLinks")), ig.node,
      el("div", { class: "stack tight" }, iconField(STRAVA_SVG, stravaId, "strava"), strava.node, el("p", { class: "hint" }, t("aStravaIdHint")))),
    // What most people set once and never again, folded away under its name.
    moreRow("aMoreGoalLang", field("aGoal", goal, t("aGoalHint")), el("div", {}, el("label", {}, t("aLang")), langSeg)),
    saveErr,
    saveOk,
    el("div", { class: "row" }, saveBtn)
  );

  /* password */
  const cur = el("input", { type: "password", id: "f-cur", autocomplete: "current-password", required: true });
  const next = el("input", { type: "password", id: "f-next", autocomplete: "new-password", minlength: 8, required: true });
  const pwErr = el("p", { class: "form-err hidden" });
  const pwBtn = el("button", { class: "btn", type: "submit" }, t("aChangePw"));
  const pwForm = el(
    "form",
    {
      class: "stack",
      onsubmit: (e) => {
        e.preventDefault();
        submitting(pwBtn, pwErr, () =>
          API.post("/api/auth/password", { current: cur.value, next: next.value }).then(() => {
            cur.value = "";
            next.value = "";
            toast(t("aPwChanged"));
          })
        );
      },
    },
    field("aCurrentPw", cur),
    field("aNewPw", next, t("aPwHint")),
    pwErr,
    el("div", { class: "row" }, pwBtn)
  );

  const out = (everywhere) => () => Auth.logout(everywhere).then(() => go("login"));

  /* deleting the account: the password again, and a second tap that says
     what it does, because there is no undo */
  const delPw = el("input", { type: "password", id: "f-del", autocomplete: "current-password", required: true });
  const delErr = el("p", { class: "form-err hidden" });
  const delBtn = el("button", { class: "btn", type: "submit" }, t("aDeleteAccount"));
  let delArmed = false;
  const delForm = el(
    "form",
    {
      class: "stack",
      onsubmit: (e) => {
        e.preventDefault();
        if (!delArmed) {
          delArmed = true;
          delBtn.textContent = t("aDeleteSure");
          return;
        }
        submitting(delBtn, delErr, () =>
          API.post("/api/auth/delete", { password: delPw.value }).then(() => Auth.logout(false)).then(() => {
            toast(t("aDeleted"));
            go("login");
          })
        );
      },
    },
    el("p", { class: "hint" }, t("aDeleteHint")),
    field("aCurrentPw", delPw),
    delErr,
    el("div", { class: "row" }, delBtn)
  );

  return el(
    "div",
    { class: "stack" },
    el("div", { class: "card pad stack" }, profileForm),
    appsCard(),
    coachToolsCard(),
    remindCard(),
    // Nothing is gated on this — signups are open and mail may never be
    // configured — so it asks once, here, where someone came to change
    // their own details anyway.
    Auth.club.email && !user.email_verified_at ? confirmCard() : null,
    el("div", { class: "card pad" }, moreRow("aMoreAccount",
      el("div", {}, el("label", {}, t("aEmail")), el("input", { type: "email", value: user.email, disabled: true }), el("p", { class: "hint" }, t("aEmailFixed"))),
      el("h3", {}, t("aChangePw")), pwForm,
      el("h3", {}, t("aDeleteAccount")), delForm)),
    el(
      "div",
      { class: "card pad stack" },
      el("div", { class: "row-wrap" }, el("button", { class: "btn", onclick: out(false) }, t("aLogout")), el("button", { class: "btn", onclick: out(true) }, t("aLogoutAll")))
    ),
    // The same box that sits at the foot of a session, asked about the club
    // rather than about one run. It goes last, under logging out and above
    // the socials: an athlete who has finished with their account is the one
    // with something to say, and nothing here should push the settings down.
    feedbackCard({ name: "Club feedback" }, { titleKey: "aTellUs" })
  );
};

/* Two arrows, drawn once. The week header mirrors them for Arabic. */
const ICON_PATH = {
  left: '<path d="M15 18l-6-6 6-6"/>',
  right: '<path d="M9 18l6-6-6-6"/>',
};

/* ---------- go ------------------------------------------------------------ */

/* The offline shell. Registered after first paint, because it is for the
   next visit rather than this one, and a phone that refuses it (a private
   window, an old browser) simply carries on without. */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () =>
    navigator.serviceWorker
      .register("/sw.js")
      .then(() => {
        if (!navigator.serviceWorker.controller) shelveThisPage();
      })
      .catch(() => {})
  );
}

/* The first visit loaded before sw.js was there to keep anything, so the page
   and its scripts would only reach the shelf on the second. Put them there
   now — out of the browser's own cache, the stamps being immutable — so one
   online visit is enough. Same shelf name as sw.js's SHELL. */
function shelveThisPage() {
  if (!window.caches) return;
  const same = (u) => u && new URL(u, location.href).origin === location.origin;
  const files = [...document.querySelectorAll("script[src]")].map((s) => s.src)
    .concat([...document.querySelectorAll('link[rel="stylesheet"][href]')].map((l) => l.href))
    .filter(same);
  // Asked for as a page, so lib/theme.js puts the club's colours in it.
  const page = new Request(location.pathname, { headers: { accept: "text/html" } });
  caches.open("werun-shell-v1").then((c) => c.addAll([page].concat(files))).catch(() => {});
}

/* Said once, at the top, while the phone has no signal — what is on screen is
   then what was saved on it, and an athlete should know it may be old. */
function offlineBanner() {
  const bar = el("div", { class: "offline-bar", role: "status" }, t("aOffline"));
  const show = () => bar.classList.toggle("on", !navigator.onLine);
  window.addEventListener("online", show);
  window.addEventListener("offline", show);
  document.body.append(bar);
  show();
}
offlineBanner();

/* Left/right swipe moves along the same tabs appNav draws, in that order —
   one gesture instead of a reach to the bar. RTL flips which physical
   direction is "forward", same test js/rate.js already uses for its arrows.
   Ignored inside .scroll (a wide table) so paging it doesn't fire a tab
   change, and outside the tab set (session, plan, me) so there is nowhere
   ambiguous to land. */
function tabOrder() {
  const tabs = ["home", "week", "feed", "points"];
  if (Auth.club.store) tabs.push("store");
  return tabs;
}

function wireSwipeNav() {
  const app = $("#app");
  let sx = 0, sy = 0, tracking = false;

  app.addEventListener("touchstart", (e) => {
    tracking = e.touches.length === 1 && !e.target.closest(".scroll");
    if (!tracking) return;
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
  }, { passive: true });

  app.addEventListener("touchend", (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;

    const tabs = tabOrder();
    const i = tabs.indexOf(parseRoute().name);
    if (i === -1) return;

    const rtl = document.documentElement.getAttribute("dir") === "rtl";
    const next = i + (rtl ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1));
    if (next < 0 || next >= tabs.length) return;

    // The animation follows the finger, not the tab order: a left swipe
    // always brings the next screen in from the right, in either language.
    pendingSlide = dx < 0 ? "slide-fwd" : "slide-back";
    go(tabs[next]);
  }, { passive: true });
}
wireSwipeNav();

/* On an iPhone the installed app's layout viewport can stop short of the real
   bottom of the screen by the height of the home-indicator strip, while
   env(safe-area-inset-bottom) still reports that strip — so the page ended
   above it and the tabs, padded for it a second time, floated with an empty
   band underneath. When the installed app's window is shorter than the screen,
   the body is let run down over the difference. The first version only did
   so up to the safe area (34pt), but on an iPhone on 1 Oct the band was
   nearer the status bar's height and the fix never fired; 120px is the cap,
   because anything bigger is a real toolbar, not this bug. Portrait and
   standalone only. */
function fitToScreen() {
  const standalone = window.navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const portrait = window.innerHeight >= window.innerWidth;
  const full = Math.max(screen.width, screen.height);
  const gap = standalone && portrait ? Math.round(full - window.innerHeight) : 0;
  const extend = gap > 0 && gap <= 120 ? gap : 0;
  document.body.style.bottom = extend ? "-" + extend + "px" : "";
}
fitToScreen();
window.addEventListener("resize", fitToScreen);
window.addEventListener("orientationchange", () => setTimeout(fitToScreen, 300));

/* Pull down from the very top of a screen to draw it again from fresh reads —
   the gesture every phone app has. Only when #app is already at its top and the
   drag is mostly vertical, so an ordinary scroll or a tab swipe never trips it.
   The remembered reads are dropped first: without that the 30s memo would hand
   back the very answer they are trying to get past. */
function wirePullRefresh() {
  const app = $("#app");
  const PULL = 80;
  let sy = 0, sx = 0, pulling = false, dy = 0;
  const badge = el("div", { class: "ptr", "aria-hidden": "true" }, el("span", { class: "spin" }));
  document.body.append(badge);

  const reset = () => {
    pulling = false;
    dy = 0;
    badge.classList.remove("show", "go");
  };

  app.addEventListener("touchstart", (e) => {
    pulling = e.touches.length === 1 && app.scrollTop <= 0 && !meSheet && !e.target.closest(".scroll");
    if (!pulling) return;
    sy = e.touches[0].clientY;
    sx = e.touches[0].clientX;
    // Just under the bar, which no longer moves out of its way.
    badge.style.top = (headerNode ? headerNode.getBoundingClientRect().bottom : 0) + 10 + "px";
  }, { passive: true });

  app.addEventListener("touchmove", (e) => {
    if (!pulling) return;
    dy = e.touches[0].clientY - sy;
    if (app.scrollTop > 0 || dy < 0 || Math.abs(e.touches[0].clientX - sx) > dy) return reset();
    badge.classList.add("show");
    badge.classList.toggle("go", dy >= PULL);
  }, { passive: true });

  app.addEventListener("touchend", () => {
    const fire = pulling && dy >= PULL;
    reset();
    if (!fire) return;
    API.clear();
    render();
  }, { passive: true });
  app.addEventListener("touchcancel", reset, { passive: true });
}
wirePullRefresh();

/* The header gets its hairline only once something has scrolled under it; at
   the top of a page it sits on the page with nothing to separate. */
$("#app").addEventListener("scroll", (e) => {
  if (headerNode) headerNode.classList.toggle("scrolled", e.currentTarget.scrollTop > 4);
}, { passive: true });

Theme.apply(Theme.saved());
I18N.apply(I18N.initial());
window.addEventListener("hashchange", render);
appBoot();
