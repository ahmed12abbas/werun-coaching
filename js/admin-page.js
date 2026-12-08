"use strict";

/* This page is English, all two thousand lines of it, so the parts it shares
   with /coach are told to be as well — half a translated page is worse than
   none. Set on I18N directly rather than through apply(): apply() writes the
   choice to localStorage, and the console has no business changing the
   language the athlete app opens in. */
I18N.lang = "en";

/* The light switch in the corner of the heading. English only, so no
   language switch beside it. Redrawn on its own when pressed: the theme is CSS
   and nothing else on the page needs to know. */
function adminTools() {
  var head = document.getElementById("head");
  if (!head) return;
  var old = head.querySelector(".brand-tools");
  if (old) old.remove();
  head.append(el("div", { class: "brand-tools" }, themeTool(adminTools)));
}
adminTools();

function load(pw) {
  // Set first so api() carries it; cleared again if it turns out to be wrong.
  var had = password;
  password = pw;
  // The switches first, and not for their value: it is the cheapest
  // admin-only route there is, and something has to prove the whole page is
  // theirs before any of it is drawn. The dashboard alone would not -- a
  // coach may read that, and would otherwise meet a console whose thirteen
  // cards each refuse them separately.
  return api("/api/admin/settings", {})
    .then(function () { return api("/api/stats", {}); })
    .then(function (data) {
      // The articles are a second, softer ask: if they cannot be read the
      // counts still render, with a line saying so.
      return loadTips().then(function (tips) { renderStats(data, tips); });
    })["catch"](function (e) {
      password = had;
      throw e;
    });
}

/* The club password opens the tips routes as well as this one, so the
   dashboard can show the articles without the coach's password being copied
   into a second page. A failure here is never fatal. */
function loadTips() {
  return api("/api/tips-admin", {})["catch"](function () { return null; });
}

/* Rendered with the same rules the athlete's cloud and the editor's preview
   use, loaded from js/tipfmt.js so all three agree by construction. */
function runs(text) {
  return tipRuns(text).map(function (r) {
    return r.bold ? el("b", {}, r.text) : document.createTextNode(r.text);
  });
}

/** The byline athletes see under every article. */
function signatureNode(lang, article) {
  var ic = el("span", { class: "sign-ic" });
  ic.innerHTML = TIP_SIGN.icon;
  var a = el("a", {
    class: "sign",
    href: tipSignUrl(article),
    target: "_blank",
    rel: "noopener noreferrer"
  }, ic, el("span", {}, tipSignName(lang, article)));
  return el("div", { class: "sign-wrap" }, a);
}

function tipSide(a, lang) {
  var side = (a && a[lang]) || {};
  if (!side.title && !side.body) return null;
  var box = el("div", { class: "tipside" + (lang === "ar" ? " ar" : "") });
  if (lang === "ar") box.setAttribute("dir", "rtl");
  box.append(el("div", { class: "tiplang" }, lang === "ar" ? "العربية" : "English"));
  if (side.title) box.append(el("h3", {}, side.title));
  tipBlocks(side.body).forEach(function (b) {
    if (b.kind === "ul") {
      var ul = el("ul", { class: "tipul" });
      b.items.forEach(function (t) { ul.append(el("li", {}, runs(t))); });
      box.append(ul);
    } else {
      box.append(el("p", {}, runs(b.text)));
    }
  });
  box.append(signatureNode(lang, a));
  return box;
}

function tipArticle(a, isLive) {
  var title = (a.en && a.en.title) || (a.ar && a.ar.title) || "Untitled";
  // Articles saved before `created` existed fall back to their last edit.
  var posted = stamp(a.created || a.updated);
  // Only show the edit when it is a different moment from the posting.
  var edited = a.created && a.updated && a.updated !== a.created ? stamp(a.updated) : null;
  var when = posted ? "Posted " + posted + (edited ? " \u00b7 Updated " + edited : "") : null;
  // This page’s el() sets every attribute it is given, so a false `open`
  // would land as open="false" — which is still a present attribute, and
  // still opens the details. Set it only when it is wanted.
  var d = el("details", { class: "tipart" + (isLive ? " live" : "") },
    el("summary", {},
      el("span", { class: "tiptitle" }, title),
      isLive ? el("span", { class: "badge" }, "Live")
             : el("span", { class: "muted small" }, "draft"),
      when ? el("span", { class: "muted small tipwhen" }, when) : null));
  if (isLive) d.setAttribute("open", "");

  var body = el("div", { class: "tipbody" });
  if (a.photo) body.append(el("img", { src: a.photo, alt: "",
    style: "display:block;max-width:100%;max-height:220px;border-radius:12px;margin-bottom:10px" }));
  var sides = [tipSide(a, "en"), tipSide(a, "ar")].filter(Boolean);
  if (!sides.length) sides = [el("p", { class: "muted small" }, "Nothing written yet.")];
  sides.forEach(function (n) { body.append(n); });
  d.append(body);
  return d;
}

function tipsCard(tips) {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" },
      el("h2", {}, "Coach Tips"),
      el("a", { class: "btn sm", href: "/tips" }, "Open the editor")));

  var note = function (t) {
    card.append(el("p", { class: "muted small", style: "margin:10px 0 0" }, t));
    return card;
  };

  if (!tips) return note("Could not read the articles with this password.");
  if (tips.warning === "no-store") return note("No KV namespace is bound, so there is nowhere to keep articles.");

  var arts = tips.articles || [];
  if (!arts.length) {
    return note("No articles yet. Nothing appears beside the session until one is " +
                "written and marked live.");
  }

  var hasLive = arts.some(function (a) { return a.id === tips.liveId; });
  card.append(el("p", { class: "muted small", style: "margin:10px 0 2px" },
    hasLive
      ? "Athletes see the one marked live. " + arts.length + " saved in total."
      : "Nothing is marked live, so the button is hidden on the session page."));

  arts.forEach(function (a) { card.append(tipArticle(a, a.id === tips.liveId)); });
  return card;
}

/* Five glyphs, the first n of them lit. Text stars rather than an icon: the
   dashboard is read at a glance and a row of them is instantly a rating. */
function starRow(n) {
  var wrap = el("span", { class: "rstars", title: n + " out of 5" });
  for (var i = 1; i <= 5; i++) wrap.append(el("span", { class: i <= n ? "on" : "" }, "\u2605"));
  return wrap;
}

/* An athlete may have written Arabic while the page was in English or the
   other way round, so the direction is read off the words themselves rather
   than assumed from the language the form was in. */
function said(text) {
  var p = el("p", { dir: "auto" });
  p.textContent = text;
  return p;
}

/* ---- the Pink Run/Walk, 26 Oct ----
   Guests registering on /pink with no account. Each entry may bring friends,
   so "people" is the number to plan for, not the count of entries. */
var PINK_AGES = { "u18": "Under 18", "18-29": "18–29", "30-39": "30–39", "40-49": "40–49", "50+": "50+" };

/* "3 min ago", "2 h ago", or the date: registrations come in bursts after a
   post, and how fresh the last one is says more than its timestamp. */
function pinkAgo(iso) {
  var s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 0)) return "";
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  return stamp(iso);
}

function pinkCard() {
  // The heading stays put and only the body is redrawn: /admin turns a card's
  // heading into its open/close button once the page has drawn, and this card
  // fills in after that. Redrawing the heading took the button with it and
  // left the card shut for good.
  var body = el("div");
  var card = el("div", { class: "card pink-card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Pink Run/Walk · 26 Oct")), body);
  var items = [];
  // What the list is narrowed to. Kept across redraws, so removing someone
  // does not throw away the filter the coach was working in.
  var filter = "all"; // "all" | "first" | an age key
  var query = "";

  function csv() {
    var q = function (v) { return "\"" + String(v == null ? "" : v).replace(/"/g, "\"\"") + "\""; };
    var rows = [["Name", "Phone", "Email", "Age group", "People", "First time", "Registered"]].concat(items.map(function (i) {
      return [i.n, "+" + i.p, i.e, PINK_AGES[i.a] || i.a, i.c, i.f ? "Yes" : "No", i.at];
    }));
    var url = URL.createObjectURL(new Blob(["﻿" + rows.map(function (r) { return r.map(q).join(","); }).join("\r\n")], { type: "text/csv" }));
    var link = el("a", { href: url, download: "pink-run-walk.csv" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function save(set) {
    api("/api/admin/settings", { set: set })
      .then(function () { return api("/api/admin/pink", {}); })
      .then(paint)["catch"](function (e) { body.append(el("p", { class: "err" }, e.message)); });
  }

  function remove(i, btn) {
    if (!window.confirm("Remove " + i.n + "? Their places go back on the page.")) return;
    btn.disabled = true;
    api("/api/admin/pink", { remove: i.p }).then(paint)["catch"](function (e) {
      btn.disabled = false;
      body.append(el("p", { class: "err" }, e.message));
    });
  }

  function tile(n, label) {
    return el("div", { class: "tile" }, el("div", { class: "n" }, String(n)), el("div", { class: "l" }, label));
  }

  /* One person: a line that opens. Closed, it is what a coach scans for at
     the gate — name, how many with them, age group, new or not. Open, it is
     how to reach them. */
  function row(i) {
    var drop = el("button", { class: "btn", type: "button", onclick: function () { remove(i, drop); } }, "Remove");
    var wa = "https://wa.me/" + i.p;
    return el("details", { class: "pink-row" },
      el("summary", {},
        el("span", { class: "who", dir: "auto" }, i.n),
        i.c > 1 ? el("span", { class: "pink-plus" }, "+" + (i.c - 1)) : null,
        el("span", { class: "sess-chip" }, PINK_AGES[i.a] || i.a),
        i.f ? el("span", { class: "pink-new" }, "New") : null,
        el("span", { class: "muted small pink-when" }, pinkAgo(i.at))),
      el("div", { class: "pink-more" },
        el("a", { href: "tel:+" + i.p }, "+" + i.p),
        el("a", { href: wa, target: "_blank", rel: "noopener noreferrer" }, "WhatsApp"),
        i.e ? el("a", { href: "mailto:" + i.e, dir: "ltr" }, i.e) : null,
        el("span", { class: "muted small" }, (i.c === 1 ? "1 person" : i.c + " people") + " · " + stamp(i.at)),
        drop));
  }

  function shown() {
    var q = query.trim().toLowerCase();
    var digits = q.replace(/\D/g, "");
    return items.filter(function (i) {
      if (filter === "first" && !i.f) return false;
      if (filter !== "all" && filter !== "first" && i.a !== filter) return false;
      if (!q) return true;
      return String(i.n).toLowerCase().indexOf(q) >= 0 || String(i.e).toLowerCase().indexOf(q) >= 0 ||
        (digits.length >= 3 && String(i.p).indexOf(digits) >= 0);
    });
  }

  function paint(data) {
    data = data || {};
    items = data.items || [];
    body.textContent = "";
    var cap = Number(data.cap) || 0;
    var people = items.reduce(function (t, i) { return t + (Number(i.c) || 0); }, 0);
    var firsts = items.filter(function (i) { return i.f; });
    var left = Math.max(0, cap - people);

    // Shut until an admin has looked the page over; while shut, only an
    // admin logged in on this browser sees the form (with a preview banner).
    var open = el("input", { type: "checkbox", role: "switch" });
    if (data.open) open.setAttribute("checked", "");
    open.addEventListener("change", function () {
      if (open.checked && !window.confirm("Open registration to everyone with the link?")) { open.checked = false; return; }
      save({ pink_open: open.checked });
    });
    var capIn = el("input", { type: "number", min: "1", max: "5000", value: String(cap), style: "width:90px" });
    capIn.addEventListener("change", function () { save({ pink_cap: Number(capIn.value) }); });

    var pct = cap ? Math.min(100, Math.round((people / cap) * 100)) : 0;
    body.append(
      el("div", { class: "pink-head" },
        el("div", { class: "pink-count" }, el("b", {}, String(people)), " / " + cap + " places"),
        el("div", { class: "muted small" }, left ? left + " left · " + pct + "% full" : "Full")),
      el("div", { class: "barwrap", style: "margin-top:8px" }, el("div", { class: "bar pink-bar", style: "width:" + pct + "%" })),
      el("div", { class: "tiles", style: "margin-top:14px" },
        tile(items.length, items.length === 1 ? "registration" : "registrations"),
        tile(firsts.length, "new to the club"),
        tile(left, "places left")),
      el("label", { class: "tgl", style: "margin-top:14px" },
        el("span", {}, el("b", {}, "Registration open"),
          el("span", { class: "muted small" }, data.open
            ? "Live: anyone with the link can register."
            : "Shut: the page says it opens soon. You see the real form, marked preview.")),
        open),
      el("div", { class: "row", style: "margin-top:10px;align-items:center;gap:10px" },
        el("label", { style: "margin:0" }, "Places (people, friends included)"), capIn,
        el("a", { href: "/pink", target: "_blank", rel: "noopener" }, "Preview the page ↗")));

    if (!items.length) {
      body.append(el("p", { class: "muted small", style: "margin:14px 0 0" },
        "Nobody yet. The form is at weruncoaching.pages.dev/pink"));
      return;
    }

    // The filters, each with how many rows it will show — the same unit as
    // the list under it. One at a time; tapping the one that is on goes back
    // to everyone.
    var list = el("div", { class: "pink-list" });
    var counter = el("span", { class: "muted small" });
    var chips = el("div", { class: "pink-chips" });
    var rowsByAge = {};
    items.forEach(function (i) { rowsByAge[i.a] = (rowsByAge[i.a] || 0) + 1; });
    var opts = [["all", "Everyone", items.length], ["first", "New to the club", firsts.length]];
    Object.keys(PINK_AGES).forEach(function (k) { if (rowsByAge[k]) opts.push([k, PINK_AGES[k], rowsByAge[k]]); });
    opts.forEach(function (o) {
      chips.append(el("button", {
        type: "button", class: "pink-chip" + (filter === o[0] ? " on" : ""), "aria-pressed": filter === o[0] ? "true" : "false",
        onclick: function () { filter = filter === o[0] && o[0] !== "all" ? "all" : o[0]; paint(data); }
      }, o[1] + " ", el("b", {}, String(o[2]))));
    });

    var search = el("input", { type: "search", placeholder: "Search a name, phone or email", value: query });
    search.addEventListener("input", function () { query = search.value; fill(); });

    function fill() {
      var rows = shown();
      list.textContent = "";
      rows.forEach(function (i) { list.append(row(i)); });
      if (!rows.length) list.append(el("p", { class: "muted small", style: "margin:10px 0 0" }, "Nobody matches."));
      counter.textContent = rows.length === items.length ? "" : "Showing " + rows.length + " of " + items.length;
    }

    body.append(chips,
      el("div", { class: "row", style: "margin-top:10px;align-items:center;gap:10px" },
        el("div", { style: "flex:1 1 220px" }, search),
        el("div", { style: "flex:0 0 auto" }, el("button", { class: "btn", type: "button", onclick: csv }, "Download (.csv)"))),
      counter, list);
    fill();
  }

  body.append(el("p", { class: "muted small" }, "Loading…"));
  api("/api/admin/pink", {}).then(paint)["catch"](function (e) {
    body.append(el("p", { class: "err" }, e.message));
  });
  return card;
}

function feedbackCard(first) {
  var card = el("div", { class: "card" });

  function drop(item, btn) {
    if (!window.confirm("Delete this note? It cannot be brought back.")) return;
    btn.disabled = true;
    api("/api/feedback-admin", { remove: item.id })
      .then(paint)["catch"](function (e) {
      btn.disabled = false;
      body.append(el("p", { class: "err" }, e.message));
    });
  }

  function note(item) {
    var box = el("div", { class: "note" });
    var when = stamp(item.at);
    var drop_ = el("button", {
      class: "drop", title: "Delete", "aria-label": "Delete this note",
      onclick: function () { drop(item, drop_); }
    }, "\u2715");

    box.append(el("div", { class: "notehead" },
      starRow(item.rating),
      el("span", { class: "who" + (item.name ? "" : " anon"), dir: "auto" },
        item.name || "Anonymous"),
      el("span", { class: "muted small" },
        [item.session, when].filter(Boolean).join(" \u00b7 ")),
      drop_));

    if (item.comment) box.append(said(item.comment));
    return box;
  }

  function paint(data) {
    card.textContent = "";
    card.append(el("div", { class: "tiphead" }, el("h2", {}, "What athletes said")));
    // "New" is anything written in the last week: there is no read/unread.
    var weekAgo = Date.now() - 7 * 86400000;
    needs("said", ((data && data.items) || []).filter(function (i) {
      return i && i.comment && Date.parse(i.at) > weekAgo;
    }).length, card);

    if (!data || !data.count) {
      card.append(el("p", { class: "muted small", style: "margin:10px 0 0" },
        "No ratings yet. The box sits at the foot of every session link, " +
        "beside Share this session."));
      return;
    }

    var items = (data.items || []).filter(Boolean);
    var withWords = items.filter(function (i) { return i.comment; }).length;
    // The average big with its stars, and the two counts in one line under it.
    card.append(el("div", { class: "fb-sum" },
      el("b", { class: "fb-avg" }, data.average.toFixed(1)),
      el("div", {}, starRow(Math.round(data.average)),
        el("span", { class: "muted small" }, data.count + (data.count === 1 ? " rating" : " ratings") +
          " · " + withWords + " with a comment"))));

    // Five bars beat one average: two people at one star and two at five are
    // not the same club as four people at three, and the mean cannot say so.
    var peak = Math.max.apply(null, (data.spread || []).concat(1));
    var bars = el("div", { class: "spread" });
    for (var r = 5; r >= 1; r--) {
      var n = (data.spread || [])[r - 1] || 0;
      bars.append(el("div", { class: "sprow" },
        el("span", {}, r + "\u2605"),
        el("div", { class: "barwrap" },
          el("div", { class: "bar", style: "width:" + Math.round((n / peak) * 100) + "%" })),
        el("span", { class: "c" }, String(n))));
    }
    card.append(bars);

    /* The notes, filtered by a row of chips and shown a few at a time: the
       newest is what a coach comes for, and a hundred notes open at once is
       a wall. */
    var FILTERS = [
      ["all", "All", function () { return true; }],
      ["words", "With a comment", function (i) { return !!i.comment; }],
      ["low", "Low (1–2★)", function (i) { return i.rating <= 2; }]
    ];
    var STEP = 5;
    var shown = STEP;
    var pickFilter = FILTERS[0];
    var chips = el("div", { class: "fb-chips" });
    var notes = el("div", {});
    var more = el("button", { class: "btn sm s-more", type: "button", onclick: function () { shown += STEP; draw(); } });
    function draw() {
      chips.querySelectorAll("button").forEach(function (b) {
        b.setAttribute("aria-pressed", b.getAttribute("data-f") === pickFilter[0] ? "true" : "false");
      });
      var list = items.filter(pickFilter[2]);
      notes.textContent = "";
      if (!list.length) notes.append(el("p", { class: "muted small", style: "margin:8px 0 0" }, "None here."));
      list.slice(0, shown).forEach(function (i) { notes.append(note(i)); });
      more.hidden = list.length <= shown;
      more.textContent = "Show more · " + (list.length - shown);
    }
    FILTERS.forEach(function (f) {
      var n = items.filter(f[2]).length;
      chips.append(el("button", { type: "button", class: "fb-chip", "data-f": f[0], onclick: function () {
        pickFilter = f; shown = STEP; draw();
      } }, f[1] + " · " + n));
    });
    card.append(chips, notes, more);
    draw();
  }

  paint(first);
  return card;
}

function renderStats(data, tips) {
  app.textContent = "";

  if (data.warning === "no-db") {
    app.append(el("div", { class: "card" },
      el("h2", {}, "No database yet"),
      el("p", { class: "muted small", style: "margin:0" },
        "The password is right, but no D1 database is bound to the site, so " +
        "there is nothing to count. Run the bindings workflow -- see the README.")
    ));
    return;
  }

  NEEDS = {};
  needsBar = el("div", { class: "needs" });
  tabBar = el("div", { class: "tabs", role: "tablist" }, TABS.map(function (tab) {
    return el("button", { type: "button", role: "tab", "data-for": tab[0], onclick: function () { showTab(tab[0]); } }, tab[1]);
  }));
  app.append(needsBar, tabBar);

  // The head count first, on Today: the same bars and circles /coach shows.
  var put = function (tab, card) { card.dataset.tab = tab; app.append(card); };
  var head = athletesCard(data, null);
  head.classList.add("keep");
  put("today", head);
  if ((data.weeks || []).length) { var weeks = weeksCard(data.weeks); weeks.classList.add("keep"); put("today", weeks); }
  put("today", pinkCard());
  put("today", requestsCard());
  put("today", feedbackCard(data.feedback));
  put("today", sessionsCard());
  put("today", miskCard());
  put("plan", schedulePlanCard());
  put("plan", feedCard());
  put("plan", tipsCard(tips));
  put("plan", aboutCard());
  put("people", membersCard());
  put("people", coachesCard());
  put("club", shopCard());
  put("club", ordersCard());
  put("club", settingsCard());
  put("club", themeCard());
  put("club", exportCard());
  app.append(controls());
  // Every card shut but the week's head count: thirteen open at once is a
  // page nobody reaches the bottom of.
  foldCards(app);
  var saved = null;
  try { saved = localStorage.getItem(TAB_KEY); } catch (e) {}
  showTab(TABS.some(function (t) { return t[0] === saved; }) ? saved : "today");
  paintNeeds();
}

/* ---- what is waiting on you, and the four tabs ----
   Sixteen cards in one column was a page nobody reached the bottom of. They
   are grouped into four tabs, and the strip above the tabs says what is
   waiting -- each count comes from the card that already loads it, and
   tapping one opens that card wherever it is. */
var TABS = [["today", "Today"], ["plan", "Plan"], ["people", "People"], ["club", "Club"]];
var TAB_KEY = "werun.admintab";
var NEEDS = {};
var needsBar = null;
var tabBar = null;
var NEED_LABEL = {
  missed: ["missed check-in to decide", "missed check-ins to decide"],
  resets: ["password reset asked for", "password resets asked for"],
  orders: ["order to hand over", "orders to hand over"],
  said: ["new comment this week", "new comments this week"]
};

function needs(key, n, card) {
  NEEDS[key] = { n: n, card: card };
  paintNeeds();
}

function paintNeeds() {
  if (!needsBar) return;
  needsBar.textContent = "";
  var keys = ["missed", "resets", "orders", "said"].filter(function (k) { return NEEDS[k] && NEEDS[k].n > 0; });
  if (!keys.length) {
    needsBar.append(el("span", { class: "need-none" }, "Nothing waiting on you."));
    return;
  }
  keys.forEach(function (k) {
    var x = NEEDS[k];
    needsBar.append(el("button", { type: "button", class: "need", onclick: function () { openCard(x.card); } },
      el("b", {}, String(x.n)), " " + NEED_LABEL[k][x.n === 1 ? 0 : 1]));
  });
}

function showTab(name) {
  app.querySelectorAll("[data-tab]").forEach(function (c) { c.hidden = c.dataset.tab !== name; });
  if (tabBar) tabBar.querySelectorAll("button").forEach(function (b) {
    b.setAttribute("aria-selected", b.getAttribute("data-for") === name ? "true" : "false");
  });
  try { localStorage.setItem(TAB_KEY, name); } catch (e) {}
}

function openCard(card) {
  showTab(card.dataset.tab);
  var btn = card.querySelector(".fold-btn");
  if (btn && !card.classList.contains("open")) btn.click();
  card.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

/* ---- members ----
   The platform's first admin surface: who has joined, block or unblock,
   make a coach, make an admin — and the switch that closes signups. Same
   password as the rest of the page; the Worker checks it on every call.

   Coach and admin are two columns and two buttons, not one ladder: taking
   the sessions and running the club are different jobs the same person
   often does. See migrations/0010_admin.sql. */
function membersCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" },
      el("h2", {}, "Members"),
      el("a", { class: "btn sm", href: "/app" }, "Open the app")));
  var switches = el("div", { class: "switches" });
  var body = el("div", {});
  card.append(switches, body);

  var post = api;

  function paintSwitches(s) {
    switches.textContent = "";
    var box = el("input", { type: "checkbox", id: "sw-signups" });
    if (s.signups_open) box.setAttribute("checked", "");
    box.addEventListener("change", function () {
      box.disabled = true;
      post("/api/admin/settings", { set: { signups_open: box.checked } })
        .then(function (d) { paintSwitches(d.settings); })
        ["catch"](function (e) { box.disabled = false; switches.append(el("p", { class: "err" }, e.message)); });
    });
    switches.append(el("label", { class: "sw", for: "sw-signups" }, box,
      el("span", {}, "Signups open"),
      el("span", { class: "muted small" }, s.signups_open
        ? "Anyone with the link can join."
        : "Closed -- the join form says to ask the coach.")));
  }

  /* A search box, filter chips, and one line a member, a page at a time.
     The Worker does the searching and the counting, so all of them reach
     every member rather than the ones already sent. A member's buttons are
     under their line, opened by tapping it: five buttons on every one of a
     few hundred rows was most of this page. */
  var FILTERS = [["all", "All"], ["staff", "Coaches"], ["admin", "Admins"], ["reset", "Reset asked"], ["blocked", "Blocked"]];
  var STEP = 50;
  var filter = "all";
  var loaded = [];
  var asked = 0;
  var q = searchBox("Search by name or email", function () {
    load()["catch"](function (e) { list.textContent = e.message; });
  });
  var chips = el("div", { class: "fb-chips" });
  var list = el("div", { class: "m-list" });
  var more = el("button", { class: "btn sm s-more", type: "button", onclick: function () {
    more.disabled = true;
    load({ offset: loaded.length, limit: STEP })["catch"](function () { more.disabled = false; });
  } });
  var controls = el("div", {}, q, chips, list, more);
  controls.hidden = true;
  body.append(controls);

  /* Only the newest answer draws: a slow search must not overwrite a later one. */
  function load(extra) {
    var mine = ++asked;
    return post("/api/admin/members", Object.assign({ q: q.value, filter: filter }, extra || {})).then(function (d) {
      if (mine === asked) paint(d, extra && extra.offset);
    });
  }

  function act(m, action, extra, btn) {
    btn.disabled = true;
    // Asks for as many as are on screen, so a change does not shut the list.
    load(Object.assign({ action: action, id: m.id, limit: Math.max(STEP, loaded.length) }, extra || {}))
      ["catch"](function (e) { btn.disabled = false; body.append(el("p", { class: "err" }, e.message)); });
  }

  function paint(data, appending) {
    var counts = data.counts || {};
    var members = data.members || [];
    loaded = appending ? loaded.concat(members) : members;
    needs("resets", counts.reset || 0, card);
    controls.hidden = !counts.all;
    if (!counts.all) {
      body.append(el("p", { class: "muted small", style: "margin:10px 0 0" },
        "Nobody has joined yet. The join form is at /app."));
      return;
    }
    chips.textContent = "";
    FILTERS.forEach(function (f) {
      chips.append(el("button", { type: "button", class: "fb-chip", "aria-pressed": f[0] === filter ? "true" : "false", onclick: function () {
        filter = f[0];
        load();
      } }, f[1] + " · " + (counts[f[0]] || 0)));
    });
    list.textContent = "";
    if (!loaded.length) list.append(el("p", { class: "muted small", style: "margin:4px 0 0" }, "Nobody matches."));
    loaded.forEach(function (m) { list.append(mline(m)); });
    var left = (data.matched || 0) - loaded.length;
    more.hidden = left <= 0;
    more.disabled = false;
    more.textContent = "Show more · " + left;
  }
  function mline(m) {
    var blocked = m.status === "blocked";
    var now = (m.role !== "coach" ? "athlete" : m.is_leader ? "leader" : "coach");
    var LABEL = { athlete: "Athlete", coach: "Coach", leader: "Leader" };
    var blockBtn = el("button", { class: "btn sm", onclick: function () {
      if (!blocked && !window.confirm("Block " + m.name + "? They are logged out everywhere and cannot log in until unblocked.")) return;
      act(m, blocked ? "unblock" : "block", null, blockBtn);
    } }, blocked ? "Unblock" : "Block");
    /* Leader is a coach with another label: the same /coach, the same
       guards. So each member offers the two of the three they are not. */
    var roleBtns = ["athlete", "coach", "leader"].filter(function (r) { return r !== now; }).map(function (r) {
      var b = el("button", { class: "btn sm", onclick: function () {
        if (r !== "athlete" && now === "athlete" && !window.confirm("Make " + m.name + " a " + LABEL[r].toLowerCase() + "? They get /coach: this week's codes, the head count and who scanned.")) return;
        act(m, "role", { role: r }, b);
      } }, "Make " + LABEL[r].toLowerCase());
      return b;
    });
    /* Coaching is who takes the sessions, admin is who runs the club: two
       separate buttons, because most coaches want the first and not the
       second. */
    var adminBtn = el("button", { class: "btn sm", onclick: function () {
      if (!m.is_admin && !window.confirm("Make " + m.name + " an admin? They get this whole console -- publishing, members, the shop and the switches.")) return;
      if (m.is_admin && !window.confirm("Take " + m.name + "’s admin away? They keep /coach if they coach.")) return;
      act(m, "admin", { admin: !m.is_admin }, adminBtn);
    } }, m.is_admin ? "Take admin away" : "Make admin");
    var extra = el("div", { class: "s-extra" });
    /* With no email switched on, this is how a member gets back in: the
       same one-time link the reset mail would carry, sent by hand. */
    var resetBtn = el("button", { class: "btn sm", onclick: function () {
      resetBtn.disabled = true;
      var link = post("/api/admin/members", { action: "reset-link", id: m.id }).then(function (d) { return d.link; });
      /* Straight to the clipboard, started inside the tap with the link still
         on its way: Safari only lets a page copy during the gesture itself,
         and the fetch outlives it. No confirm first, for the same reason --
         and a link is harmless until somebody is sent it. */
      var copied = window.ClipboardItem && navigator.clipboard && navigator.clipboard.write
        ? navigator.clipboard.write([new ClipboardItem({ "text/plain": link.then(function (l) {
            return new Blob([l], { type: "text/plain" });
          }) })])
        : Promise.reject(new Error("no clipboard"));
      copied["catch"](function () {}); // answered below, once the link is in
      link.then(function (l) {
        return copied.then(function () {
          window.alert("Reset link for " + m.name + " copied. Paste it to them on WhatsApp -- it works once, for 24 hours.");
        }, function () {
          window.prompt("Copy this and send it to " + m.name + ":", l);
        });
      })["catch"](function (e) { extra.append(el("p", { class: "err" }, e.message)); })
        .then(function () { resetBtn.disabled = false; });
    } }, "Reset link");

    extra.append(
      el("p", { class: "muted small m-facts" },
        m.email + " · joined " + (stamp(m.created_at) || "?") + " · last seen " + (stamp(m.last_seen_at) || "--") +
        (m.email_verified_at ? " · email confirmed" : "")),
      el("div", { class: "m-acts" }, roleBtns[0], roleBtns[1], adminBtn, blocked ? null : resetBtn, blockBtn));

    var what = el("div", { class: "s-what", role: "button", tabindex: "0" },
      el("b", { dir: "auto" }, m.name,
        now !== "athlete" ? el("span", { class: "badge" }, LABEL[now]) : null,
        m.is_admin ? el("span", { class: "badge" }, "Admin") : null,
        blocked ? el("span", { class: "badge off" }, "Blocked") : null,
        m.pending_reset && !blocked ? el("span", { class: "badge reset" }, "Reset asked") : null),
      el("span", {}, m.email));
    var line = el("div", { class: "s-row m-row" + (blocked ? " blocked" : "") },
      el("span", { class: "req-ini", "aria-hidden": "true" }, (String(m.name || "?").trim()[0] || "?").toUpperCase()),
      what,
      el("span", { class: "m-num" }, el("b", {}, String(m.points || 0)), el("span", {}, "pts")),
      extra);
    var flip = function () { line.classList.toggle("open"); };
    what.addEventListener("click", flip);
    what.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } });
    return line;
  }

  post("/api/admin/settings", {}).then(function (d) { paintSwitches(d.settings || {}); })["catch"](function () {});
  post("/api/admin/members", {}).then(paint)["catch"](function (e) {
    body.append(el("p", { class: "muted small", style: "margin:10px 0 0" }, e.message));
  });
  return card;
}


/* A search box that waits for a pause in the typing before it asks the Worker. */
function searchBox(placeholder, onSearch) {
  var box = el("input", { type: "search", placeholder: placeholder, class: "m-search" });
  var wait = null;
  box.addEventListener("input", function () {
    clearTimeout(wait);
    wait = setTimeout(onSearch, 250);
  });
  return box;
}

/* ---- coaches ----
   The same `role` column the members table toggles, read the other way
   round. One short line a coach, busiest first, found by search or chip;
   tap a line for the address and what can be changed. The pickers on the
   standing week and the publish form draw from this same list. */
function coachesCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Coaches")));
  var STEP = 8;
  var FILTERS = [
    ["all", "All", function () { return true; }],
    ["leader", "Leaders", function (c) { return !!c.is_leader; }],
    ["coach", "Coaches", function (c) { return !c.is_leader; }]
  ];
  var coaches = [];
  var filter = FILTERS[0];
  var shown = STEP;
  var openId = null;
  var asked = 0;

  var q = el("input", { type: "search", placeholder: "Search coaches", class: "m-search" });
  q.addEventListener("input", function () { shown = STEP; draw(); });
  var chips = el("div", { class: "fb-chips" });
  var list = el("div", { class: "m-list" });
  var more = el("button", { class: "btn sm s-more", type: "button", onclick: function () { shown = coaches.length; draw(); } });
  var hint = el("p", { class: "muted small", style: "margin:10px 0 0" }, "Busiest first. The number is sessions attended.");
  var controls = el("div", {}, q, chips, hint, list, more);
  var none = el("p", { class: "muted small", style: "margin:10px 0 0" },
    "Nobody is a coach yet. You are in on the club password -- find a member below and " +
    "they can run this console with their own login.");
  none.hidden = true;

  var findQ = searchBox("Search every member", function () {
    var mine = ++asked;
    post({ action: "list", q: findQ.value }).then(function (d) {
      if (mine === asked) paintCandidates(d.candidates || []);
    })["catch"](function (e) { cands.textContent = e.message; });
  });
  var cands = el("div", { class: "m-list" });
  var adder = el("div", { class: "c-add" }, findQ, cands);
  adder.hidden = true;
  var openAdd = el("button", { class: "btn s-more", type: "button", onclick: function () {
    adder.hidden = !adder.hidden;
    openAdd.textContent = adder.hidden ? "+ Add a coach or leader" : "Close";
    if (!adder.hidden) findQ.focus();
  } }, "+ Add a coach or leader");
  card.append(none, controls, openAdd, adder);

  function post(payload) { return api("/api/admin/coaches", payload); }

  function act(payload, btn) {
    btn.disabled = true;
    post(Object.assign({ q: findQ.value }, payload)).then(function (d) {
      paint(d);
      // The standing week and the publish form both draw pickers out of this
      // list. Telling them is what stops one naming somebody who has just
      // stopped coaching, without a reload.
      COACHES.tell(d.coaches || []);
    })["catch"](function (e) {
      btn.disabled = false;
      btn.closest(".s-extra, .c-add").append(el("p", { class: "err" }, e.message === "not-yourself"
        ? "That is you. Ask another coach to do it, or unlock with the club password first."
        : e.message));
    });
  }

  function paint(d) {
    // Sorted for this list only -- the pickers built off COACHES.list stay
    // alphabetical, which is what finding a name in a dropdown wants.
    coaches = ((d && d.coaches) || []).slice().sort(function (a, b) { return (b.attended || 0) - (a.attended || 0); });
    none.hidden = coaches.length > 0;
    controls.hidden = !coaches.length;
    draw();
    paintCandidates((d && d.candidates) || []);
  }

  function draw() {
    var words = q.value.trim().toLowerCase();
    chips.textContent = "";
    FILTERS.forEach(function (f) {
      chips.append(el("button", { type: "button", class: "fb-chip", "aria-pressed": f === filter ? "true" : "false", onclick: function () {
        filter = f; shown = STEP; draw();
      } }, f[1] + " · " + coaches.filter(f[2]).length));
    });
    var hits = coaches.filter(filter[2]).filter(function (c) {
      return !words || (c.name + " " + c.email).toLowerCase().indexOf(words) >= 0;
    });
    list.textContent = "";
    if (!hits.length) list.append(el("p", { class: "muted small", style: "margin:4px 0 0" }, "Nobody matches."));
    hits.slice(0, shown).forEach(function (c) { list.append(cline(c)); });
    more.hidden = hits.length <= shown;
    more.textContent = "Show all · " + hits.length;
  }

  function cline(c) {
    var off = el("button", { class: "btn sm c-off", onclick: function () {
      if (!window.confirm("Take " + c.name + " off the coaches? They keep their account, their " +
        "check-ins and their points -- they just cannot run this console or be put on a session.")) return;
      act({ action: "remove", id: c.id }, off);
    } }, "Not a coach");
    // Leader is a coach under another label -- same console, same sessions.
    var label = function (name, leader) {
      var on = !!c.is_leader === leader;
      var b = el("button", { type: "button", class: "fb-chip", "aria-pressed": on ? "true" : "false", onclick: function () {
        if (!on) act({ action: "add", id: c.id, leader: leader }, b);
      } }, name);
      return b;
    };
    var head = el("button", { type: "button", class: "c-head", "aria-expanded": c.id === openId ? "true" : "false", onclick: function () {
      openId = c.id === openId ? null : c.id;
      draw();
    } },
      el("span", { class: "req-ini", "aria-hidden": "true" }, (String(c.name || "?").trim()[0] || "?").toUpperCase()),
      el("span", { class: "c-name" }, el("span", { dir: "auto" }, c.name)),
      el("span", { class: "badge" }, c.is_leader ? "Leader" : "Coach"),
      el("span", { class: "m-num", title: (c.attended || 0) + " sessions attended" }, el("b", {}, String(c.attended || 0))));
    return el("div", { class: "s-row m-row c-row" + (c.id === openId ? " open" : "") }, head,
      el("div", { class: "s-extra" },
        el("p", { class: "muted small m-facts" }, c.email + " · " + (c.attended || 0) + " attended"),
        el("div", { class: "c-role" }, label("Coach", false), label("Leader", true), off)));
  }

  function paintCandidates(candidates) {
    cands.textContent = "";
    if (!candidates.length) {
      cands.append(el("p", { class: "muted small", style: "margin:4px 0 0" },
        findQ.value.trim() ? "Nobody matches." : "Everybody is already a coach."));
    }
    candidates.forEach(function (m) {
      var as = function (name, leader) {
        var b = el("button", { type: "button", class: "btn sm", onclick: function () {
          if (!window.confirm("Make " + m.name + " a " + name.toLowerCase() + "? They will be able to run /coach.")) return;
          act({ action: "add", id: m.id, leader: leader }, b);
        } }, name);
        return b;
      };
      cands.append(el("div", { class: "s-row c-cand" },
        el("div", { class: "c-name" }, el("span", { dir: "auto" }, m.name), el("small", {}, m.email)),
        as("Coach", false), as("Leader", true)));
    });
  }

  post({ action: "list" }).then(function (d) { paint(d); COACHES.tell(d.coaches || []); })
    ["catch"](function (e) {
      card.append(el("p", { class: "muted small", style: "margin:10px 0 0" }, e.message));
    });
  return card;
}

/* The one list of coaches this page holds, and everyone drawing a picker out
   of it. Three cards would otherwise ask the server for the same short list
   and then disagree about it: promoting somebody in one has to fix the
   pickers in the other two, and a reload is not an answer at the track. */
var COACHES = {
  list: [],
  watchers: [],

  /* Fresh, from whichever answer carried them -- and the pickers that have
     since been thrown away go here, rather than growing for the length of a
     morning at the track. The standing week rebuilds its form on every save. */
  tell: function (rows) {
    if (rows) COACHES.list = rows;
    COACHES.watchers = COACHES.watchers.filter(function (w) { return w.sel.isConnected; });
    COACHES.watchers.forEach(function (w) { w.fill(); });
  },

  /** A <select> that keeps itself filled. `chosen` is the id to start on. */
  select: function (chosen) {
    var sel = el("select", {});
    // Held apart from the DOM because the picker is nearly always drawn
    // before the list arrives: with nothing to select, `chosen` would be lost
    // on the first paint and the slot's coach would read as "not said".
    var want = chosen || "";
    sel.addEventListener("change", function () { want = sel.value; });
    function fill() {
      sel.textContent = "";
      sel.append(el("option", { value: "" }, "Not said"));
      COACHES.list.forEach(function (c) { sel.append(el("option", { value: c.id }, c.name)); });
      sel.value = want;
      // An id belonging to somebody who no longer coaches has no option to
      // land on. Reading as "not said" -- and saving as that -- is honest.
      if (sel.value !== want) sel.value = "";
    }
    fill();
    COACHES.watchers.push({ sel: sel, fill: fill });
    return sel;
  },

  name: function (id) {
    for (var i = 0; i < COACHES.list.length; i++) if (COACHES.list[i].id === id) return COACHES.list[i].name;
    return "";
  }
};

/* ---- sessions ----
   Publishing is the one place the two halves of the site meet: the coach
   pastes the share link she already built, and it becomes a row the app can
   show and a code athletes can scan. The link itself is never decoded on the
   server -- the payload is stored exactly as it travels, and js/model.js
   decodes it in the athlete's browser, which is what keeps old links and new
   sessions the same thing. */
function sessionsCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Sessions & QR")));
  var pub = el("div", { class: "pub" });
  var body = el("div", {});
  card.append(pub, body);

  function post(payload) {
    return api("/api/admin/sessions", payload);
  }

  /* ---- the publish form ---- */
  var link = el("textarea", { placeholder: "Paste the share link you copied from the builder" });
  var name = el("input", { type: "text", maxlength: 80, placeholder: "Monday | WeRUN" });
  var date = el("input", { type: "date" });
  var time = el("input", { type: "time", value: "18:30" });
  var points = el("input", { type: "number", min: "0", max: "1000", step: "1", value: "10" });
  var coach = COACHES.select("");
  var decoded = el("div", { class: "decoded" });
  var pubErr = el("p", { class: "err", style: "display:none" });
  var go = el("button", { class: "btn primary", onclick: function () { publish(); } }, "Publish to the club");

  /* The payload is the bit after w= -- a whole URL, a bare fragment or the
     payload on its own all end up in the same place. */
  function payloadOf(text) {
    var m = /[#&?]w=([^&\s]+)/.exec(String(text || ""));
    if (m) return decodeURIComponent(m[1]);
    var bare = String(text || "").trim();
    return /^\d+\./.test(bare) ? bare : "";
  }

  function readLink() {
    decoded.textContent = "";
    var payload = payloadOf(link.value);
    if (!payload) return null;
    var w = null;
    try { w = decodeWorkout(payload); } catch (e) { w = null; }
    if (!w) {
      decoded.append(el("span", { class: "err" }, "That link does not decode. Copy it again from the builder."));
      return null;
    }
    if (!name.value.trim()) name.value = w.name || "";
    if (!date.value && w.date) date.value = w.date;
    var est = estimate(w);
    decoded.append(el("span", {},
      el("b", {}, w.name || "(no name)"), " \u00b7 " + est.steps + " steps \u00b7 about " +
      Math.round(est.seconds / 60) + " min"));
    return { payload: payload, w: w };
  }
  link.addEventListener("change", readLink);
  link.addEventListener("blur", readLink);

  /* One day, from a link already read. Built from the coach's own clock, so
     the athletes' phones and the check-in window all agree about when
     "18:30" was. */
  function sendOne(read, dateStr, timeStr, slotId) {
    return post({
      action: "publish",
      name: name.value.trim() || read.w.name,
      payload: read.payload,
      date: dateStr,
      starts_at: new Date(dateStr + "T" + timeStr).toISOString(),
      points: Number(points.value),
      coach_id: coach.value,
      // The slot it fills, when it fills one: the week then shows the workout
      // in the standing session's place rather than under it.
      schedule_id: slotId || ""
    });
  }

  function publish() {
    pubErr.style.display = "none";
    var read = readLink();
    if (!read) { pubErr.textContent = "Paste the share link first."; pubErr.style.display = ""; return; }
    if (!date.value) { pubErr.textContent = "Which day is it?"; pubErr.style.display = ""; return; }
    if (!time.value) { pubErr.textContent = "What time does it start?"; pubErr.style.display = ""; return; }
    go.disabled = true;
    sendOne(read, date.value, time.value).then(function (d) {
      link.value = ""; name.value = ""; decoded.textContent = "";
      paint(d);
    })["catch"](function (e) {
      pubErr.textContent = e.message; pubErr.style.display = "";
    }).then(function () { go.disabled = false; });
  }

  /* ---- the three speed sessions ----
     The club runs the same speed workout on Monday, Tuesday and Thursday and
     the coach rewrites it every week. Publishing it three times by hand is
     the same paste and two date pickers thrice, so this is the one paste:
     tick the days, and each gets its own row at its own standing time. */
  var DAY3 = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  // What the club's speed slots are, until the schedule itself says. The
  // real ones come with their slot id, which is what stops a published
  // workout from landing *beside* the standing session instead of in it.
  var SPEED = [
    { weekday: 1, at: "20:00" },
    { weekday: 2, at: "05:20" },
    { weekday: 4, at: "05:20" }
  ];
  var speedGo = el("button", { class: "btn primary" }, "Publish the speed session");
  var speedBox = el("div", { class: "row" });
  var speedDays = [];
  function paintSpeed(slots) {
    speedBox.textContent = "";
    speedDays = slots.map(function (s) {
      var when = el("input", { type: "date", value: nextOfWeekday(s.weekday), style: "width:auto" });
      var tick = el("input", { type: "checkbox" });
      tick.checked = true;
      speedBox.append(el("label", { class: "speed-day" }, tick,
        el("span", {}, DAY3[s.weekday] + " " + s.at), when));
      return { spec: s, tick: tick, when: when };
    });
    speedBox.append(speedGo);
  }
  paintSpeed(SPEED);
  // The standing week is where the speed slots actually live — their times,
  // and the ids a workout is published into. A database that has not had the
  // schedule migration yet leaves the three above, which still publish.
  api("/api/admin/schedule", { action: "list" }).then(function (d) {
    var speed = (d.schedule || []).filter(function (e) {
      return e.active && /speed/i.test(e.title_en || "");
    });
    if (speed.length) paintSpeed(speed);
  })["catch"](function () {});
  speedGo.addEventListener("click", function () {
    pubErr.style.display = "none";
    var read = readLink();
    if (!read) { pubErr.textContent = "Paste the share link first."; pubErr.style.display = ""; return; }
    var want = speedDays.filter(function (d) { return d.tick.checked && d.when.value; });
    if (!want.length) { pubErr.textContent = "Tick at least one day."; pubErr.style.display = ""; return; }
    speedGo.disabled = true;
    // One after another rather than all at once: three writes to the same
    // table, and the last answer is the list the screen redraws from.
    want.reduce(function (chain, d) {
      return chain.then(function () { return sendOne(read, d.when.value, d.spec.at, d.spec.id); });
    }, Promise.resolve()).then(function (d) {
      link.value = ""; name.value = ""; decoded.textContent = "";
      paint(d);
    })["catch"](function (e) {
      pubErr.textContent = e.message; pubErr.style.display = "";
    }).then(function () { speedGo.disabled = false; });
  });

  /* The form is shut until asked for: most visits to this card are for a
     code or a head count, and the form was most of its height. */
  pub.hidden = true;
  var pubToggle = el("button", { class: "btn primary pub-toggle", type: "button", onclick: function () {
    pub.hidden = !pub.hidden;
    pubToggle.textContent = pub.hidden ? "Publish a session" : "Close the form";
  } }, "Publish a session");
  card.insertBefore(pubToggle, pub);
  pub.append(
    el("div", {}, el("label", {}, "Share link"), link,
      // Where that link is made. A new tab, because the half-filled form
      // under it is not worth losing to build one.
      el("a", { class: "btn sm", href: "index.html", target: "_blank", rel: "noopener" },
        "Open the builder"),
      decoded),
    el("div", { class: "speed-row" },
      el("label", {}, "Speed session · publish to all three"),
      speedBox),
    el("div", { class: "row" },
      el("div", {}, el("label", {}, "Session name"), name),
      el("div", {}, el("label", {}, "Date"), date),
      el("div", {}, el("label", {}, "Starts"), time),
      el("div", {}, el("label", {}, "Points"), points),
      el("div", {}, el("label", {}, "Coach"), coach)),
    pubErr,
    el("div", { class: "row" }, el("div", { style: "flex:0 0 auto" }, go)));

  /* ---- the list ----
     One line a session: when, what, and the code. Tapping the line opens who
     came and Remove under it. What has been and gone folds under "Earlier",
     because the list is for the week in front of the coach. */
  var ROWS = {};
  function paint(data) {
    body.textContent = "";
    ROWS = {};
    if (data && data.coaches) COACHES.tell(data.coaches);
    var sessions = (data && data.sessions) || [];
    if (data && data.qr === false) {
      body.append(el("p", { class: "err" },
        "QR_SECRET is not set on the site, so codes cannot be signed. See the README."));
    }
    if (!sessions.length) {
      body.append(el("p", { class: "muted small", style: "margin:14px 0 0" },
        "Nothing published yet. Build a session, copy its link, and publish it above."));
      return;
    }
    var now = new Date();
    var isOpen = function (s) { return now >= new Date(s.window_open_at) && now <= new Date(s.window_close_at); };
    var ahead = sessions.filter(function (s) { return isOpen(s) || new Date(s.starts_at) >= now; })
      .sort(function (a, b) { return a.starts_at < b.starts_at ? -1 : 1; });
    var gone = sessions.filter(function (s) { return ahead.indexOf(s) < 0; })
      .sort(function (a, b) { return a.starts_at < b.starts_at ? 1 : -1; });

    var list = el("div", { class: "s-list" });
    if (!ahead.length) list.append(el("p", { class: "muted small", style: "margin:0" }, "Nothing coming up."));
    ahead.forEach(function (s) { list.append(srow(s, isOpen(s))); });
    body.append(list);

    if (gone.length) {
      var earlier = el("div", { class: "s-list" });
      earlier.hidden = true;
      gone.forEach(function (s) { earlier.append(srow(s, false)); });
      var more = el("button", { class: "btn sm s-more", type: "button", onclick: function () {
        earlier.hidden = !earlier.hidden;
        more.textContent = (earlier.hidden ? "Earlier · " : "Hide earlier · ") + gone.length;
      } }, "Earlier · " + gone.length);
      body.append(more, earlier);
    }
  }

  function srow(s, open) {
    var d = new Date(s.starts_at);
    var extra = el("div", { class: "s-extra" });
    var showBtn = el("button", { class: "btn sm primary", onclick: function () { qrScreen(s); } }, "Code");
    var whoBtn = el("button", { class: "btn sm", onclick: function () { roster(s, whoBtn, extra); } }, "Who came");
    var delBtn = el("button", { class: "btn sm", onclick: function () {
      if (!window.confirm("Remove " + s.name + " from the club calendar?")) return;
      delBtn.disabled = true;
      post({ action: "delete", id: s.id }).then(paint)["catch"](function (e) {
        delBtn.disabled = false; extra.append(el("p", { class: "err" }, e.message));
      });
    } }, "Remove");
    extra.append(el("div", { class: "acts" }, whoBtn, delBtn));
    var what = el("div", { class: "s-what", role: "button", tabindex: "0" },
      el("b", { dir: "auto" }, s.name, open ? el("span", { class: "badge" }, "Open now") : null),
      el("span", { dir: "auto" }, [COACHES.name(s.coach_id), s.points + " pts", (s.came || 0) + " came"].filter(Boolean).join(" · ")));
    var line = el("div", { class: "s-row" + (open ? " hot" : "") },
      el("span", { class: "s-at" },
        el("b", {}, isNaN(d) ? s.date : d.toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" })),
        el("span", {}, isNaN(d) ? "" : d.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", hour12: false }))),
      what, showBtn, extra);
    var flip = function () { line.classList.toggle("open"); };
    what.addEventListener("click", flip);
    what.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } });
    line.openWho = function () { line.classList.add("open"); whoBtn.click(); };
    ROWS[s.id] = line;
    return line;
  }

  /* ---- who came ---- */
  function roster(s, btn, into) {
    // Tapped again, shut it again: the list is already on screen and a second
    // copy of it under the first is not a second answer.
    if (btn._box) { btn._box.remove(); btn._box = null; return; }
    btn.disabled = true;
    post({ action: "roster", id: s.id }).then(function (d) {
      var box = el("div", { class: "roster" }, el("h3", {}, "Who came · " + s.name));
      var list = (d.roster || []);
      if (!list.length) box.append(el("p", { class: "muted small", style: "margin:0" }, "Nobody yet."));
      else {
        var ol = el("ol", {});
        list.forEach(function (r) {
          var drop = el("button", { class: "drop", title: "Void this check-in",
            "aria-label": "Void this check-in", onclick: function () {
              if (!window.confirm("Void " + r.name + "’s check-in? The points go back too.")) return;
              drop.disabled = true;
              post({ action: "void", id: r.id }).then(function (d2) {
                // The list redraws with the new count; this session's row
                // opens its roster again so the voided name is still in view.
                paint(d2);
                if (ROWS[s.id]) ROWS[s.id].openWho();
              })["catch"](function (e) { drop.disabled = false; box.append(el("p", { class: "err" }, e.message)); });
            } }, "✕");
          /* This athlete's next scan ends in the feedback box, once
             (routes/checkin.js spends it). Tapped again before then, the
             ask is taken back. */
          var ask = el("button", { class: "btn sm ask", type: "button",
            title: "Their next check-in ends with the feedback box, once" },
            r.ask_feedback ? "Asked ✓" : "Ask for feedback");
          ask.addEventListener("click", function () {
            ask.disabled = true;
            api("/api/admin/members", { action: "ask-feedback", id: r.user_id, ask: !r.ask_feedback })
              .then(function (d) {
                r.ask_feedback = d.ask_feedback;
                ask.textContent = r.ask_feedback ? "Asked ✓" : "Ask for feedback";
              })
              ["catch"](function (e) { box.append(el("p", { class: "err" }, e.message)); })
              .then(function () { ask.disabled = false; });
          });
          ol.append(el("li", { class: r.voided_at ? "void" : "", dir: "auto" },
            r.name, el("span", { class: "muted small" }, " · " + (stamp(r.at) || "")),
            r.voided_at ? null : ask,
            r.voided_at ? null : drop));
        });
        box.append(ol);
      }
      btn._box = box;
      into.append(box);
      box.scrollIntoView({ block: "nearest" });
    })["catch"](function (e) { into.append(el("p", { class: "err" }, e.message)); })
      .then(function () { btn.disabled = false; });
  }

  post({ action: "list" }).then(paint)["catch"](function (e) {
    body.append(el("p", { class: "muted small", style: "margin:14px 0 0" }, e.message));
  });
  return card;
}

/* ---- the feed ----
   Posts are the club's noticeboard: both languages on one row, because the
   group reads in both and a notice that exists in only one is a notice half
   the club misses. Publishing is a date rather than a flag, so "post it now"
   and "post it Sunday morning" are the same button with a different value. */
/* "3 likes · 2 comments · 1 share" — zeros included, so a post nobody has
   touched says so rather than saying nothing. */
function newsCounts(s) {
  s = s || {};
  var one = function (n, word) { n = n || 0; return n + " " + word + (n === 1 ? "" : "s"); };
  return [one(s.likes, "like"), one(s.comments, "comment"), one(s.shares, "share")].join(" · ");
}

function feedCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Club news")));
  /* The editor is shut until a post is being written or edited; the posts
     themselves are one line each, tapped open for their buttons. */
  var editor = el("div", {});
  editor.hidden = true;
  var newBtn = el("button", { class: "btn primary pub-toggle", type: "button", onclick: function () {
    if (!editor.hidden && !editing) return shutNews();
    editing = null; form(); openNews();
  } }, "+ New post");
  var list = el("div", { class: "s-list" });
  card.append(newBtn, editor, list);
  function openNews() {
    editor.hidden = false;
    newBtn.textContent = "Close the editor";
    editor.scrollIntoView({ block: "nearest" });
  }
  function shutNews() {
    editor.hidden = true;
    newBtn.textContent = "+ New post";
  }

  function post(payload) {
    return api("/api/admin/posts", payload);
  }

  var editing = null; // the post being edited, or null for a new one

  function form() {
    editor.textContent = "";
    var titleEn = el("input", { type: "text", maxlength: 140, placeholder: "Race entries close Friday" });
    var titleAr = el("input", { type: "text", maxlength: 140, placeholder: "التسجيل يقفل الجمعة" });
    var bodyEn = el("textarea", { placeholder: "Anything longer. **Bold** works, and lines starting with - become a list." });
    var bodyAr = el("textarea", { placeholder: "النص بالعربية" });
    var pin = el("input", { type: "checkbox" });
    var popup = el("input", { type: "checkbox" });
    var linkUrl = el("input", { type: "text", maxlength: 500, placeholder: "https://…" });
    var linkAr = el("input", { type: "text", maxlength: 500, placeholder: "https://…", dir: "ltr" });
    var when = el("input", { type: "datetime-local" });
    var err = el("p", { class: "err", style: "display:none" });

    // The photo, uploaded the same way an About page one is (shrinkPhoto,
    // action "upload" on this same /api/admin/posts route). Optional — most
    // posts have none — and held as a plain URL until Post/Save writes it.
    var photoUrl = (editing && editing.photo_url) || "";
    var thumb = el("img", { class: "ab-thumb", alt: "" });
    if (photoUrl) thumb.src = photoUrl; else thumb.hidden = true;
    var file = el("input", { type: "file", accept: "image/*" });
    var upLabel = el("label", { class: "btn sm ab-up" }, photoUrl ? "Replace photo" : "Add a photo", file);
    var removeBtn = el("button", { type: "button", class: "btn sm", style: photoUrl ? "" : "display:none" },
      "Remove photo");
    removeBtn.addEventListener("click", function () {
      photoUrl = "";
      thumb.hidden = true;
      thumb.removeAttribute("src");
      removeBtn.style.display = "none";
      upLabel.firstChild.textContent = "Add a photo";
    });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      if (!f) return;
      err.style.display = "none";
      shrinkPhoto(f)
        .then(function (data) { return post({ action: "upload", data: data }); })
        .then(function (d) {
          photoUrl = d.url;
          thumb.src = d.url;
          thumb.hidden = false;
          removeBtn.style.display = "";
          upLabel.firstChild.textContent = "Replace photo";
        })
        ["catch"](function (e) { err.textContent = e.message; err.style.display = ""; })
        .then(function () { file.value = ""; });
    });

    if (editing) {
      titleEn.value = editing.title_en || "";
      titleAr.value = editing.title_ar || "";
      bodyEn.value = editing.body_en || "";
      bodyAr.value = editing.body_ar || "";
      if (editing.pinned) pin.setAttribute("checked", "");
      if (editing.popup) popup.setAttribute("checked", "");
      linkUrl.value = editing.link_url || "";
      linkAr.value = editing.link_url_ar || "";
      if (editing.published_at) {
        // datetime-local wants the coach's own clock, not UTC.
        var d = new Date(editing.published_at);
        when.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      }
    }

    function save(publish) {
      err.style.display = "none";
      var body = {
        action: "save",
        post: {
          id: editing ? editing.id : null,
          title_en: titleEn.value, title_ar: titleAr.value,
          body_en: bodyEn.value, body_ar: bodyAr.value,
          pinned: pin.checked,
          popup: popup.checked,
          link_url: linkUrl.value.trim() || null,
          link_url_ar: linkAr.value.trim() || null,
          photo_url: photoUrl || null
        }
      };
      if (publish === "now") body.post.publish = true;
      else if (publish === "when" && when.value) body.post.publish_at = new Date(when.value).toISOString();
      else if (publish === "down") body.post.publish = false;
      else if (editing && editing.published_at) body.post.publish_at = editing.published_at;

      post(body).then(function (d) { editing = null; form(); shutNews(); paint(d); })
        ["catch"](function (e) {
          err.textContent = e.code === "bad-url" ? "The title link must start with http:// or https://" : e.message;
          err.style.display = "";
        });
    }

    editor.append(el("div", { class: "two" },
      el("div", {}, el("label", {}, "Title (English)"), titleEn,
        el("div", { style: "margin-top:10px" }, el("label", {}, "Body (English)"), bodyEn)),
      el("div", { class: "ar" }, el("label", {}, "Title (العربية)"), titleAr,
        el("div", { style: "margin-top:10px" }, el("label", {}, "Body (العربية)"), bodyAr))));

    editor.append(el("div", { class: "two", style: "margin-top:12px" },
      el("div", {}, el("label", {}, "Title link, English (optional)"), linkUrl),
      el("div", {}, el("label", {}, "Title link, Arabic (optional)"), linkAr)));
    editor.append(el("div", { class: "set-note" },
      "https://… — when set, the post's title in the app is tappable and opens it. Each reader gets their language's link; leave one empty and they get the other."));

    editor.append(el("div", { class: "row", style: "margin-top:12px" },
      el("div", { style: "flex:0 0 auto" },
        el("label", { class: "sw" }, pin, el("span", {}, "Pin to the top"))),
      el("div", { style: "flex:0 0 auto" },
        el("label", { class: "sw" }, popup, el("span", {}, "Pop up once a day"))),
      el("div", {}, el("label", {}, "Post at (optional)"), when)));

    editor.append(el("div", { class: "ab-img", style: "margin-top:12px" },
      thumb,
      el("div", { style: "flex:0 0 auto" }, upLabel),
      el("div", { style: "flex:0 0 auto" }, removeBtn)));

    editor.append(err);
    editor.append(el("div", { class: "row", style: "margin-top:12px" },
      el("div", { style: "flex:0 0 auto" },
        el("button", { class: "btn primary", onclick: function () { save(when.value ? "when" : "now"); } },
          when.value ? "Schedule it" : "Post it now")),
      el("div", { style: "flex:0 0 auto" },
        el("button", { class: "btn", onclick: function () { save("draft"); } }, "Save as a draft")),
      editing ? el("div", { style: "flex:0 0 auto" },
        el("button", { class: "btn", onclick: function () { editing = null; form(); shutNews(); } }, "Cancel")) : null));
  }

  function paint(d) {
    list.textContent = "";
    var posts = (d && d.posts) || [];
    if (!posts.length) {
      list.append(el("p", { class: "muted small", style: "margin:4px 0 0" },
        "Nothing written yet. Whatever you post here shows on the News tab of the app."));
      return;
    }
    var stats = (d && d.stats) || {};
    posts.forEach(function (p) {
      var out = !!p.published_at && new Date(p.published_at) <= new Date();
      var ahead = !!p.published_at && new Date(p.published_at) > new Date();
      var extra = el("div", { class: "s-extra" });
      var what = el("div", { class: "s-what", role: "button", tabindex: "0" },
        el("b", { dir: "auto" }, p.title_en || p.title_ar || "Untitled",
          p.pinned ? el("span", { class: "badge" }, "Pinned") : null,
          p.popup ? el("span", { class: "badge" }, "Pop-up") : null),
        el("span", {}, stamp(p.published_at || p.updated_at) || ""),
        // The same line /tips shows under each article, for a post that is out.
        out ? el("span", { class: "n-stats" }, newsCounts(stats[p.id])) : null);
      var row = el("div", { class: "s-row" + (out ? " live" : "") },
        el("span", { class: "n-state " + (out ? "live" : ahead ? "soon" : "draft") }, out ? "Live" : ahead ? "Scheduled" : "Draft"),
        what, extra);
      var flip = function () { row.classList.toggle("open"); };
      what.addEventListener("click", flip);
      what.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); flip(); } });
      var acts = el("div", { class: "m-acts" },
        el("button", { class: "btn sm", onclick: function () { editing = p; form(); openNews(); } }, "Edit"),
        out ? el("button", { class: "btn sm", onclick: function () {
          post({ action: "save", post: { id: p.id, title_en: p.title_en, title_ar: p.title_ar,
            body_en: p.body_en, body_ar: p.body_ar, pinned: p.pinned, popup: p.popup, link_url: p.link_url, link_url_ar: p.link_url_ar,
            photo_url: p.photo_url, publish: false } })
            .then(paint)["catch"](function (e) { extra.append(el("p", { class: "err" }, e.message)); });
        } }, "Take it down") : null,
        el("button", { class: "btn sm", onclick: function () {
          if (!window.confirm("Delete this post? It cannot be brought back.")) return;
          post({ action: "delete", id: p.id }).then(paint)["catch"](function (e) {
            extra.append(el("p", { class: "err" }, e.message));
          });
        } }, "Delete"));
      extra.append(acts);
      list.append(row);
    });
  }

  form();
  post({ action: "list" }).then(paint)["catch"](function (e) {
    list.append(el("p", { class: "muted small", style: "margin:4px 0 0" }, e.message));
  });
  return card;
}

/* ---- the Who Are We page ----
   /about is one document of sections, drawn by js/about.js from whatever this
   card last saved, or from ABOUT_DEFAULT when nothing has been. The editor
   walks that document rather than knowing each section: a {en, ar} pair is
   two boxes side by side, `image` is a picker, a list grows, shrinks and
   reorders, true/false is a switch. So a field added in js/about.js turns up
   here on its own. */
var ABOUT_NAMES = {
  hero: "Top banner", about: "About us", stats: "Numbers", social: "Social media", goals: "Goals",
  sessions: "Weekly sessions", gallery: "Photo gallery", events: "Our events", partners: "Partner logos", text: "Text block", cta: "Closing banner"
};
var ABOUT_LABELS = {
  men_pct: "Men, % of followers (0 if not known)",
  badge_link: "Badge link (https://…, /page, or #award for the photo below; empty for none)", split_title: "Split heading", num: "Number", href: "Link (/page, https://… or mailto:…)",
  primary: "Filled button", pink: "Pink date", buttons: "Buttons", items: "Items", facts: "Facts", tags: "Tags",
  name: "Name (read out in place of the logo)", map: "Map link (https://…, or leave empty)",
  accounts: "Accounts (added up into one followers number)", count: "Followers", followers_label: "Followers label"
};
var ABOUT_PHOTOS = ["hero", "award", "together", "festival", "race5k", "race10k", "workshop", "sheruns", "kids", "games", "park",
  "partner-joe", "partner-calo", "partner-ghiam", "partner-nike", "partner-echo", "partner-rare",
  "partner-alfaisal", "partner-ministry", "partner-boulevard"];
var ABOUT_LONG = /^(lead|body|text|tagline|caption)$/;

function aboutWords(k) {
  return ABOUT_LABELS[k] || String(k).replace(/_/g, " ").replace(/^./, function (c) { return c.toUpperCase(); });
}

function aboutIsPair(v) {
  return !!v && typeof v === "object" && !Array.isArray(v) && "en" in v && "ar" in v;
}

/* The same shape with nothing in it: what "Add" puts at the end of a list. */
function aboutBlank(v) {
  if (Array.isArray(v)) return [];
  if (v && typeof v === "object") {
    var o = {};
    for (var k in v) o[k] = aboutBlank(v[k]);
    return o;
  }
  return typeof v === "number" ? 0 : typeof v === "boolean" ? false : "";
}

/* The first section of a type, as shipped: what a new one starts from. */
function aboutTemplate(type) {
  var all = ABOUT_DEFAULT.sections.concat(ABOUT_EXTRA);
  for (var i = 0; i < all.length; i++) if (all[i].type === type) return all[i];
  return null;
}

function aboutCard() {
  var card = el("div", { class: "card" }, el("h2", {}, "Who Are We page"));
  var doc = null;
  var opened = []; // sections whose box is open, kept across redraws
  var live = {};   // what the Worker last read by itself (routes/about.js)
  var secs = el("div", {});
  var msg = el("p", { class: "muted small ab-msg" }, "Loading…");
  var addType = el("select", {});
  Object.keys(ABOUT_NAMES).forEach(function (k) { addType.append(el("option", { value: k }, ABOUT_NAMES[k])); });

  function call(payload) { return api("/api/admin/about", payload); }
  function say(text, bad) { msg.textContent = text; msg.className = (bad ? "err" : "muted small") + " ab-msg"; }
  function dirty() { say("Unsaved changes — press Save."); }
  function failed(e) {
    say(e.code === "too-big" ? "Too large to save. Take something out, or use a smaller photo." :
      e.code === "too-many" ? "The photo store is full. Reuse a photo already uploaded." : e.message, true);
  }

  function draw() {
    secs.textContent = "";
    doc.sections.forEach(function (s, i) { secs.append(sectionBox(s, i)); });
  }

  function mover(arr, i, redraw) {
    function swap(j) {
      if (j < 0 || j >= arr.length) return;
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
      dirty(); redraw();
    }
    return el("div", { class: "ab-acts" },
      el("button", { class: "btn sm", type: "button", "aria-label": "Move up", onclick: function () { swap(i - 1); } }, "↑"),
      el("button", { class: "btn sm", type: "button", "aria-label": "Move down", onclick: function () { swap(i + 1); } }, "↓"),
      el("button", { class: "btn sm", type: "button", onclick: function () {
        if (!window.confirm("Remove this? It goes when you save.")) return;
        arr.splice(i, 1); dirty(); redraw();
      } }, "Remove"));
  }

  function sectionBox(s, i) {
    var hiddenTag = el("span", { class: "badge off" }, "Hidden");
    hiddenTag.hidden = s.show !== false;
    var show = el("input", { type: "checkbox" });
    show.checked = s.show !== false;
    show.addEventListener("change", function () { s.show = show.checked; hiddenTag.hidden = show.checked; dirty(); });
    var d = el("details", { class: "ab-sec" },
      el("summary", {}, el("span", {}, ABOUT_NAMES[s.type] || s.type), hiddenTag),
      el("div", { class: "ab-body" },
        el("div", { class: "row" },
          el("div", { style: "flex:1 1 auto" }, el("label", { class: "sw" }, show, el("span", {}, "Show on the page"))),
          el("div", { style: "flex:0 0 auto" }, mover(doc.sections, i, draw))),
        fields(s, s.type)));
    if (opened.indexOf(s) >= 0) d.setAttribute("open", "");
    d.addEventListener("toggle", function () {
      var at = opened.indexOf(s);
      if (d.open && at < 0) opened.push(s);
      if (!d.open && at >= 0) opened.splice(at, 1);
    });
    return d;
  }

  function fields(o, type) {
    var box = el("div", { class: "ab-fields" });
    Object.keys(o).forEach(function (k) {
      if (k === "type" || k === "show") return;
      var v = o[k];
      if (aboutIsPair(v)) box.append(pair(o, k, aboutWords(k)));
      else if (k === "image" || k === "logo") box.append(picker(o, k));
      else if (k === "size") box.append(sizer(o, k));
      else if (k === "auto") box.append(source(o, k));
      else if (k === "icon") box.append(iconPick(o, k));
      else if (Array.isArray(v)) box.append(list(v, k, type));
      else if (typeof v === "boolean") box.append(check(o, k));
      else box.append(plain(o, k));
    });
    return box;
  }

  function pair(o, k, name) {
    var long = ABOUT_LONG.test(k) || String(o[k].en || "").length > 70;
    function input(lang) {
      var n = long ? el("textarea", { rows: "3" }) : el("input", { type: "text" });
      n.value = o[k][lang] || "";
      n.addEventListener("input", function () { o[k][lang] = n.value; dirty(); });
      return n;
    }
    return el("div", { class: "two" },
      el("div", {}, el("label", {}, name + " · English"), input("en")),
      el("div", { class: "ar" }, el("label", {}, name + " · العربية"), input("ar")));
  }

  function plain(o, k) {
    var num = typeof o[k] === "number";
    var n = el("input", { type: num ? "number" : "text" });
    n.value = o[k] == null ? "" : String(o[k]);
    n.addEventListener("input", function () { o[k] = num ? Number(n.value) || 0 : n.value; dirty(); });
    return el("div", {}, el("label", {}, aboutWords(k)), n);
  }

  function check(o, k) {
    var c = el("input", { type: "checkbox" });
    c.checked = !!o[k];
    c.addEventListener("change", function () { o[k] = c.checked; dirty(); });
    return el("label", { class: "sw" }, c, el("span", {}, aboutWords(k)));
  }

  /* Where an account's number comes from: typed here, or read by the Worker
     every six hours. The note says what it last read, so a source that is not
     set up yet shows as that rather than as a mysterious zero. */
  function source(o, k) {
    var s = el("select", {},
      el("option", { value: "" }, "Typed in"),
      el("option", { value: "strava" }, "Strava club members (automatic)"));
    s.value = o[k] || "";
    var note = el("div", { class: "set-note" });
    function tell() {
      var n = o[k] ? live[o[k]] : null;
      note.textContent = !o[k] ? "" : typeof n === "number"
        ? "Now " + n + ", read automatically. The number typed above is used only if it cannot be read."
        : "Not read yet: the typed number shows until it is. Strava needs an admin's or coach's Strava linked in the app.";
    }
    s.addEventListener("change", function () { o[k] = s.value; tell(); dirty(); });
    tell();
    return el("div", {}, el("label", {}, "Updates from"), s, note);
  }

  /* Which logo an account chip wears, and so where it links: the ids of the
     footer's own buttons (SOCIAL in js/brand.js). */
  function iconPick(o, k) {
    var s = el("select", {},
      el("option", { value: "" }, "No logo (shows the name)"),
      el("option", { value: "strava" }, "Strava"),
      el("option", { value: "instagram" }, "Instagram"),
      el("option", { value: "tiktok" }, "TikTok"),
      el("option", { value: "x" }, "X"));
    s.value = o[k] || "";
    s.addEventListener("change", function () { o[k] = s.value; dirty(); });
    return el("div", {}, el("label", {}, "Logo and link"), s);
  }

  function sizer(o, k) {
    var s = el("select", {},
      el("option", { value: "" }, "Normal tile"),
      el("option", { value: "wide" }, "Wide tile (2 × 2)"),
      el("option", { value: "tall" }, "Tall tile (1 × 2)"));
    s.value = o[k] || "";
    s.addEventListener("change", function () { o[k] = s.value; dirty(); });
    return el("div", {}, el("label", {}, "Tile size"), s);
  }

  function list(arr, k, type) {
    var wrap = el("div", { class: "ab-list" });
    function redraw() {
      wrap.textContent = "";
      wrap.append(el("label", {}, aboutWords(k) + " (" + arr.length + ")"));
      arr.forEach(function (item, i) {
        wrap.append(el("div", { class: "ab-item" },
          aboutIsPair(item) ? pair(arr, i, "Line " + (i + 1)) : fields(item, type),
          mover(arr, i, redraw)));
      });
      wrap.append(el("div", {}, el("button", { class: "btn sm", type: "button", onclick: function () {
        var shipped = aboutTemplate(type);
        var like = arr[0] || (shipped && shipped[k] && shipped[k][0]) || { en: "", ar: "" };
        arr.push(aboutBlank(like));
        dirty(); redraw();
      } }, "+ Add")));
    }
    redraw();
    return wrap;
  }

  function picker(o, k) {
    var thumb = el("img", { class: "ab-thumb", alt: "" });
    var sel = el("select", {}, el("option", { value: "" }, "No photo"));
    ABOUT_PHOTOS.forEach(function (p) { sel.append(el("option", { value: "assets/about/" + p + ".webp" }, aboutWords(p))); });
    sel.append(el("option", { value: "assets/logo.png" }, "Team logo"));
    function has(v) {
      for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === v) return true;
      return false;
    }
    function put(v) {
      if (v && !has(v)) sel.append(el("option", { value: v }, "Uploaded photo"));
      sel.value = v;
      o[k] = v;
      // An empty src would fetch this page again as an image.
      if (v) thumb.src = v; else thumb.removeAttribute("src");
      thumb.hidden = !v;
    }
    put(o[k] || "");
    sel.addEventListener("change", function () { put(sel.value); dirty(); });

    var file = el("input", { type: "file", accept: "image/*" });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      if (!f) return;
      say("Uploading the photo…");
      shrinkPhoto(f)
        .then(function (data) { return call({ action: "upload", data: data }); })
        .then(function (d) { put(d.url); say("Photo uploaded — press Save to put it on the page."); })
        ["catch"](failed)
        .then(function () { file.value = ""; });
    });
    return el("div", { class: "ab-img" }, thumb,
      el("div", {}, el("label", {}, k === "logo" ? "Logo" : "Photo"), sel),
      el("div", { style: "flex:0 0 auto" }, el("label", { class: "btn sm ab-up" }, "Upload a photo", file)));
  }

  function save() {
    say("Saving…");
    call({ action: "save", doc: doc })
      .then(function () { say("Saved. /about shows it within a minute."); })["catch"](failed);
  }

  function reset() {
    if (!window.confirm("Put the page back the way it was first written? Every edit here is thrown away.")) return;
    call({ action: "reset" }).then(function () {
      doc = JSON.parse(JSON.stringify(ABOUT_DEFAULT));
      opened = [];
      draw();
      say("Back to the original.");
    })["catch"](failed);
  }

  function add() {
    var s = JSON.parse(JSON.stringify(aboutTemplate(addType.value)));
    s.show = true;
    doc.sections.push(s);
    opened.push(s);
    draw();
    dirty();
    secs.lastChild.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  /* The editor is a page in itself, so the card opens on two buttons -- see
     the page, or edit it -- and the sections only come out when asked. */
  var editorBox = el("div", {});
  editorBox.hidden = true;
  var editBtn = el("button", { class: "btn primary", type: "button", onclick: function () {
    editorBox.hidden = !editorBox.hidden;
    editBtn.textContent = editorBox.hidden ? "Edit the page" : "Close the editor";
  } }, "Edit the page");
  card.append(
    el("p", { class: "muted small", style: "margin-top:0" }, "What visitors see at /about."),
    el("div", { class: "m-acts" }, editBtn, el("a", { class: "btn", href: "/about", target: "_blank", rel: "noopener" }, "Open the page")),
    editorBox);
  editorBox.append(
    el("p", { class: "muted small", style: "margin-top:12px" },
      "Open a section to change its words (both languages), photos and lists; " +
      "the arrows reorder, the switch hides a section without losing it. Nothing changes on the page until you save."),
    el("div", { class: "ab-tools" },
      el("div", { class: "row" },
        el("div", { style: "flex:0 0 auto" }, el("button", { class: "btn primary", type: "button", onclick: save }, "Save")),
        el("div", { style: "flex:0 0 auto" }, el("a", { class: "btn", href: "/about", target: "_blank", rel: "noopener" }, "Open the page")),
        el("div", { style: "flex:0 0 auto" }, el("button", { class: "btn", type: "button", onclick: reset }, "Back to the original"))),
      msg),
    secs,
    el("div", { class: "row", style: "margin-top:14px" },
      el("div", {}, el("label", {}, "Add a section"), addType),
      el("div", { style: "flex:0 0 auto" }, el("button", { class: "btn", type: "button", onclick: add }, "+ Add section"))));

  call({}).then(function (d) {
    live = d.live || {};
    doc = d.doc && Array.isArray(d.doc.sections) ? aboutCarry(d.doc) : JSON.parse(JSON.stringify(ABOUT_DEFAULT));
    draw();
    say(d.doc ? "" : "This is the original page; nothing has been saved from here yet.");
  })["catch"](failed);
  return card;
}

/* ---- the switches ----
   Everything here changes what the site does without a deploy, so each one
   says what it means rather than just what it is called. */
var SETTINGS_FIELDS = [
  { group: "points", key: "points_per_checkin", label: "Points per check-in", type: "number", note: "The default when publishing a session." },
  { group: "points", key: "streak_every", label: "Streak bonus every", type: "number", note: "Sessions in a row before a bonus lands. 0 turns bonuses off." },
  { group: "points", key: "streak_bonus", label: "…and the bonus is", type: "number", note: "Extra points on top of the check-in." },
  { group: "points", key: "window_before_min", label: "Check-in opens", type: "number", note: "Minutes before the session starts." },
  { group: "points", key: "window_after_min", label: "…and closes", type: "number", note: "Minutes after it starts." },
  { group: "club", key: "club_name", label: "Club name", type: "text", note: "" },
  { group: "club", key: "currency", label: "Currency", type: "text", note: "Stripe's code: usd, egp, aed, gbp, eur. Change it before anything is sold." },
  { group: "news", key: "announcement_en", label: "Announcement (English)", type: "text", full: true, note: "A line across the top of the app. Empty means none." },
  { group: "news", key: "announcement_ar", label: "Announcement (العربية)", type: "text", full: true, note: "" },
  { group: "news", key: "announcement_url", label: "Announcement link (optional)", type: "text", full: true, note: "https://… — when set, the announcement is tappable and opens this. Empty means plain text." }
];

function settingsCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Settings")));
  var grid = el("div", { class: "setgrid" });
  var err = el("p", { class: "err", style: "display:none" });
  var saved = el("span", { class: "muted small" });
  var inputs = {};
  card.append(grid, err);

  /* The four switches first -- they change what athletes can do this
     minute -- then the numbers and words under three small headings. A
     switch saves the moment it is flipped; the boxes wait for Save. */
  var GROUPS = [["news", "Announcement"], ["points", "Check-in and points"], ["club", "The club"]];
  function paint(s) {
    grid.textContent = "";
    inputs = {};
    var switches = el("div", { class: "full set-switches" });
    grid.append(el("h3", { class: "full set-h" }, "Switches"), switches);
    GROUPS.forEach(function (g) {
      grid.append(el("h3", { class: "full set-h" }, g[1]));
      SETTINGS_FIELDS.filter(function (f) { return f.group === g[0]; }).forEach(function (f) {
        var input = el("input", f.type === "number"
          ? { type: "number", min: "0", max: "100000", step: "1" }
          : { type: "text", maxlength: 500 });
        if (f.key === "announcement_ar") input.setAttribute("dir", "rtl");
        input.value = s[f.key] == null ? "" : String(s[f.key]);
        inputs[f.key] = input;
        grid.append(el("div", { class: f.full ? "full" : "" },
          el("label", {}, f.label), input,
          f.note ? el("div", { class: "set-note" }, f.note) : null));
      });
    });
    function sw(box, title, note) {
      box.setAttribute("role", "switch");
      switches.append(el("label", { class: "tgl" }, el("span", {}, el("b", {}, title), el("span", { class: "muted small" }, note)), box));
    }

    // The two that change what athletes can do get their own row, away from
    // the numbers, because they are switches and not settings you tune.
    var signups = el("input", { type: "checkbox" });
    if (s.signups_open) signups.setAttribute("checked", "");
    signups.addEventListener("change", function () { save({ signups_open: signups.checked }); });

    var maint = el("input", { type: "checkbox" });
    if (s.maintenance) maint.setAttribute("checked", "");
    maint.addEventListener("change", function () {
      if (maint.checked && !window.confirm(
        "Athletes will see 'back shortly' instead of the week, the news and their points.\n\n" +
        "You keep working, and everyone can still log in and out. Turn it on?")) {
        maint.checked = false;
        return;
      }
      save({ maintenance: maint.checked });
    });

    sw(signups, "Signups open", s.signups_open ? "Anyone with the link can join." : "Closed — the join form says to ask the coach.");
    var shop = el("input", { type: "checkbox" });
    if (s.store_open) shop.setAttribute("checked", "");
    shop.addEventListener("change", function () { save({ store_open: shop.checked }); });
    sw(shop, "Shop open", s.store_open ? "Members see the Shop tab." : "Closed — the Shop tab is hidden.");

    sw(maint, "Maintenance mode", s.maintenance ? "Athletes are being held out right now." : "Off — the club app is open.");

    // Off by default: turning it on is what starts asking a coach's phone
    // where it is before it shows the code, so it wants its own switch
    // rather than riding along with anything else.
    var loc = el("input", { type: "checkbox" });
    if (s.checkin_location_required) loc.setAttribute("checked", "");
    loc.addEventListener("change", function () { save({ checkin_location_required: loc.checked }); });
    sw(loc, "Require location for the code", s.checkin_location_required
      ? "A coach must be within 300 m of the meeting point to show the code."
      : "Off — the code shows anywhere. Needs the slot's map pin to be a dropped location, not a place name.");

    grid.append(el("div", { class: "full" },
      el("div", { class: "row" },
        el("div", { style: "flex:0 0 auto" },
          el("button", { class: "btn primary", onclick: function () {
            var set = {};
            SETTINGS_FIELDS.forEach(function (f) {
              set[f.key] = f.type === "number" ? Number(inputs[f.key].value) : inputs[f.key].value;
            });
            save(set);
          } }, "Save")),
        el("div", {}, saved))));
  }

  function save(set) {
    err.style.display = "none";
    api("/api/admin/settings", { set: set }).then(function (d) {
      paint(d.settings);
      saved.textContent = "Saved.";
      setTimeout(function () { saved.textContent = ""; }, 2500);
    })["catch"](function (e) {
      err.textContent = e.code === "bad-url" ? "The announcement link must start with http:// or https://" : e.message;
      err.style.display = "";
    });
  }

  api("/api/admin/settings", {}).then(function (d) { paint(d.settings); })
    ["catch"](function (e) { card.append(el("p", { class: "muted small" }, e.message)); });
  return card;
}

/* ---- the app's look ----
   One colour and two images, stored as settings and written into every
   athlete page by the Worker (_worker.js/lib/theme.js) before it paints.
   Empty means the club's own purple and logo. */
function themeCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Theme")),
    el("p", { class: "muted small", style: "margin:6px 0 12px" },
      "The app's colour, its logo and the intro shown while it opens. Athletes see a change on their next visit."));
  var body = el("div", { class: "stack" });
  var err = el("p", { class: "err", style: "display:none" });
  card.append(body, err);

  function save(set) {
    err.style.display = "none";
    return api("/api/admin/settings", { set: set }).then(function (d) { paint(d.settings); })
      ["catch"](function (e) { err.textContent = e.message; err.style.display = ""; });
  }

  function image(key, label, fallback, s) {
    var thumb = el("img", { class: "ab-thumb", alt: "", src: s[key] || fallback,
      style: "max-height:64px;background:#222;padding:6px;border-radius:10px" });
    var file = el("input", { type: "file", accept: "image/*" });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      if (!f) return;
      shrinkPhoto(f, true)
        .then(function (data) { return api("/api/admin/settings", { action: "upload", data: data }); })
        .then(function (d) { var set = {}; set[key] = d.url; return save(set); })
        ["catch"](function (e) { err.textContent = e.message; err.style.display = ""; });
    });
    var reset = s[key] ? el("button", { class: "btn sm", onclick: function () {
      var set = {}; set[key] = ""; save(set);
    } }, "Use the club's own") : null;
    return el("div", {}, el("label", {}, label),
      el("div", { class: "row", style: "flex-wrap:wrap" }, thumb,
        el("label", { class: "btn sm ab-up" }, "Upload", file), reset));
  }

  function paint(s) {
    body.textContent = "";
    /* A row of swatches to tap, the picker for anything else, and a button
       in the colour so the choice is seen before athletes see it. */
    var now = (s.theme_color || "#8851f4").toLowerCase();
    var SWATCHES = ["#8851f4", "#e8669f", "#2f80ed", "#0f9d58", "#f2994a", "#14121c"];
    var preview = el("span", { class: "th-preview", style: "background:" + now }, "Check in");
    var colour = el("input", { type: "color", value: now, class: "th-pick", title: "Any colour" });
    colour.addEventListener("input", function () { preview.style.background = colour.value; });
    colour.addEventListener("change", function () { save({ theme_color: colour.value }); });
    var swatches = el("div", { class: "th-swatches" });
    SWATCHES.forEach(function (hex) {
      swatches.append(el("button", { type: "button", class: "th-sw", style: "background:" + hex, title: hex,
        "aria-label": hex, "aria-pressed": hex === now ? "true" : "false",
        onclick: function () { save({ theme_color: hex === "#8851f4" ? "" : hex }); } }));
    });
    swatches.append(colour);
    body.append(el("div", {}, el("label", {}, "Colour"), swatches,
      el("div", { class: "row", style: "margin-top:10px;align-items:center" }, preview,
        el("span", { class: "muted small" }, s.theme_color ? "The club's colour: " + s.theme_color : "The club's own purple"))));
    body.append(image("logo_url", "App logo", "assets/logo.png", s));
    body.append(image("intro_url", "Intro logo", "assets/logo.png", s));
    var sw = el("input", { type: "checkbox" });
    if (s.intro_swoosh !== false) sw.setAttribute("checked", "");
    sw.addEventListener("change", function () { save({ intro_swoosh: sw.checked }); });
    body.append(el("label", { class: "row" }, sw, " Show the swoosh beside the logo on the intro"));
    body.append(nextGifs(s));
  }

  /* An animated GIF or WebP behind Home's Next Up card for each of the
     standing sessions, shown when that session is the one Next Up shows. Not
     shrunk on the way up the way a photo is (that would keep one frame), so
     the 10 MB cap (lib/photos.js, CLIP) is said and
     checked here before the upload rather than after it. The whole map is
     saved each time; the slots are read once, as the card redraws on save. */
  var GIF_MAX = 10 * 1024 * 1024;
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var slots = null;
  function nextGifs(s) {
    var box = el("div", {}, el("label", {}, "Next Up animations (one per weekly session, behind the Next Up card on Home; animated GIF or WebP, up to 10 MB)"));
    var list = el("div", { class: "stack" }, el("span", { class: "muted small" }, "Loading the sessions…"));
    box.append(list);
    (slots ? Promise.resolve(slots) : api("/api/admin/schedule", { action: "list" }).then(function (d) {
      slots = (d.schedule || []).filter(function (e) { return e.active; })
        .sort(function (a, b) { return a.weekday - b.weekday || String(a.at).localeCompare(String(b.at)); });
      return slots;
    })).then(function (rows) {
      list.textContent = "";
      if (!rows.length) list.append(el("span", { class: "muted small" }, "No weekly sessions yet."));
      rows.forEach(function (row) { list.append(slotGif(row, s.nextup_gifs || {})); });
    })["catch"](function (e) { list.textContent = e.message; });
    return box;
  }

  function slotGif(row, clips) {
    function put(url) {
      var next = Object.assign({}, clips);
      if (url) next[row.id] = url; else delete next[row.id];
      return save({ nextup_gifs: next });
    }
    var file = el("input", { type: "file", accept: "image/gif,image/webp" });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      if (!f) return;
      err.style.display = "none";
      if (!/^image\/(gif|webp)$/.test(f.type)) {
        err.textContent = "Use an animated GIF or WebP. A video can be turned into one at ezgif.com (Video to GIF).";
        err.style.display = "";
        return;
      }
      if (f.size > GIF_MAX) {
        err.textContent = "That file is " + (f.size / 1048576).toFixed(1) + " MB; the limit is 10 MB. A few seconds at about 480 pixels wide is plenty.";
        err.style.display = "";
        return;
      }
      // The file itself, not base64 in JSON: decoding megabytes of that runs
      // the Worker out of CPU (lib/photos.js, storeClip).
      var headers = { "content-type": f.type };
      if (password) headers["x-club-password"] = password;
      fetch("/api/admin/settings", { method: "POST", credentials: "same-origin", headers: headers, body: f })
        .then(function (res) {
          return res.json()["catch"](function () { return {}; }).then(function (d) {
            if (!res.ok) throw new Error(d.error === "too-big" ? "That file is over 10 MB."
              : d.error === "bad-clip" ? "That file is not an animated GIF or WebP."
              : "The upload failed (" + (d.error || res.status) + "). Try again.");
            return put(d.url);
          });
        })
        ["catch"](function (e) { err.textContent = e.message; err.style.display = ""; });
    });
    var url = clips[row.id];
    var shown = url
      ? el("img", { src: url, alt: "",
          style: "max-height:72px;max-width:128px;border-radius:10px;background:#222" })
      : el("span", { class: "muted small", style: "min-width:128px" }, "None");
    var off = url ? el("button", { class: "btn sm", onclick: function () { put(""); } }, "Remove") : null;
    return el("div", { class: "row", style: "flex-wrap:wrap;align-items:center" },
      el("div", { style: "min-width:220px" }, el("b", {}, DAYS[row.weekday] + " " + row.at),
        el("div", { class: "muted small" }, row.title_en || "", row.place_en ? " · " + row.place_en : "")),
      shown, el("label", { class: "btn sm ab-up" }, url ? "Replace" : "Upload", file), off);
  }

  api("/api/admin/settings", {}).then(function (d) { paint(d.settings); })
    ["catch"](function (e) { card.append(el("p", { class: "muted small" }, e.message)); });
  return card;
}

/* ---- missed check-ins ----
   A coach or leader asks, from a session's "Who came" on /coach, for an
   athlete who was there and could not scan. Only an admin decides; a yes is a
   real check-in with the session's points (_worker.js/routes/requests.js). */
function requestsCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Missed check-ins")));
  var body = el("div", {});
  card.append(body);

  /* One ask as a small card: who, where, who asked, and why in their words,
     with the two answers big enough to tap at a glance. */
  function line(r, buttons) {
    return el("div", { class: "req" },
      el("div", { class: "req-head" },
        el("span", { class: "req-ini", "aria-hidden": "true" }, (String(r.athlete || "?").trim()[0] || "?").toUpperCase()),
        el("div", {},
          el("b", { dir: "auto" }, r.athlete),
          el("span", { class: "muted small", dir: "auto" }, r.session_name + " · " + r.session_date +
            " · asked by " + (r.asked_by_name || "a coach")))),
      el("p", { class: "req-why", dir: "auto" }, r.reason),
      buttons);
  }

  function decide(r, action, btn) {
    btn.disabled = true;
    api("/api/admin/point-requests", { action: action, id: r.id }).then(paint)
      ["catch"](function (e) { btn.disabled = false; body.append(el("p", { class: "err" }, e.message)); });
  }

  function paint(d) {
    body.textContent = "";
    var pending = d.pending || [];
    needs("missed", pending.length, card);
    if (!pending.length) body.append(el("p", { class: "muted small", style: "margin:10px 0 0" }, "Nothing waiting."));
    pending.forEach(function (r) {
      var yes = el("button", { class: "btn primary", onclick: function () { decide(r, "approve", yes); } }, "✓ Approve");
      var no = el("button", { class: "btn", onclick: function () { decide(r, "reject", no); } }, "✕ Reject");
      body.append(line(r, el("div", { class: "req-acts" }, yes, no)));
    });
    // What was already decided, one line each and folded away: it is a
    // record to look back at, not something waiting on anybody.
    var done = d.decided || [];
    if (done.length) {
      var past = el("div", { class: "req-past" });
      past.hidden = true;
      done.forEach(function (r) {
        past.append(el("div", { class: "req-line" },
          el("span", { dir: "auto" }, r.athlete + " · " + r.session_name),
          el("span", { class: "badge" + (r.status === "approved" ? " yes" : " no") }, r.status === "approved" ? "Approved" : "Rejected")));
      });
      var toggle = el("button", { class: "btn sm s-more", type: "button", onclick: function () {
        past.hidden = !past.hidden;
        toggle.textContent = (past.hidden ? "Lately decided · " : "Hide decided · ") + done.length;
      } }, "Lately decided · " + done.length);
      body.append(toggle, past);
    }
  }

  api("/api/admin/point-requests", {}).then(paint)["catch"](function (e) {
    body.append(el("p", { class: "muted small" }, e.code === "no-table"
      ? "Not set up yet — migration 0033 has not been applied to the database." : e.message));
  });
  return card;
}

/* ---- taking the club's data with you ----
   A coach should never be locked into this site. The Worker answers with the
   file itself, so this hands the blob to the browser rather than building a
   csv here -- one place decides what a row looks like. */
/* Misk City Track's entry QR: the picture Misk sends each week, which
   athletes down for the Monday session can open only at the gate
   (routes/misk.js) — and the names and plates coming next, which is the list
   the gate wants. A new upload replaces last week's. */
function miskCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Misk entry QR")),
    el("p", { class: "muted small", style: "margin:6px 0 12px" },
      "Upload the picture Misk sends each week. Athletes down for the Misk session see it only on the night, within 300 m of the gate."));
  var body = el("div", { class: "stack" });
  var err = el("p", { class: "err", style: "display:none" });
  card.append(body, err);

  function fail(e) { err.textContent = e.message; err.style.display = ""; }
  function send(payload) {
    err.style.display = "none";
    return api("/api/admin/misk", payload).then(paint)["catch"](fail);
  }

  function paint(d) {
    body.textContent = "";
    var file = el("input", { type: "file", accept: "image/*" });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      if (!f) return;
      shrinkPhoto(f).then(function (data) { return send({ action: "upload", data: data }); })["catch"](fail);
    });
    var row = el("div", { class: "row", style: "flex-wrap:wrap;align-items:center" },
      el("label", { class: "btn sm ab-up" }, d.img ? "Replace" : "Upload", file));
    if (d.img) {
      row.append(el("button", { class: "btn sm", onclick: function () {
        if (confirm("Take this week's entry QR down?")) send({ action: "remove" });
      } }, "Remove"));
      body.append(el("img", { src: d.img, alt: "Misk entry QR",
        style: "max-width:220px;background:#fff;padding:8px;border-radius:10px" }),
        el("p", { class: "muted small" }, "Uploaded " + new Date(d.at).toLocaleString()));
    } else {
      body.append(el("p", { class: "muted small" }, "Nothing uploaded — athletes at the gate are told to ask a coach."));
    }
    body.append(row);

    var coming = d.coming || [];
    if (!coming.length) { body.append(el("p", { class: "muted small" }, "Nobody down for the next Misk session yet.")); return; }
    var cars = coming.filter(function (c) { return c.plate; }).length;
    body.append(el("h3", { style: "margin:14px 0 4px" },
      "Coming " + coming[0].date + " · " + coming.length + (coming.length === 1 ? " person · " : " people · ") + cars + (cars === 1 ? " car" : " cars")));
    var list = el("div", { class: "stack", style: "gap:4px" });
    coming.forEach(function (c) {
      list.append(el("div", { class: "req-line" },
        el("span", { dir: "auto" }, c.name),
        el("b", { dir: "auto" }, c.plate || "—")));
    });
    body.append(list);
  }

  api("/api/admin/misk", {}).then(paint)["catch"](fail);
  return card;
}

function exportCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Take it with you")));
  var err = el("p", { class: "err", style: "display:none" });

  function grab(what, btn) {
    err.style.display = "none";
    btn.disabled = true;
    var body = { what: what };
    if (password) body.password = password;
    fetch("/api/admin/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body)
    }).then(function (res) {
      if (!res.ok) throw new Error("The server answered " + res.status + ".");
      var name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "");
      return res.blob().then(function (blob) {
        var url = URL.createObjectURL(blob);
        var a = el("a", { href: url, download: name ? name[1] : what + ".csv" });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      });
    })["catch"](function (e) {
      err.textContent = e.message;
      err.style.display = "";
    }).then(function () { btn.disabled = false; });
  }

  var row = el("div", { class: "row", style: "margin-top:12px" });
  [["members", "Members"], ["points", "Points ledger"], ["checkins", "Check-ins"]].forEach(function (pair) {
    var b = el("button", { class: "btn", onclick: function () { grab(pair[0], b); } }, pair[1] + " (.csv)");
    row.append(el("div", { style: "flex:0 0 auto" }, b));
  });
  // The last twelve club weeks, Sunday first, last week picked: the report
  // is almost always about the week that has just finished.
  var week = el("select", { class: "input", "aria-label": "Week", style: "width:auto" });
  var today = new Date(Date.now() + 3 * 3600000); // Riyadh's date, whatever the laptop's zone
  var sunday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - today.getUTCDay()));
  for (var i = 0; i < 12; i++) {
    var a = new Date(sunday.getTime() - i * 7 * 86400000), z = new Date(a.getTime() + 6 * 86400000);
    var short = function (d) { return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }); };
    var o = el("option", { value: a.toISOString().slice(0, 10) },
      (i === 0 ? "This week · " : i === 1 ? "Last week · " : "") + short(a) + " – " + short(z));
    if (i === 1) o.selected = true;
    week.append(o);
  }
  var reportRow = el("div", { class: "row", style: "margin-top:12px;align-items:center" },
    el("div", { style: "flex:0 0 auto" }, week));
  [["en", "English PDF"], ["ar", "PDF عربي"]].forEach(function (pair) {
    var b = el("button", { class: "btn", onclick: function () { weeklyReport(pair[0], week.value, b, err); } }, pair[1]);
    reportRow.append(el("div", { style: "flex:0 0 auto" }, b));
  });

  card.append(el("p", { class: "muted small", style: "margin:10px 0 0" },
    "Opens in Excel, Numbers or Sheets. Names and emails are in here, so treat the files as you would the club's phone list."),
    row,
    el("p", { class: "muted small", style: "margin:16px 0 0" },
      "Weekly report: each session's signups and check-ins, and the last 8 weeks as a chart. Choose Save as PDF in the print box."),
    reportRow, err);
  return card;
}

/* The weekly report in its own window, laid out for paper, then the browser's
   print box — which is what makes the PDF. The window is opened before the
   fetch because a pop-up opened after one is blocked. Strings come straight
   from the chosen language's table: /admin itself stays English. The club's
   colour and logo come with the data, from the Theme card. */
function weeklyReport(lang, date, btn, err) {
  err.style.display = "none";
  var w = window.open("", "_blank");
  if (!w) {
    err.textContent = "The browser blocked the report window. Allow pop-ups for this site and try again.";
    err.style.display = "";
    return;
  }
  btn.disabled = true;
  var S = STRINGS[lang];
  var rtl = S.dir === "rtl";
  function tr(key, vars) {
    return S[key].replace(/\{(\w+)\}/g, function (m, k) { return vars[k]; });
  }
  var locale = lang === "ar" ? "ar" : "en-GB";
  function day(iso, opts) { return new Date(iso + "T00:00:00").toLocaleDateString(locale, opts); }

  api("/api/admin/export", { what: "report", date: date }).then(function (r) {
    var doc = w.document;
    var c = r.brand.color || "#8851F4";
    doc.documentElement.setAttribute("lang", lang);
    doc.documentElement.setAttribute("dir", S.dir);
    doc.title = "WE RUN — " + S.rpTitle + " " + r.from;
    // The site's own Teko and Cairo; absolute, because the window is about:blank.
    var fonts = el("link", { rel: "stylesheet", href: location.origin + "/assets/fonts.css" });
    var fontsIn = new Promise(function (ok) { fonts.onload = fonts.onerror = ok; });
    var style = doc.createElement("style");
    style.textContent =
      ":root{--brand:" + c + ";--soft:color-mix(in srgb," + c + " 12%,#fff);--display:" +
      (rtl ? "'Cairo'" : "'Teko'") + ",sans-serif;--body:" + (rtl ? "'Cairo'," : "") + "system-ui,'Segoe UI',sans-serif}" +
      "*{-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
      "body{font:13px/1.45 var(--body);margin:24px;color:#14121c}" +
      "header{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:3px solid var(--brand);padding-bottom:10px;margin-bottom:14px}" +
      "h1{margin:0;font:600 " + (rtl ? "24px" : "34px") + "/1.05 var(--display);text-transform:uppercase;color:var(--brand)}" +
      "h2{margin:22px 0 6px;font:600 " + (rtl ? "17px" : "22px") + "/1.1 var(--display);text-transform:uppercase}" +
      "header p{margin:4px 0 0;color:#6a6580}header img{height:64px}" +
      "table{width:100%;border-collapse:collapse}th,td{padding:5px 8px;line-height:1.25;border-bottom:1px solid #e6e3ef;text-align:start}" +
      "th{background:var(--soft);font-weight:700}.n{text-align:center;width:80px}.off{color:#999;text-decoration:line-through}" +
      "tfoot td{font-weight:700;border-top:2px solid var(--brand);border-bottom:0}" +
      ".key{display:flex;gap:24px;color:#6a6580;margin-bottom:8px;font-size:15px}.key b{color:#14121c;font-size:18px}.key i{display:inline-block;width:12px;height:12px;border-radius:2px;margin-inline-end:6px;background:var(--brand)}" +
      ".key .soft i{opacity:.35}svg{width:100%;height:auto;display:block}.trend{break-inside:avoid}" +
      "footer{position:fixed;bottom:0;inset-inline-start:24px;color:#6a6580;font-size:10px;max-width:75%}" +
      "@page{margin:10mm 0}@media print{body{margin:0 24px 36px}}";
    doc.head.append(fonts, style);

    var tbody = el("tbody", {});
    var signed = 0, came = 0;
    r.days.forEach(function (d) {
      d.items.forEach(function (it) {
        signed += it.signed_up;
        came += it.checked_in;
        tbody.append(el("tr", { class: it.cancelled ? "off" : "" },
          el("td", {}, day(d.date, { weekday: "long", day: "numeric", month: "short" })),
          el("td", {}, it.at || ""),
          el("td", {}, (lang === "ar" ? it.title_ar || it.title_en : it.title_en) +
            (it.cancelled ? " (" + S.rpCancelled + ")" : "")),
          el("td", {}, lang === "ar" ? it.place_ar || it.place_en : it.place_en),
          el("td", { class: "n" }, String(it.signed_up)),
          el("td", { class: "n" }, String(it.checked_in))));
      });
    });
    var logo = el("img", { src: r.brand.logo ? location.origin + r.brand.logo : location.origin + "/assets/logo.png", alt: "WE RUN" });
    var long = { day: "numeric", month: "long", year: "numeric" };
    doc.body.append(
      el("header", {},
        el("div", {},
          el("h1", {}, S.rpTitle),
          el("p", {}, tr("rpWeek", { from: day(r.from, long), to: day(r.to, long) }))),
        logo),
      tbody.children.length
        ? el("table", {},
            el("thead", {}, el("tr", {},
              el("th", {}, S.rpDay), el("th", {}, S.rpTime), el("th", {}, S.rpSession), el("th", {}, S.rpPlace),
              el("th", { class: "n" }, S.rpSignedUp), el("th", { class: "n" }, S.rpCheckedIn))),
            tbody,
            el("tfoot", {}, el("tr", {},
              el("td", { colspan: "4" }, S.rpTotal),
              el("td", { class: "n" }, String(signed)), el("td", { class: "n" }, String(came)))))
        : el("p", {}, S.rpNone),
      // One block, so a long week moves the chart whole to the next page rather than splitting it.
      el("div", { class: "trend" },
      el("h2", {}, S.rpTrend),
      // The eight weeks added up, beside the colour each stands for.
      el("div", { class: "key" },
        el("span", { class: "soft" }, el("i", {}), S.rpSignedUp + ": ",
          el("b", {}, String(r.weeks.reduce(function (t, k) { return t + k.signed_up; }, 0)))),
        el("span", {}, el("i", {}), S.rpCheckedIn + ": ",
          el("b", {}, String(r.weeks.reduce(function (t, k) { return t + k.checked_in; }, 0))))),
      trendChart(doc, r.weeks, rtl, function (iso) { return day(iso, { day: "numeric", month: "short" }); })),
      el("footer", {}, tr("rpSource", { date: new Date().toLocaleDateString(locale, long) })));

    // Print once the fonts and the logo are in, or the PDF catches the fallbacks.
    return Promise.all([fontsIn, logo.decode()["catch"](function () {})]).then(function () {
      return doc.fonts.ready;
    }).then(function () {
      w.focus();
      w.print();
    });
  })["catch"](function (e) {
    w.close();
    err.textContent = e.message;
    err.style.display = "";
  }).then(function () { btn.disabled = false; });
}

/* Eight weeks as paired bars, signed up (pale) beside checked in, the number
   over each bar and the week's Sunday under it. Plain SVG, no chart library.
   Right to left in Arabic, so the newest week sits where the reader starts. */
function trendChart(doc, weeks, rtl, label) {
  var NS = "http://www.w3.org/2000/svg";
  function s(tag, attrs, text) {
    var n = doc.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  }
  var W = 700, H = 320, top = 24, base = 286, slot = W / weeks.length, bw = slot * 0.36;
  var max = Math.max.apply(null, weeks.map(function (k) { return Math.max(k.signed_up, k.checked_in); }).concat([1]));
  var svg = s("svg", { viewBox: "0 0 " + W + " " + H, role: "img" });
  svg.append(s("line", { x1: 0, x2: W, y1: base, y2: base, stroke: "#e6e3ef" }));
  weeks.forEach(function (k, i) {
    var mid = (rtl ? weeks.length - 1 - i : i) * slot + slot / 2;
    var last = i === weeks.length - 1;
    [[k.signed_up, ".35", -1], [k.checked_in, "1", 0]].forEach(function (b) {
      var h = (b[0] / max) * (base - top - 8);
      var x = mid + (rtl ? -b[2] - 1 : b[2]) * bw;
      svg.append(s("rect", { x: x, y: base - h, width: bw - 2, height: h, rx: 2, fill: "var(--brand)", "fill-opacity": b[1] }));
      svg.append(s("text", { x: x + bw / 2 - 1, y: base - h - 4, "text-anchor": "middle", "font-size": 14, "font-weight": 700, fill: "#14121c" }, String(b[0])));
    });
    svg.append(s("text", { x: mid, y: base + 24, "text-anchor": "middle", "font-size": 14,
      "font-weight": last ? 700 : 400, fill: last ? "var(--brand)" : "#6a6580" }, label(k.from)));
  });
  return svg;
}

/* ---- the shop ----
   Prices are held in the currency's smallest unit, the way Stripe counts, so
   the form asks for whole money and converts. The coach never sees a card
   number and neither does this site: paying happens on Stripe's page, and
   the order only becomes real when their signed webhook says so. */
/* Minor units, the way Stripe counts, as money in that currency. */
function money(minor, cur) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: cur.toUpperCase() }).format(minor / 100);
  } catch (e) { return (minor / 100).toFixed(2) + " " + cur.toUpperCase(); }
}

function shopCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Shop")));
  var editor = el("div", {});
  var list = el("div", {});
  card.append(editor, list);

  var editing = null;
  var currency = "usd";

  function form() {
    editor.textContent = "";
    var nameEn = el("input", { type: "text", maxlength: 80, placeholder: "Club tee" });
    var nameAr = el("input", { type: "text", maxlength: 80, placeholder: "تي شيرت النادي" });
    var descEn = el("input", { type: "text", maxlength: 600, placeholder: "Purple, of course." });
    var descAr = el("input", { type: "text", maxlength: 600, placeholder: "بنفسجي، طبعاً." });
    var price = el("input", { type: "number", min: "0.01", step: "0.01", placeholder: "250.00" });
    var options = el("input", { type: "text", maxlength: 120, placeholder: "S,M,L,XL" });
    var stock = el("input", { type: "number", min: "0", step: "1", placeholder: "leave empty for unlimited" });
    var active = el("input", { type: "checkbox" });
    var err = el("p", { class: "err", style: "display:none" });

    if (editing) {
      nameEn.value = editing.name_en || ""; nameAr.value = editing.name_ar || "";
      descEn.value = editing.desc_en || ""; descAr.value = editing.desc_ar || "";
      price.value = (editing.price / 100).toFixed(2);
      options.value = editing.options || "";
      stock.value = editing.stock === null ? "" : String(editing.stock);
      if (editing.active) active.setAttribute("checked", "");
    }

    function save() {
      err.style.display = "none";
      var minor = Math.round(Number(price.value) * 100);
      if (!Number.isFinite(minor) || minor < 1) {
        err.textContent = "Give it a price."; err.style.display = ""; return;
      }
      post({ action: "save", product: {
        id: editing ? editing.id : null,
        name_en: nameEn.value, name_ar: nameAr.value,
        desc_en: descEn.value, desc_ar: descAr.value,
        price: minor, options: options.value,
        stock: stock.value === "" ? null : Number(stock.value),
        active: active.checked
      } }).then(function (d) { editing = null; form(); shut(); paint(d); })
        ["catch"](function (e) { err.textContent = e.message; err.style.display = ""; });
    }

    editor.append(el("div", { class: "two", style: "margin-top:12px" },
      el("div", {}, el("label", {}, "Name (English)"), nameEn,
        el("div", { style: "margin-top:10px" }, el("label", {}, "Description (English)"), descEn)),
      el("div", { class: "ar" }, el("label", {}, "Name (العربية)"), nameAr,
        el("div", { style: "margin-top:10px" }, el("label", {}, "Description (العربية)"), descAr))));

    editor.append(el("div", { class: "row", style: "margin-top:12px" },
      el("div", {}, el("label", {}, "Price"), price),
      el("div", {}, el("label", {}, "Sizes"), options,
        el("div", { class: "set-note" }, "Comma separated. Leave empty if there is only one of it.")),
      el("div", {}, el("label", {}, "How many"), stock,
        el("div", { class: "set-note" }, "Empty means unlimited."))));

    editor.append(el("div", { class: "row", style: "margin-top:10px" },
      el("div", { style: "flex:0 0 auto" },
        el("label", { class: "sw" }, active, el("span", {}, "On sale"))),
      el("div", { style: "flex:0 0 auto" },
        el("button", { class: "btn primary", onclick: save }, editing ? "Save it" : "Add it")),
      editing ? el("div", { style: "flex:0 0 auto" },
        el("button", { class: "btn", onclick: function () { editing = null; form(); } }, "New product")) : null));
    editor.append(err);
  }

  function post(payload) { return api("/api/admin/products", payload); }

  function paint(d) {
    list.textContent = "";
    if (d && d.stripe === false) {
      list.append(el("p", { class: "err" },
        "STRIPE_SECRET_KEY is not set, so nothing can actually be bought. See the README."));
    }
    var products = (d && d.products) || [];
    if (!products.length) {
      list.append(el("p", { class: "muted small", style: "margin:14px 0 0" },
        "Nothing in the shop yet. Athletes see the Shop tab only once something is on sale and the shop is open in Settings."));
      return;
    }
    products.forEach(function (p) {
      var row = el("div", { class: "prod-row" + (p.active ? " live" : "") },
        el("div", { class: "head" },
          el("span", { class: "t", dir: "auto" }, p.name_en || p.name_ar || "Untitled"),
          el("span", { class: "money" }, money(p.price, currency)),
          p.active ? el("span", { class: "badge" }, "On sale") : el("span", { class: "muted small" }, "hidden"),
          el("span", { class: "muted small" },
            (p.options ? p.options + " \u00b7 " : "") +
            (p.stock === null ? "unlimited" : p.stock + " left"))));
      row.append(el("div", { class: "acts" },
        el("button", { class: "btn sm", onclick: function () { editing = p; form(); editor.scrollIntoView({ block: "nearest" }); } }, "Edit"),
        el("button", { class: "btn sm", onclick: function () {
          post({ action: "save", product: Object.assign({}, p, { active: !p.active }) })
            .then(paint)["catch"](function (e) { row.append(el("p", { class: "err" }, e.message)); });
        } }, p.active ? "Take off sale" : "Put on sale"),
        el("button", { class: "btn sm", onclick: function () {
          if (!window.confirm("Delete " + (p.name_en || p.name_ar) + "?")) return;
          post({ action: "delete", id: p.id }).then(paint)["catch"](function (e) {
            row.append(el("p", { class: "err" }, e.message));
          });
        } }, "Delete")));
      list.append(row);
    });
  }

  form();
  api("/api/admin/settings", {}).then(function (d) { currency = (d.settings || {}).currency || "usd"; })
    ["catch"](function () {})
    .then(function () { return post({ action: "list" }); })
    .then(paint)["catch"](function (e) {
      list.append(el("p", { class: "muted small", style: "margin:14px 0 0" }, e.message));
    });
  return card;
}

/* ---- who is owed one ----
   The list a coach reads at the track: paid, not yet handed over, oldest
   first once you scroll. Cancelling here marks the club's record and puts
   the stock back; the refund itself belongs in Stripe, where the money is. */
function ordersCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "Orders")));
  var body = el("div", {});
  card.append(body);
  var currency = "usd";

  function post(payload) { return api("/api/admin/orders", payload); }

  function paint(d) {
    body.textContent = "";
    if (d && d.stripe && d.webhook === false) {
      body.append(el("p", { class: "err" },
        "STRIPE_WEBHOOK_SECRET is not set, so Stripe cannot tell the site an order was paid " +
        "and every order will sit at pending. See the README."));
    }
    var orders = (d && d.orders) || [];
    needs("orders", (d && d.to_hand_over) || 0, card);
    if (d && (d.to_hand_over || (d.taken || []).length)) {
      var tiles = el("div", { class: "tiles" },
        el("div", { class: "tile" },
          el("div", { class: "n" }, String(d.to_hand_over || 0)),
          el("div", { class: "l" }, "To hand over")));
      (d.taken || []).forEach(function (t) {
        tiles.append(el("div", { class: "tile" },
          el("div", { class: "n" }, money(t.total, t.currency || currency)),
          el("div", { class: "l" }, "Taken", el("small", {}, String(t.currency || "").toUpperCase()))));
      });
      body.append(tiles);
    }
    if (!orders.length) {
      body.append(el("p", { class: "muted small", style: "margin:14px 0 0" },
        "Nothing bought yet. Only orders that were actually paid for show here."));
      return;
    }
    var head = el("tr", {}, el("th", {}, "Who"), el("th", {}, "What"), el("th", {}, "Paid"),
      el("th", {}, "When"), el("th", {}, ""));
    var rows = el("tbody", {});
    orders.forEach(function (o) {
      var act = el("div", { class: "acts" });
      if (o.status === "paid") {
        var hand = el("button", { class: "btn sm primary", onclick: function () {
          hand.disabled = true;
          post({ action: "hand", id: o.id }).then(paint)["catch"](function (e) {
            hand.disabled = false; body.append(el("p", { class: "err" }, e.message));
          });
        } }, "Handed over");
        act.append(hand);
      } else if (o.status === "handed") {
        act.append(el("button", { class: "btn sm", onclick: function () {
          post({ action: "unhand", id: o.id }).then(paint)["catch"](function (e) {
            body.append(el("p", { class: "err" }, e.message));
          });
        } }, "Not yet"));
      }
      if (o.status !== "cancelled") {
        act.append(el("button", { class: "btn sm", onclick: function () {
          if (!window.confirm("Mark this order cancelled? Refund it in Stripe separately -- this only " +
            "changes the club's record and puts the stock back.")) return;
          post({ action: "cancel", id: o.id }).then(paint)["catch"](function (e) {
            body.append(el("p", { class: "err" }, e.message));
          });
        } }, "Cancel"));
      }
      rows.append(el("tr", { class: o.status },
        el("td", { dir: "auto" }, o.who, el("small", { style: "display:block;color:var(--muted)" }, o.email)),
        el("td", { dir: "auto" }, o.name + (o.variant ? " \u00b7 " + o.variant : "") + (o.qty > 1 ? " \u00d7 " + o.qty : "")),
        el("td", { class: "money" }, money(o.amount, o.currency || currency)),
        el("td", {}, stamp(o.paid_at || o.created_at) || ""),
        el("td", {}, act)));
    });
    body.append(el("div", { class: "scroll" }, el("table", { class: "ord" }, el("thead", {}, head), rows)));
  }

  api("/api/admin/settings", {}).then(function (d) { currency = (d.settings || {}).currency || "usd"; })
    ["catch"](function () {})
    .then(function () { return post({ action: "list" }); })
    .then(paint)["catch"](function (e) {
      body.append(el("p", { class: "muted small", style: "margin:14px 0 0" }, e.message));
    });
  return card;
}

/* ---- the standing week ----
   Ten sessions that repeat is what the club actually runs on, so they live
   here as a pattern rather than as ten rows re-typed every Sunday. Moving or
   calling off one Tuesday is a change against that one date: editing the
   pattern would move every Tuesday after it as well, which is never what a
   coach means by "this week we are at the other gate". */
var WK_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function schedulePlanCard() {
  var card = el("div", { class: "card" },
    el("div", { class: "tiphead" }, el("h2", {}, "The standing week")));
  /* The form is shut until somebody adds or edits a session: the week
     itself is what this card is opened for. */
  var editor = el("div", {});
  editor.hidden = true;
  var addBtn = el("button", { class: "btn primary pub-toggle", type: "button", onclick: function () {
    if (!editor.hidden && !editing) return shut();
    editing = null; form(); openEditor();
  } }, "+ Add a session");
  var list = el("div", {});
  var changes = el("div", { class: "changes" });
  card.append(addBtn, editor, list, changes);
  function openEditor() {
    editor.hidden = false;
    addBtn.textContent = "Close the form";
    editor.scrollIntoView({ block: "nearest" });
  }
  function shut() {
    editor.hidden = true;
    addBtn.textContent = "+ Add a session";
  }

  var editing = null;
  function post(payload) { return api("/api/admin/schedule", payload); }

  function form() {
    editor.textContent = "";
    var day = el("select", {});
    WK_DAYS.forEach(function (name, i) { day.append(el("option", { value: String(i) }, name)); });
    var at = el("input", { type: "time" });
    var titleEn = el("input", { type: "text", maxlength: 80, placeholder: "Speed session" });
    var titleAr = el("input", { type: "text", maxlength: 80, placeholder: "تمرين سرعات" });
    var placeEn = el("input", { type: "text", maxlength: 100, placeholder: "Wadi Mahdia Road" });
    var placeAr = el("input", { type: "text", maxlength: 100, placeholder: "خط التفتيش - بعد الدوار" });
    var descEn = el("input", { type: "text", maxlength: 200, placeholder: "Long run 80min" });
    var descAr = el("input", { type: "text", maxlength: 200, placeholder: "ركضة طويلة ٨٠ دقيقة" });
    var map = el("input", { type: "url", maxlength: 300, placeholder: "https://maps.app.goo.gl/…" });
    var points = el("input", { type: "number", min: "0", max: "1000", step: "1", value: "10" });
    var coach = COACHES.select(editing ? editing.coach_id : "");
    var active = el("input", { type: "checkbox" });
    active.setAttribute("checked", "");
    var err = el("p", { class: "err", style: "display:none" });

    if (editing) {
      day.value = String(editing.weekday);
      at.value = editing.at;
      titleEn.value = editing.title_en || ""; titleAr.value = editing.title_ar || "";
      placeEn.value = editing.place_en || ""; placeAr.value = editing.place_ar || "";
      descEn.value = editing.desc_en || ""; descAr.value = editing.desc_ar || "";
      map.value = editing.map_url || "";
      points.value = String(editing.points);
      if (!editing.active) active.removeAttribute("checked");
      active.checked = !!editing.active;
    }

    function save() {
      err.style.display = "none";
      if (!at.value) { err.textContent = "What time does it start?"; err.style.display = ""; return; }
      post({ action: "save", entry: {
        id: editing ? editing.id : null,
        weekday: Number(day.value), at: at.value,
        title_en: titleEn.value, title_ar: titleAr.value,
        place_en: placeEn.value, place_ar: placeAr.value,
        desc_en: descEn.value, desc_ar: descAr.value,
        map_url: map.value, points: Number(points.value), active: active.checked,
        coach_id: coach.value
      } }).then(function (d) { editing = null; form(); paint(d); })
        ["catch"](function (e) { err.textContent = e.message; err.style.display = ""; });
    }

    editor.append(el("div", { class: "row", style: "margin-top:12px" },
      el("div", {}, el("label", {}, "Day"), day),
      el("div", {}, el("label", {}, "Starts"), at),
      el("div", {}, el("label", {}, "Points"), points),
      el("div", {}, el("label", {}, "Coach"), coach)));

    editor.append(el("div", { class: "two", style: "margin-top:12px" },
      el("div", {}, el("label", {}, "What (English)"), titleEn,
        el("div", { style: "margin-top:10px" }, el("label", {}, "Where (English)"), placeEn)),
      el("div", { class: "ar" }, el("label", {}, "What (العربية)"), titleAr,
        el("div", { style: "margin-top:10px" }, el("label", {}, "Where (العربية)"), placeAr))));

    /* The line athletes read to decide whether to set an alarm. It belongs to
       the standing slot, so every session published into this slot carries it
       without the coach typing it again. */
    editor.append(el("div", { class: "two", style: "margin-top:12px" },
      el("div", {}, el("label", {}, "Details (English)"), descEn),
      el("div", { class: "ar" }, el("label", {}, "Details (العربية)"), descAr)));
    editor.append(el("div", { class: "set-note" },
      "Optional. Shown under Where in the app -- \"Long run 80min\", \"6 x 800m\"."));

    editor.append(el("div", { style: "margin-top:12px" },
      el("label", {}, "Map link"), map,
      el("div", { class: "set-note" }, "Optional. Must start https:// — the place name becomes a link in the app.")));

    editor.append(err);
    editor.append(el("div", { class: "row", style: "margin-top:12px" },
      el("div", { style: "flex:0 0 auto" },
        el("label", { class: "sw" }, active, el("span", {}, "On the schedule"))),
      el("div", { style: "flex:0 0 auto" },
        el("button", { class: "btn primary", onclick: save }, editing ? "Save it" : "Add it")),
      editing ? el("div", { style: "flex:0 0 auto" },
        el("button", { class: "btn", onclick: function () { editing = null; form(); shut(); } }, "Cancel")) : null));
  }

  function changeOne(entry, row) {
    var date = el("input", { type: "date", value: nextOfWeekday(entry.weekday) });
    var at = el("input", { type: "time", value: entry.at });
    var place = el("input", { type: "text", maxlength: 100, placeholder: entry.place_en || "somewhere else" });
    var note = el("input", { type: "text", maxlength: 200, placeholder: "Meeting at the far gate" });
    // A one-off can also be the club's race: renamed, linked to the sign-up
    // page, pinned to its own place, and dressed in purple with the race mark.
    var titleEn = el("input", { type: "text", maxlength: 80, placeholder: entry.title_en || "We Run Race 2026" });
    var titleAr = el("input", { type: "text", maxlength: 80, dir: "rtl", placeholder: "سباق وي ران 2026" });
    var placeAr = el("input", { type: "text", maxlength: 100, dir: "rtl", placeholder: "وادي نمار" });
    var map = el("input", { type: "text", maxlength: 300, placeholder: "https://maps.app.goo.gl/…" });
    var link = el("input", { type: "text", maxlength: 300, placeholder: "https://… (sign-up page)" });
    var race = el("select", {},
      el("option", { value: "" }, "Plain"),
      el("option", { value: "race" }, "The race (purple, with the race mark)"),
      el("option", { value: "pink" }, "Pink"),
      el("option", { value: "blue" }, "Light blue"));
    var err = el("p", { class: "err", style: "display:none" });
    var box = el("div", { style: "margin-top:10px" });

    function send(payload) {
      err.style.display = "none";
      api("/api/admin/schedule-change", Object.assign({ schedule_id: entry.id, date: date.value }, payload))
        .then(function (d) { box.remove(); paintChanges(d.changes); })
        ["catch"](function (e) { err.textContent = e.message; err.style.display = ""; });
    }

    box.append(
      el("div", { class: "row" },
        el("div", {}, el("label", {}, "Which date"), date),
        el("div", {}, el("label", {}, "New time"), at),
        el("div", {}, el("label", {}, "Somewhere else"), place)),
      el("div", { style: "margin-top:10px" }, el("label", {}, "A word to the club"), note),
      el("div", { class: "set-note", style: "margin-top:14px" }, "Making it an event (optional)"),
      el("div", { class: "row" },
        el("div", {}, el("label", {}, "Name it (English)"), titleEn),
        el("div", {}, el("label", {}, "Name it (العربية)"), titleAr)),
      el("div", { class: "row", style: "margin-top:10px" },
        el("div", {}, el("label", {}, "Map link"), map),
        el("div", {}, el("label", {}, "Somewhere else (العربية)"), placeAr)),
      el("div", { style: "margin-top:10px" }, el("label", {}, "Link (tapping the row opens it)"), link),
      el("div", { style: "margin-top:10px" },
        el("label", {}, "Look"), race),
      err,
      el("div", { class: "row", style: "margin-top:10px" },
        el("div", { style: "flex:0 0 auto" },
          el("button", { class: "btn primary", onclick: function () {
            send({ action: "set", at: at.value, place_en: place.value, place_ar: placeAr.value, note_en: note.value,
              title_en: titleEn.value, title_ar: titleAr.value, map_url: map.value, link_url: link.value,
              theme: race.value });
          } }, "Save the change")),
        el("div", { style: "flex:0 0 auto" },
          el("button", { class: "btn", onclick: function () {
            if (!window.confirm("Call this one off? Athletes see it struck through with your note.")) return;
            send({ action: "set", cancelled: true, note_en: note.value });
          } }, "Call it off")),
        el("div", { style: "flex:0 0 auto" },
          el("button", { class: "btn", onclick: function () { box.remove(); } }, "Never mind"))));
    row.append(box);
  }

  function paintChanges(rows) {
    changes.textContent = "";
    changes.append(el("h3", { style: "font-family:var(--display);font-size:20px;text-transform:uppercase;margin:0 0 8px" },
      "Changed or called off"));
    if (!rows || !rows.length) {
      changes.append(el("p", { class: "muted small", style: "margin:0" },
        "Nothing changed in the next three weeks. The standing week runs as it is."));
      return;
    }
    rows.forEach(function (c) {
      changes.append(el("div", { class: "change-row" },
        el("span", { class: "when" }, c.date),
        el("span", { style: "flex:1 1 auto" }, (c.title_en || c.title_ar) +
          (c.cancelled ? " — called off" : c.theme ? " — " + c.theme : c.at ? " — moved to " + c.at : " — changed") +
          (c.note_en ? " · " + c.note_en : "")),
        el("button", { class: "btn sm", onclick: function () {
          api("/api/admin/schedule-change", { action: "clear", schedule_id: c.schedule_id, date: c.date })
            .then(function (d) { paintChanges(d.changes); })
            ["catch"](function (e) { changes.append(el("p", { class: "err" }, e.message)); });
        } }, "Put it back")));
    });
  }

  function paint(d) {
    list.textContent = "";
    if (d && d.coaches) COACHES.tell(d.coaches);
    var all = (d && d.schedule) || [];
    if (!all.length) {
      list.append(el("p", { class: "wk-empty", style: "margin-top:14px" },
        "Nothing standing yet. Add the sessions the club runs every week and they appear in everyone's app."));
      return;
    }
    WK_DAYS.forEach(function (name, i) {
      var mine = all.filter(function (e) { return e.weekday === i; });
      if (!mine.length) return;
      var box = el("div", { class: "wk-day" }, el("h3", {}, name));
      mine.forEach(function (e) {
        /* One line a slot: time, what, the code. Tapping the line opens
           Edit, Just this week and Remove under it. */
        var extra = el("div", { class: "s-extra" });
        var what = el("div", { class: "s-what", role: "button", tabindex: "0" },
          el("b", { dir: "auto" }, e.title_en || e.title_ar, e.active ? null : el("span", { class: "badge off" }, "Off")),
          el("span", { dir: "auto" }, (e.desc_en || e.desc_ar ? (e.desc_en || e.desc_ar) + " · " : "") +
            (e.place_en || e.place_ar || "—") + " · " + e.points + " pts" +
            (COACHES.name(e.coach_id) ? " · " + COACHES.name(e.coach_id) : "")));
        var row = el("div", { class: "s-row" + (e.active ? "" : " off") },
          el("span", { class: "s-at" }, el("span", {}, e.at)), what);
        var flip = function () { row.classList.toggle("open"); };
        what.addEventListener("click", flip);
        what.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); flip(); } });
        /* A code for a session with no workout behind it. Seven of the ten
           weekly sessions are these, and without this nobody could check in
           to any of them. Opening one makes the session on the spot -- the
           same row Publish would have made, only with no steps. */
        var codeBtn = el("button", { class: "btn sm primary", onclick: function () {
          var was = codeBtn.textContent;
          codeBtn.disabled = true;
          codeBtn.textContent = "...";
          api("/api/admin/sessions", { action: "open", schedule_id: e.id, date: nextOfWeekday(e.weekday) })
            .then(function (d) { qrScreen(d.session); })
            ["catch"](function (er) { extra.append(el("p", { class: "err" }, er.message)); row.classList.add("open"); })
            .then(function () { codeBtn.disabled = false; codeBtn.textContent = was; });
        } }, "Code");

        if (e.active) row.append(codeBtn);
        extra.append(el("div", { class: "m-acts" },
          el("button", { class: "btn sm", onclick: function () { editing = e; form(); openEditor(); } }, "Edit"),
          el("button", { class: "btn sm", onclick: function () { changeOne(e, extra); } }, "Just this week"),
          el("button", { class: "btn sm", onclick: function () {
            if (!window.confirm("Remove " + (e.title_en || e.title_ar) + " on " + name + " from the standing week?")) return;
            post({ action: "delete", id: e.id }).then(paint)["catch"](function (er) { extra.append(el("p", { class: "err" }, er.message)); });
          } }, "Remove")));
        row.append(extra);
        box.append(row);
      });
      list.append(box);
    });
  }

  form();
  post({ action: "list" }).then(function (d) { paint(d); paintChanges(d.changes); })
    ["catch"](function (e) {
      list.append(el("p", { class: "muted small", style: "margin:14px 0 0" }, e.message));
    });
  return card;
}

function controls() {
  var refresh = el("button", { class: "btn", onclick: function () {
    refresh.disabled = true;
    load(password)["catch"](function (err) { renderLogin(err.message); });
  } }, "Refresh");

  return el("div", { class: "row", style: "margin-top:16px" },
    el("div", { style: "flex:0 0 auto" }, refresh),
    el("div", { style: "flex:0 0 auto" },
      el("button", { class: "btn", onclick: function () {
        // A password only ever lived in this tab, so forgetting it is enough.
        // A coach's login is a cookie the server holds, so that one is ended
        // properly rather than just hidden.
        var out = password ? Promise.resolve() : fetch("/api/auth/logout", {
          method: "POST", credentials: "same-origin"
        })["catch"](function () {});
        password = null;
        out.then(function () { renderLogin(null); });
      } }, "Lock")),
    el("div", { class: "muted small" },
      "Lock forgets the club password, or signs a coach out."));
}

consoleBoot();
