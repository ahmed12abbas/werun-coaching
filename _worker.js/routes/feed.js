/* The club's news.

   Two things share this screen. Posts are what the coach writes for the club
   — a race entry closing, a change of meeting point, a result worth saying
   out loud — and they live in D1 with both languages on one row. Coach Tips
   is the other: one article at a time, already written and already loved, so
   it is read from the same KV document the session page uses rather than
   migrated into a second copy that could disagree with it. */

import { json, readBody, objectIn, savedId } from "../lib/http.js";
import { uid, nowISO, refuseUnlessAdmin, withMember } from "../lib/auth.js";
import { readTips } from "../lib/kv.js";
import { reactionsFor } from "./reactions.js";
import { commentCounts } from "./comments.js";
import { hasColumn } from "../lib/columns.js";
import { storePhoto, servePhoto } from "../lib/photos.js";

const MAX = { title: 140, body: 9000, posts: 200, list: 40 };

// A post's photo: lib/photos.js, under its own prefix. photo_url is 0027 — see
// hasColumn() calls below for the window before that migration is pasted into
// the D1 console.
const IMG_PREFIX = "post-img:";

const cleanTitle = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, MAX.title);

/** Paragraphs survive; the tabs and blank-line runs a paste brings do not. */
const cleanBody = (s) =>
  String(s || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX.body);

/* Which of the newer columns exist yet: photo_url is 0027, popup is 0030,
   link_url is 0031, link_url_ar is 0039. */
async function postColumns(env) {
  const [photo, popup, link, linkAr] = await Promise.all([
    hasColumn(env, "posts", "photo_url"),
    hasColumn(env, "posts", "popup"),
    hasColumn(env, "posts", "link_url"),
    hasColumn(env, "posts", "link_url_ar"),
  ]);
  return { photo: photo, popup: popup, link: link, linkAr: linkAr };
}

/* The address a title links to: a web address or nothing. It lands in an href,
   so anything else (javascript:, data:) is refused rather than trimmed. null
   for none, undefined for one that will not do. */
function cleanLink(raw) {
  const s = String(raw || "").trim().slice(0, 500);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? s : undefined;
  } catch (e) {
    return undefined;
  }
}

const publicPost = (p, has) => ({
  id: p.id,
  title_en: p.title_en,
  title_ar: p.title_ar,
  body_en: p.body_en,
  body_ar: p.body_ar,
  pinned: !!p.pinned,
  published_at: p.published_at,
  photo_url: has.photo ? p.photo_url || null : null,
  popup: has.popup ? !!p.popup : false,
  link_url: has.link ? p.link_url || null : null,
  link_url_ar: has.linkAr ? p.link_url_ar || null : null,
});

/* ---------- GET /api/feed -------------------------------------------------- */

/*
 * Published posts only: a draft the coach is still writing never leaves the
 * console, the same rule the tips editor follows.
 *
 * Pinned first, then newest — and a post with a publish date in the future is
 * not published yet, which is what lets the coach write Sunday's notice on
 * Friday.
 */
export const feed = withMember(async (request, env, user) => {
  const has = await postColumns(env);
  const rows = await env.DB.prepare(
    "SELECT * FROM posts WHERE published_at IS NOT NULL AND published_at <= ?" +
      " ORDER BY pinned DESC, published_at DESC LIMIT ?"
  )
    .bind(nowISO(), MAX.list)
    .all();

  // The articles the coach has ticked for the feed, newest first. The live
  // one is always among them: it was on this screen before the tick existed,
  // and articles written back then carry no flag to read.
  //
  // No KV bound is not an error here — the feed is still a feed without it.
  let tips = [];
  if (env.STATS) {
    try {
      const doc = await readTips(env.STATS);
      // created is the day it went up and updated the day it was last
      // touched; the feed shows the first, and older articles have only the
      // second — the same fallback /api/tips makes.
      tips = doc.articles
        .filter((a) => a && (a.feed || a.id === doc.liveId))
        .map((a) => ({ id: a.id, created: a.created || a.updated, updated: a.updated, en: a.en, ar: a.ar, photo: a.photo || "", author: a.author || "" }))
        .sort((a, b) => String(b.created || "").localeCompare(String(a.created || "")));
    } catch (e) {
      /* the posts are the point; a missing article is not worth a 500 */
    }
  }

  const posts = (rows.results || []).map((p) => publicPost(p, has));
  // Every face and comment count on the screen in one read each, keyed the
  // way the page draws them.
  const targets = posts.map((p) => "post:" + p.id).concat(tips.map((a) => "tip:" + a.id));
  const [faces, said] = await Promise.all([reactionsFor(env, user, targets), commentCounts(env, targets)]);

  return json({
    posts: posts,
    tips: tips,
    reactions: faces.counts,
    my_reactions: faces.mine,
    comments: said,
  });
});

/* ---------- GET /api/post?id= ---------------------------------------------- */

/*
 * One post, for a shared news link opened by somebody not logged in — the
 * post's twin of /api/tips?id=. Published and not in the future, the same rule
 * targetExists() keeps, so a draft stays unreadable however its id was come by.
 * Counts only: who reacted and what they wrote stay behind the login.
 */
export async function onePost(request, env) {
  if (!env.DB) return json({ post: null });
  const id = String(new URL(request.url).searchParams.get("id") || "").slice(0, 64);
  const has = await postColumns(env);
  const row = await env.DB.prepare("SELECT * FROM posts WHERE id = ? AND published_at IS NOT NULL AND published_at <= ?")
    .bind(id, nowISO())
    .first();
  if (!row) return json({ post: null });
  const target = "post:" + row.id;
  const [faces, said] = await Promise.all([reactionsFor(env, { id: "" }, [target]), commentCounts(env, [target])]);
  const likes = Object.values(faces.counts[target] || {}).reduce((a, b) => a + b, 0);
  return json({ post: publicPost(row, has), likes: likes, comments: said[target] || 0 });
}

/* ---------- POST /api/admin/posts ------------------------------------------ */

async function listAll(env) {
  const has = await postColumns(env);
  const rows = await env.DB.prepare("SELECT * FROM posts ORDER BY pinned DESC, COALESCE(published_at, updated_at) DESC LIMIT ?")
    .bind(MAX.posts)
    .all();
  return (rows.results || []).map((p) => Object.assign(publicPost(p, has), { updated_at: p.updated_at }));
}

/* `publish` is what the button says; `publish_at` is what a coach writing
   ahead of time sets. Either way the answer is a timestamp or nothing —
   and undefined for a date that will not parse. */
function publishedAtFrom(post) {
  if (post.publish_at) {
    const when = new Date(String(post.publish_at));
    return isNaN(when) ? undefined : when.toISOString();
  }
  return post.publish ? nowISO() : null;
}

function readPost(post, has) {
  const title_en = cleanTitle(post.title_en);
  const title_ar = cleanTitle(post.title_ar);
  if (!title_en && !title_ar) return { error: "bad-title" };
  const publishedAt = publishedAtFrom(post);
  if (publishedAt === undefined) return { error: "bad-time" };
  const link = cleanLink(post.link_url);
  const linkAr = cleanLink(post.link_url_ar);
  if (link === undefined || linkAr === undefined) return { error: "bad-url" };
  return {
    title_en: title_en,
    title_ar: title_ar,
    body_en: cleanBody(post.body_en),
    body_ar: cleanBody(post.body_ar),
    pinned: post.pinned ? 1 : 0,
    published_at: publishedAt,
    photo_url: has.photo && post.photo_url ? String(post.photo_url).slice(0, 200) : null,
    popup: has.popup && post.popup ? 1 : 0,
    link_url: has.link ? link : null,
    link_url_ar: has.linkAr ? linkAr : null,
  };
}

async function updatePost(env, id, f, has) {
  const before = await env.DB.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first();
  if (!before) return json({ error: "no-post" }, 404);
  // Unpublishing is deliberate: the editor sends publish:false with no date,
  // and that takes it off the feed rather than leaving it up.
  const cols = "title_en = ?, title_ar = ?, body_en = ?, body_ar = ?, pinned = ?, published_at = ?, updated_at = ?" +
    (has.photo ? ", photo_url = ?" : "") + (has.popup ? ", popup = ?" : "") + (has.link ? ", link_url = ?" : "") + (has.linkAr ? ", link_url_ar = ?" : "");
  const vals = [f.title_en, f.title_ar, f.body_en, f.body_ar, f.pinned, f.published_at, nowISO()];
  if (has.photo) vals.push(f.photo_url);
  if (has.popup) vals.push(f.popup);
  if (has.link) vals.push(f.link_url);
  if (has.linkAr) vals.push(f.link_url_ar);
  vals.push(id);
  await env.DB.prepare("UPDATE posts SET " + cols + " WHERE id = ?").bind(...vals).run();
  return null;
}

async function insertPost(env, f, has) {
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM posts").first();
  if (((n && n.n) || 0) >= MAX.posts) return json({ error: "too-many" }, 400);
  const now = nowISO();
  const cols = "id, title_en, title_ar, body_en, body_ar, pinned, published_at, created_at, updated_at" +
    (has.photo ? ", photo_url" : "") + (has.popup ? ", popup" : "") + (has.link ? ", link_url" : "") + (has.linkAr ? ", link_url_ar" : "");
  const marks = "?, ?, ?, ?, ?, ?, ?, ?, ?" + (has.photo ? ", ?" : "") + (has.popup ? ", ?" : "") + (has.link ? ", ?" : "") + (has.linkAr ? ", ?" : "");
  const vals = [uid(), f.title_en, f.title_ar, f.body_en, f.body_ar, f.pinned, f.published_at, now, now];
  if (has.photo) vals.push(f.photo_url);
  if (has.popup) vals.push(f.popup);
  if (has.link) vals.push(f.link_url);
  if (has.linkAr) vals.push(f.link_url_ar);
  await env.DB.prepare("INSERT INTO posts (" + cols + ") VALUES (" + marks + ")").bind(...vals).run();
  return null;
}

/* `save` with no id writes a new post; with one, it updates that post.
   Publishing is a date, not a flag, so "post it now" and "post it on Sunday
   morning" are the same operation. */
async function savePost(body, env) {
  const has = await postColumns(env);
  const post = objectIn(body.post);
  const f = readPost(post, has);
  if (f.error) return json({ error: f.error }, 400);
  const id = savedId(post);
  const failed = id ? await updatePost(env, id, f, has) : await insertPost(env, f, has);
  return failed || editorAnswer(env);
}

async function deletePost(body, env) {
  await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(String(body.id || "")).run();
  return editorAnswer(env);
}

async function listPosts(body, env) {
  return editorAnswer(env);
}

/* What the editor draws: every post, and its likes, comments and shares. */
async function editorAnswer(env) {
  const [posts, stats] = await Promise.all([listAll(env), postStats(env)]);
  return json({ posts: posts, stats: stats });
}

/* Likes, comments and shares per post id, for the rows in /admin's Club news.
   By prefix rather than by a list of ids: the editor lists up to MAX.posts,
   more than D1 will bind in one IN (…). Each table is read on its own and
   allowed to be missing — shares (0040) arrives after the code, as always. */
async function postStats(env) {
  const counted = async (table) => {
    try {
      const rows = await env.DB.prepare(
        "SELECT target, COUNT(*) AS n FROM " + table + " WHERE target LIKE 'post:%' GROUP BY target"
      ).all();
      const out = {};
      for (const r of rows.results || []) out[r.target.slice(5)] = r.n;
      return out;
    } catch (e) {
      console.error("feed: no " + table + " to count (" + (e && e.message) + ")");
      return {};
    }
  };
  const [likes, comments, shares] = await Promise.all(["reactions", "comments", "shares"].map(counted));
  const out = {};
  for (const id of new Set([...Object.keys(likes), ...Object.keys(comments), ...Object.keys(shares)])) {
    out[id] = { likes: likes[id] || 0, comments: comments[id] || 0, shares: shares[id] || 0 };
  }
  return out;
}

function uploadPhoto(body, env) {
  return storePhoto(env, IMG_PREFIX, body.data, "/api/feed/img");
}

const POST_ACTIONS = new Map([["save", savePost], ["delete", deletePost], ["list", listPosts], ["upload", uploadPhoto]]);

/* One route for the whole editor. */
export async function adminPosts(request, env) {
  const body = await readBody(request);
  const no = await refuseUnlessAdmin(request, env, body);
  if (no) return no;

  const run = POST_ACTIONS.get(String(body.action || "list"));
  return run ? run(body, env) : json({ error: "bad-request" }, 400);
}

/* ---------- GET /api/feed/img?id= ------------------------------------------ */

export const feedImg = (request, env) => servePhoto(request, env, IMG_PREFIX);
