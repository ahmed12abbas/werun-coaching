/* The coach's corner: the articles, the one that is live, and the editor.

   One KV value holds every article the coach has written plus which one is
   currently live:

     { v: 1, liveId: "k3f9…", articles: [ { id, updated, en:{…}, ar:{…} } ] }

   Keeping the drafts server-side rather than only the live one is the whole
   point of the editor: a coach can rotate an old article back in front of
   athletes without typing it again. */

import { json, readBody, objectIn } from "../lib/http.js";
import { safeEqual, guessingTooOften } from "../lib/crypto.js";
import { currentUser, isCoach, isAdmin } from "../lib/auth.js";
import { TIPS_KEY, readTips } from "../lib/kv.js";
import { storePhoto, servePhoto } from "../lib/photos.js";
import { reactionsFor } from "./reactions.js";
import { commentCounts } from "./comments.js";
import { shareCounts } from "./shares.js";

/* Bounds on what the editor may store. Generous for a coach writing a few
   paragraphs, small enough that one KV value cannot grow into the value size
   limit or make the public read slow. */
const TIP_MAX = { articles: 60, title: 140, body: 9000 };

/* An article's one photo — optional, and the same in both languages. Only a
   path this route minted is kept: every page puts it straight into <img src>. */
const IMG_PREFIX = "tip-img:";
const IMG_ROUTE = "/api/tips/img";
const cleanPhoto = (p) => (/^\/api\/tips\/img\?id=[a-f0-9]{32}$/.test(String(p || "")) ? String(p) : "");

/* Who signs it. The same keys as TIP_AUTHORS in js/tipfmt.js, which holds the
   names and links; anything else is the first, which is also who signed every
   article saved before there was a choice. */
const AUTHORS = ["hadeel", "sarah"];
const cleanAuthor = (a) => (AUTHORS.includes(a) ? a : AUTHORS[0]);

/** Trim one language's half of an article to something safe to store. */
function cleanSide(side) {
  const s = objectIn(side);
  return {
    title: String(s.title || "").trim().slice(0, TIP_MAX.title),
    // Tabs and stray \r from a paste out of Word would survive into the
    // paragraph splitter and show up as blank lines on the page.
    body: String(s.body || "").replace(/\r\n?/g, "\n").replace(/\t/g, " ").trim().slice(0, TIP_MAX.body),
  };
}

/**
 * One article, trimmed to what is safe to store, against what is already
 * there under the same id.
 *
 * Timestamps are never taken from the request — a client could say anything.
 * `created` carries over from the stored copy, and `updated` moves only when
 * this article's own text actually changed. The editor posts the whole
 * collection on every save, so without that comparison one edit would restamp
 * every other article and "updated" would mean nothing at all.
 */
function cleanArticle(raw, prev) {
  const a = objectIn(raw);
  const en = cleanSide(a.en);
  const ar = cleanSide(a.ar);
  const photo = cleanPhoto(a.photo);
  const now = new Date().toISOString();

  return {
    id: articleId(a),
    // On the club's news feed or not — nothing to do with which one is live.
    feed: !!a.feed,
    author: cleanAuthor(a.author),
    // Articles written before this field existed fall back to their last known
    // edit, which is the closest thing to a posting date they have.
    created: (prev && (prev.created || prev.updated)) || now,
    updated: sameText(prev, en, ar, photo) ? prev.updated || now : now,
    en: en,
    ar: ar,
    photo: photo,
  };
}

/* The id the editor sent, when it is one; a fresh one when it is not. */
function articleId(a) {
  const given = String(a.id || "");
  return /^[A-Za-z0-9_-]{1,40}$/.test(given) ? given : "a" + Math.random().toString(36).slice(2, 10);
}

/* Whether both languages, and the photo, are exactly as the stored copy has them. */
function sameText(prev, en, ar, photo) {
  if (!prev || !prev.en || !prev.ar) return false;
  return (
    prev.en.title === en.title &&
    prev.en.body === en.body &&
    prev.ar.title === ar.title &&
    prev.ar.body === ar.body &&
    (prev.photo || "") === photo
  );
}

/* ---------- GET /api/tips ------------------------------------------------ */

/*
 * Public, and deliberately narrow: it answers with the one live article and
 * nothing else. The drafts the coach is still working on never leave the
 * password-gated side, so an unfinished article cannot be read off the API
 * before she puts it live.
 */
export async function tips(request, env) {
  if (!env.STATS) return json({ article: null });

  const doc = await readTips(env.STATS);
  // ?id= is a shared news link opened by someone not logged in: that one
  // article, if it is on the feed or live — the same rule targetExists() keeps
  // — so a draft is still unreadable however its id was come by.
  const id = new URL(request.url).searchParams.get("id");
  const live = id
    ? doc.articles.find((a) => a && a.id === id && (a.feed || a.id === doc.liveId))
    : doc.articles.find((a) => a && a.id === doc.liveId);
  if (!live) return json({ article: null });

  const article = {
    id: live.id,
    created: live.created || live.updated,
    updated: live.updated,
    en: live.en,
    ar: live.ar,
    photo: live.photo || "",
    author: cleanAuthor(live.author),
  };
  if (!id) return json({ article: article });

  // How many liked and said something, for the post's foot. Counts only:
  // who reacted, and what they wrote, stay behind the login.
  const target = "tip:" + live.id;
  const [faces, said] = await Promise.all([reactionsFor(env, { id: "" }, [target]), commentCounts(env, [target])]);
  const likes = Object.values(faces.counts[target] || {}).reduce((a, b) => a + b, 0);
  return json({ article: article, likes: likes, comments: said[target] || 0 });
}

/* ---------- POST /api/tips-admin ----------------------------------------- */

/**
 * Either password opens the articles: the coach's own, or the club password,
 * which is the owner's key to everything and is the one /admin already holds
 * — that is what lets the dashboard show the articles without the coach's
 * password being copied into a second page.
 *
 * Every candidate is compared even after one matches, so the time taken says
 * nothing about which of the two it was, or whether both are set.
 */
async function tipsAllows(given, env) {
  let ok = false;
  for (const secret of [env.TIPS_PASSWORD, env.ADMIN_PASSWORD]) {
    if (secret && (await safeEqual(given, secret))) ok = true;
  }
  return ok;
}

/*
 * Somebody on the club's staff who is logged in needs neither password.
 *
 * Deliberately both coaches and admins, and deliberately not moved behind
 * refuseUnlessAdmin() when the console was: writing the club's articles is not
 * running the club, /tips has its own password and its own audience, and a
 * coach who writes them should keep doing so. An admin who does not coach must
 * be able to as well, which the old rule got backwards.
 */
async function isStaff(request, env) {
  if (!env.DB) return false;
  const user = await currentUser(request, env);
  return isCoach(user) || isAdmin(user);
}

/*
 * The editor behind /tips, and the read-only view of the same articles on
 * /admin. Same shape as /api/stats — password in the body, checked here
 * against secrets the site never ships.
 */
export async function tipsAdmin(request, env) {
  const body = await readBody(request);
  const no = await tipsRefusal(request, env, body);
  if (no) return no;

  if (!env.STATS) return json({ liveId: null, articles: [], warning: "no-store" });

  if (body.action === "upload") return storePhoto(env, IMG_PREFIX, body.data, IMG_ROUTE);

  // No `save` key means "just let me in and show me what is there".
  if (!body.save || typeof body.save !== "object") {
    const doc = await readTips(env.STATS);
    return json({ liveId: doc.liveId, articles: doc.articles, stats: await articleStats(env, doc.articles) });
  }
  return saveTips(env, body.save);
}

/* Likes, comments and shares for each article, keyed by its id, for the rows
   in the editor's list. Three grouped reads for the lot, whatever the number
   of articles (at most TIP_MAX.articles, inside D1's limit on bound values). */
async function articleStats(env, articles) {
  const ids = articles.map((a) => a && a.id).filter(Boolean);
  const targets = ids.map((id) => "tip:" + id);
  const [faces, said, shared] = await Promise.all([
    reactionsFor(env, { id: "" }, targets),
    commentCounts(env, targets),
    shareCounts(env, targets),
  ]);
  const out = {};
  for (const id of ids) {
    const t = "tip:" + id;
    out[id] = {
      likes: Object.values(faces.counts[t] || {}).reduce((a, b) => a + b, 0),
      comments: said[t] || 0,
      shares: shared[t] || 0,
    };
  }
  return out;
}

/* Staff are let straight in; anybody else needs one of the two passwords,
   within the guessing limit. Null to let them in. */
async function tipsRefusal(request, env, body) {
  if (await isStaff(request, env)) return null;
  if (!env.TIPS_PASSWORD && !env.ADMIN_PASSWORD) return json({ error: "not-configured" }, 503);
  const slow = await guessingTooOften(request, env);
  if (slow) return slow;
  if (!(await tipsAllows(String((body && body.password) || ""), env))) {
    return json({ error: "bad-password" }, 401);
  }
  return null;
}

/* The editor sends the whole collection every save, so what comes back from a
   reload is exactly what the coach was last looking at — no merge to get
   wrong, and a deleted article stays deleted. The stored copy is read first
   only so each article can keep its own dates. */
async function saveTips(env, save) {
  const incoming = Array.isArray(save.articles) ? save.articles : [];
  if (incoming.length > TIP_MAX.articles) return json({ error: "too-many" }, 400);

  const stored = await readTips(env.STATS);
  const before = new Map(stored.articles.map((a) => [a && a.id, a]));
  const articles = incoming
    .map((raw) => cleanArticle(raw, before.get(raw && typeof raw === "object" ? raw.id : null)))
    .filter((a) => a.en.title || a.ar.title);
  const liveId = articles.some((a) => a.id === save.liveId) ? save.liveId : null;

  await env.STATS.put(TIPS_KEY, JSON.stringify({ v: 1, liveId: liveId, articles: articles }));
  return json({ liveId: liveId, articles: articles, saved: true });
}

/* ---------- GET /api/tips/img?id= ---------------------------------------- */

export const tipsImg = (request, env) => servePhoto(request, env, IMG_PREFIX);
