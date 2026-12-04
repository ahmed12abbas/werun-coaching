"use strict";

/* The article editor behind /tips. Every word on it goes through t() (the tp*
   keys in js/i18n.js), and its heading carries the light and language
   switches the app and /coach carry, so a coach can write in the language
   she reads. The articles' own two languages are separate from the page's:
   the English and العربية tabs are what athletes read, whatever this page is
   showing in. */

var app = document.getElementById("app");

/* Held in memory only, for as long as this tab stays on the page — a reload
   asks again. Same trade as the share dashboard: club laptops get shared. */
var password = null;

var state = { liveId: null, articles: [] };
var dirty = false;
/* Likes, comments and shares per article id, as the Worker counted them when
   the editor opened. Kept apart from state: a save answers with the articles
   only, and the counts do not change because the words did. */
var stats = {};
/* Whether the editor is open, so a toggle redraws the list rather than the
   password form. */
var inside = false;

function el(tag, attrs) {
  var n = document.createElement(tag);
  attrs = attrs || {};
  for (var k in attrs) {
    if (attrs[k] == null || attrs[k] === false) continue;
    if (k === "class") n.className = attrs[k];
    else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]);
    else n.setAttribute(k, attrs[k] === true ? "" : attrs[k]);
  }
  for (var i = 2; i < arguments.length; i++) {
    var c = arguments[i];
    if (c == null || c === false) continue;
    if (Array.isArray(c)) { for (var j = 0; j < c.length; j++) if (c[j] != null) n.append(c[j]); }
    else n.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return n;
}

function post(payload) {
  return fetch("/api/tips-admin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  }).then(function (res) {
    if (res.status === 401) throw new Error(t("tpErrPassword"));
    if (res.status === 503) throw new Error(t("tpErrNoPassword"));
    if (!res.ok) throw new Error(t("tpErrServer", { n: res.status }));
    return res.json();
  });
}

/* ---------- the heading, the line under it and the footer ------------------
   Drawn rather than written into the HTML, because all of it changes
   language. */

var BACK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
var MOON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>';
var SUN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4' +
  'm11.4 11.4 1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>';

function chrome() {
  var head = document.getElementById("head");
  head.textContent = "";
  var back = el("a", { class: "tool back", href: "/admin", title: t("tpBack"), "aria-label": t("tpBack") });
  back.innerHTML = BACK_SVG;

  var dark = Theme.current() === "dark";
  var light = el("button", { class: "tool", type: "button",
    title: dark ? t("themeLight") : t("themeDark"), "aria-label": dark ? t("themeLight") : t("themeDark"),
    onclick: function () { Theme.toggle(); chrome(); } });
  light.innerHTML = dark ? SUN_SVG : MOON_SVG;
  var lang = el("button", { class: "tool text", type: "button", title: t("langLabel"), "aria-label": t("langLabel"),
    onclick: function () { I18N.toggle(); redraw(); } }, t("langShort"));

  head.append(back, el("h1", {}, t("tpTitle")), el("div", { class: "brand-tools" }, light, lang));
  document.getElementById("intro").textContent = t("tpIntro");
  var foot = document.getElementById("foot");
  foot.textContent = "";
  foot.append("WE RUN Coaching · ", el("a", { href: "/admin" }, t("tpFootBack")));
  document.title = t("tpTitle") + " · WE RUN";
}

/* What the language switch calls: the chrome, and whatever the page was
   showing, from what it already holds. A message under the save bar is not
   kept — it was said in the other language. */
function redraw() {
  chrome();
  if (inside) render();
  else renderLogin(null);
}

/* ---------- login --------------------------------------------------------- */

function renderLogin(message) {
  inside = false;
  app.textContent = "";
  var input = el("input", {
    type: "password",
    autocomplete: "current-password",
    placeholder: t("tpPassword"),
    onkeydown: function (e) { if (e.key === "Enter") go(); }
  });
  var btn = el("button", { class: "btn primary", onclick: function () { go(); } }, t("tpOpen"));

  function go() {
    if (!input.value) return;
    btn.disabled = true;
    post({ password: input.value })
      .then(function (data) {
        password = input.value;
        state = { liveId: data.liveId || null, articles: data.articles || [] };
        stats = data.stats || {};
        dirty = false;
        render(data.warning === "no-store" ? "warn-no-store" : null);
      })
      ["catch"](function (e) {
        renderLogin(e.message);
        var next = app.querySelector("input");
        if (next) next.focus();
      });
  }

  app.append(
    el("div", { class: "card" },
      el("div", { class: "row" },
        el("div", {}, el("label", {}, t("tpCoachPassword")), input),
        el("div", { style: "flex:0 0 auto" }, btn)
      ),
      message ? el("p", { class: "err" }, message) : null
    )
  );
  input.focus();
}

/* ---------- the preview ---------------------------------------------------
   Built from the same rules the athlete's cloud uses, loaded from
   js/tipfmt.js so the preview can never disagree with what they will see.
   ------------------------------------------------------------------------- */

/** Runs into text nodes and <b>, and nothing else. */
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

function previewNodes(body) {
  return tipBlocks(body).map(function (b) {
    if (b.kind === "ul") {
      var ul = el("ul", {});
      b.items.forEach(function (item) { ul.append(el("li", {}, runs(item))); });
      return ul;
    }
    return el("p", {}, runs(b.text));
  });
}

/* ---------- when it was written ------------------------------------------
   In the page's language: Arabic dates on the Arabic page, and the coach's
   own browser's way of writing them on the English one.
   ------------------------------------------------------------------------- */

function stamp(iso) {
  if (!iso) return null;
  var d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleString(I18N.lang === "ar" ? "ar" : undefined, {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit"
  });
}

function articleTimes(a) {
  // Articles saved before `created` existed carry only their last edit,
  // which is the closest thing to a posting date they have.
  var posted = stamp(a.created || a.updated);
  if (!posted) return el("div", { class: "times" }, t("tpNotSaved"));

  var line = el("div", { class: "times" }, t("tpPosted", { when: posted }));
  // Only worth saying when it differs from the posting; a fresh article
  // would otherwise carry the same date twice.
  if (a.created && a.updated && a.updated !== a.created) {
    var edited = stamp(a.updated);
    if (edited) line.append(" · " + t("tpUpdated", { when: edited }));
  }
  return line;
}

/* ---------- the editor ----------------------------------------------------- */

function field(labelText, node, hint) {
  return el("div", { class: "f" }, el("label", {}, labelText), node,
    hint ? el("p", { class: "hint" }, hint) : null);
}

/* One language's half of the article. The placeholders are in that half's
   own language, because they are examples of what goes in it; the labels are
   in the page's. */
function sideEditor(article, lang, onChange) {
  var side = article[lang] = article[lang] || { title: "", body: "" };
  var isAr = lang === "ar";

  // The boxes run the way their own language reads, not the page's: English
  // typed on the Arabic page still starts at the left.
  var title = el("input", {
    type: "text",
    dir: isAr ? "rtl" : "ltr",
    maxlength: "140",
    placeholder: isAr ? "عنوان المقال" : "Why the last rep is the one that counts",
    value: side.title || "",
    oninput: function () { side.title = title.value; onChange(); }
  });

  var body = el("textarea", {
    dir: isAr ? "rtl" : "ltr",
    maxlength: "9000",
    placeholder: isAr
      ? "اكتب المقال هنا…"
      : "Write it the way you would say it.\n\nLeave a blank line between paragraphs.\n\n- start a line with a dash for a bullet\n- and another",
    oninput: function () { side.body = body.value; onChange(); }
  });
  body.value = side.body || "";

  var preview = el("div", { class: "prev" + (isAr ? " ar" : "") });
  preview.setAttribute("dir", isAr ? "rtl" : "ltr");

  function drawPreview() {
    preview.textContent = "";
    preview.append(el("div", { class: "cap" }, t("tpPreview")));
    if (article.photo) preview.append(el("img", { class: "tip-photo", src: article.photo, alt: "" }));
    if (side.title) preview.append(el("h3", {}, side.title));
    var nodes = previewNodes(side.body);
    if (!nodes.length && !side.title) preview.append(el("p", { class: "muted" }, t("tpNothingYet")));
    nodes.forEach(function (n) { preview.append(n); });
    // Athletes always see the byline, so the preview shows it too.
    preview.append(signatureNode(lang, article));
  }

  var box = el("div", { class: "side" + (isAr ? " ar" : "") },
    field(t("tpTitleLabel"), title),
    field(t("tpArticleLabel"), body, t("tpFormatHint")),
    preview
  );

  drawPreview();
  title.addEventListener("input", drawPreview);
  body.addEventListener("input", drawPreview);
  return box;
}

/* One photo for the article, the same in both languages, and optional: most
   tips are words. Uploaded the moment it is picked (js/shrink.js, then
   action "upload"), and kept only once the article is saved with it. */
function photoField(article) {
  var msg = el("span", { class: "muted small" });
  var file = el("input", { type: "file", accept: "image/*" });
  file.addEventListener("change", function () {
    var f = file.files && file.files[0];
    if (!f) return;
    msg.textContent = t("tpUploading");
    shrinkPhoto(f)
      .then(function (data) { return post({ password: password, action: "upload", data: data }); })
      .then(function (d) { article.photo = d.url; touch(); render(); })
      ["catch"](function (e) { msg.textContent = e.message; })
      .then(function () { file.value = ""; });
  });
  return el("div", { class: "f", style: "margin-bottom:14px" },
    el("label", {}, t("tpPhotoLabel")),
    el("div", { class: "head", style: "margin-bottom:0" },
      el("label", { class: "btn sm pick" }, article.photo ? t("tpPhotoReplace") : t("tpPhotoAdd"), file),
      article.photo ? el("button", { class: "btn sm danger", type: "button",
        onclick: function () { article.photo = ""; touch(); render(); } }, t("tpPhotoRemove")) : null,
      msg),
    el("p", { class: "hint" }, t("tpPhotoHint")));
}

/* Who signs it, the same in both languages, right under the preview where the
   byline is. Every name is a button, all of them showing at once: a dropdown
   at the top of the editor showed one name, out of sight of the byline it
   changes, and read as no choice at all. Drawn from TIP_AUTHORS in
   js/tipfmt.js, so a coach added there turns up here with nothing else to do;
   an article from before there was a choice shows the default. */
function authorField(article) {
  var current = article.author && TIP_AUTHORS[article.author] ? article.author : Object.keys(TIP_AUTHORS)[0];
  return el("div", { class: "f", style: "margin:14px 0 0" },
    el("label", { id: "who-label" }, t("tpWrittenBy")),
    el("div", { class: "t-tabs t-who", role: "radiogroup", "aria-labelledby": "who-label" },
      Object.keys(TIP_AUTHORS).map(function (k) {
        return el("button", { type: "button", role: "radio", "aria-checked": k === current ? "true" : "false",
          onclick: function () { if (k === current) return; article.author = k; touch(); render(); } },
          TIP_AUTHORS[k].name[I18N.lang] || TIP_AUTHORS[k].name.en);
      })),
    el("p", { class: "hint", style: "margin-top:-8px" }, t("tpWrittenHint")));
}

/* ---------- the list ------------------------------------------------------
   One line an article -- its title, Live and In news, when it went up -- and
   the editor only for the one that is open. Every article open at once, both
   languages side by side, was a page of text boxes nobody could find their
   way down. */

var openId = null;     // the article whose editor is showing
var openLang = "en";   // which of the article's languages its editor is on

/* The title in the page's language when the article has one, else the other. */
function titleOf(a) {
  var other = I18N.lang === "ar" ? "en" : "ar";
  return (a[I18N.lang] && a[I18N.lang].title) || (a[other] && a[other].title) || t("tpUntitled");
}

var WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/* Seven days from when it was posted. One not saved yet has no posting date
   and is being written now, so it counts. */
function inFirstWeek(a) {
  var posted = Date.parse(a.created || a.updated || "");
  return isNaN(posted) || Date.now() - posted < WEEK_MS;
}

/* "3 likes · 2 comments · 1 share", from the counts the editor opened with.
   Nothing for an article not saved yet: nobody has seen it. */
function counts(a) {
  var s = stats[a.id];
  if (!s) return null;
  var one = function (n, key) { return t(key + (n === 1 ? "1" : "N"), { n: n }); };
  return el("div", { class: "t-stats", title: t("tpStatsTitle") },
    el("span", {}, one(s.likes, "tpLike")),
    el("span", {}, one(s.comments, "tpComment")),
    el("span", {}, one(s.shares, "tpShare")));
}

function articleLine(article, index) {
  var isLive = state.liveId === article.id;
  var open = openId === article.id;

  /* The feed is a list, not a slot: any number of articles can be on it.
     Separate from live, which is the one the logo beside the session opens. */
  var inFeed = el("input", { type: "checkbox", role: "switch", checked: !!article.feed, "aria-label": t("tpInNews"),
    onchange: function () { article.feed = inFeed.checked; touch(); render(); } });

  var what = el("div", { class: "t-what", role: "button", tabindex: "0", "aria-expanded": open ? "true" : "false" },
    el("b", { dir: "auto" }, titleOf(article)),
    articleTimes(article));
  var flip = function () { openId = open ? null : article.id; render(); };
  what.addEventListener("click", flip);
  what.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } });

  var line = el("div", { class: "t-row" + (isLive ? " live" : "") + (open ? " open" : "") },
    what,
    counts(article),
    el("div", { class: "t-side" },
      // A plain way in for the week an article is new, when a typo is most
      // likely to be spotted. Past that the title still opens it.
      inFirstWeek(article) ? el("button", { class: "btn sm", type: "button", onclick: flip }, open ? t("tpClose") : t("tpEdit")) : null,
      isLive ? el("span", { class: "badge" }, t("tpLive"))
        : el("button", { class: "btn sm", type: "button", onclick: function () { state.liveId = article.id; touch(); render(); } }, t("tpMakeLive")),
      el("label", { class: "tgl", title: t("tpInNews") }, el("span", {}, t("tpNews")), inFeed)));

  if (!open) return line;

  /* The open one: a photo, the article's two languages as tabs, and the
     preview under whichever is showing. The tabs name their own language in
     its own script, whatever the page is in. */
  var tabs = el("div", { class: "t-tabs", role: "tablist" },
    [["en", "English"], ["ar", "العربية"]].map(function (l) {
      return el("button", { type: "button", role: "tab", lang: l[0], "aria-selected": openLang === l[0] ? "true" : "false",
        onclick: function () { openLang = l[0]; render(); } }, l[1]);
    }));
  var editor = el("div", { class: "card t-editor" },
    photoField(article),
    tabs,
    sideEditor(article, openLang, touch),
    authorField(article),
    el("div", { class: "head", style: "margin:14px 0 0" },
      el("button", { class: "btn sm danger", type: "button", onclick: function () {
        if (!confirm(t("tpDeleteConfirm", { title: titleOf(article) }))) return;
        state.articles.splice(index, 1);
        if (state.liveId === article.id) state.liveId = null;
        openId = null;
        touch();
        render();
      } }, t("tpDelete"))));
  return el("div", {}, line, editor);
}

function touch() {
  if (dirty) return;
  dirty = true;
  var msg = document.getElementById("savemsg");
  if (msg) { msg.className = "msg muted"; msg.textContent = t("tpUnsaved"); }
}

function newId() {
  return "a" + Math.random().toString(36).slice(2, 10);
}

function render(warning) {
  inside = true;
  app.textContent = "";

  if (warning === "warn-no-store") {
    app.append(el("div", { class: "card" },
      el("h2", {}, t("tpNoStoreTitle")),
      el("p", { class: "muted small", style: "margin:8px 0 0" }, t("tpNoStoreBody"))
    ));
    return;
  }

  if (!state.articles.length) {
    app.append(el("div", { class: "card" },
      el("h2", {}, t("tpNoneTitle")),
      el("p", { class: "muted small", style: "margin:8px 0 14px" }, t("tpNoneBody")),
      el("button", { class: "btn primary", onclick: addOne }, t("tpWriteFirst"))
    ));
    app.append(saveBar());
    return;
  }

  var n = state.articles.length;
  app.append(el("div", { class: "t-top" },
    el("button", { class: "btn primary", onclick: addOne }, t("tpNew")),
    el("span", { class: "muted small" }, n === 1 ? t("tpCount1") : t("tpCountN", { n: n }))));
  var list = el("div", { class: "t-list" });
  state.articles.forEach(function (a, i) { list.append(articleLine(a, i)); });
  app.append(list);

  if (!state.liveId) app.append(el("p", { class: "err" }, t("tpNoLive")));

  app.append(saveBar());
}

function addOne() {
  // Newest first, the way the feed reads it.
  var a = { id: newId(), feed: true, en: { title: "", body: "" }, ar: { title: "", body: "" } };
  state.articles.unshift(a);
  if (!state.liveId) state.liveId = a.id; // the first one written is the one they want live
  openId = a.id;
  // Straight into the half that matches the page: a coach reading in Arabic
  // is likely writing in it.
  openLang = I18N.lang === "ar" ? "ar" : "en";
  touch();
  render();
  // Straight into the new one rather than making her hunt for it.
  var card = app.querySelector(".t-editor");
  var first = card && card.querySelector("input[type=text]");
  if (first) { first.focus(); card.scrollIntoView({ block: "center", behavior: "smooth" }); }
}

function saveBar() {
  var msg = el("div", { class: "msg muted", id: "savemsg" }, dirty ? t("tpUnsaved") : t("tpAllSaved"));

  var save = el("button", { class: "btn primary", onclick: function () {
    save.disabled = true;
    msg.className = "msg muted";
    msg.textContent = t("tpSaving");
    post({ password: password, save: { liveId: state.liveId, articles: state.articles } })
      .then(function (data) {
        // Take the server's copy back: it has trimmed the text and settled the
        // ids, so what is on screen is exactly what athletes will be served.
        state = { liveId: data.liveId || null, articles: data.articles || [] };
        dirty = false;
        render();
        var m = document.getElementById("savemsg");
        if (m) { m.className = "msg ok"; m.textContent = t("tpSavedNow"); }
      })
      ["catch"](function (e) {
        save.disabled = false;
        msg.className = "msg err";
        msg.textContent = e.message;
      });
  } }, t("tpSave"));

  return el("div", { class: "bar" },
    el("div", { class: "in" },
      msg,
      el("button", { class: "btn", onclick: function () {
        if (dirty && !confirm(t("tpLeave"))) return;
        password = null; state = { liveId: null, articles: [] }; dirty = false;
        renderLogin(null);
      } }, t("tpLock")),
      save
    ));
}

window.addEventListener("beforeunload", function (e) {
  if (!dirty) return;
  e.preventDefault();
  e.returnValue = "";
});

/* The language the app or /coach last chose, or the browser's, and the page
   drawn in it before anything is asked of the Worker. */
I18N.apply(I18N.initial());
chrome();

/* A coach or admin who is logged in -- tapped through from /admin or the
   app -- is let straight in by the Worker (isStaff in routes/tips.js), so try
   that before asking for a password. */
post({}).then(function (data) {
  state = { liveId: data.liveId || null, articles: data.articles || [] };
  stats = data.stats || {};
  dirty = false;
  render(data.warning === "no-store" ? "warn-no-store" : null);
})["catch"](function () { renderLogin(null); });
