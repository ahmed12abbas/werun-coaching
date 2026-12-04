/**
 * The counts beside each article on /tips, against a running site.
 *
 *   node tools/dev.js                  (in one terminal)
 *   node tools/smoke-shares.js         (in another)
 *
 * Two members share an article (one of them twice), one likes it and one
 * comments, and the editor's list says 1 like, 1 comment, 2 shares. Nobody
 * logged out can count a share, and an article that is not out cannot be
 * shared. The articles are put back as they were.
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
    const m = /werun_s=([^;]*)/.exec(res.headers.get("set-cookie") || "");
    if (m) it.cookie = m[1] ? "werun_s=" + m[1] : "";
    let data = null;
    try {
      data = await res.json();
    } catch (e) {}
    return { status: res.status, data };
  };
  return it;
}

function check(name, ok, detail) {
  console.log((ok ? "PASS " : "FAIL ") + name + (ok || !detail ? "" : "  -> " + JSON.stringify(detail)));
  if (!ok) failures++;
}

(async () => {
  const stamp = Date.now().toString(36);
  const pw = "correct-horse-" + stamp;
  const a = who();
  const b = who();
  const anon = who();
  await a.call("POST", "/api/auth/signup", { name: "Sharer", email: "sh-a+" + stamp + "@example.invalid", password: pw });
  await b.call("POST", "/api/auth/signup", { name: "Other", email: "sh-b+" + stamp + "@example.invalid", password: pw });

  const tips = (body) => anon.call("POST", "/api/tips-admin", Object.assign({ password: ADMIN }, body));
  const before = (await tips({})).data;
  const id = "sh" + stamp;
  const draft = "shd" + stamp;
  const extra = [
    { id: id, feed: true, en: { title: "Share me " + stamp, body: "x" }, ar: { title: "", body: "" } },
    { id: draft, feed: false, en: { title: "Draft " + stamp, body: "x" }, ar: { title: "", body: "" } },
  ];
  let r = await tips({ save: { liveId: before.liveId, articles: extra.concat(before.articles) } });
  check("two articles go in", r.status === 200 && r.data.articles.some((x) => x.id === id), r.status);

  const target = "tip:" + id;
  r = await anon.call("POST", "/api/shares", { target });
  check("logged out cannot count a share", r.status === 401, r.status);
  r = await a.call("POST", "/api/shares", { target: "tip:" + draft });
  check("a draft cannot be shared", r.status === 404, r.status);
  r = await a.call("POST", "/api/shares", { target: "slot:1:2026-01-01" });
  check("only articles and news posts are counted", r.status === 400, r.status);

  r = await a.call("POST", "/api/shares", { target });
  check("a member shares it", r.status === 200, r);
  await a.call("POST", "/api/shares", { target });
  await b.call("POST", "/api/shares", { target });
  await a.call("POST", "/api/reactions", { target, emoji: "💜" });
  await b.call("POST", "/api/comments", { action: "add", target, text: "Thanks coach" });

  r = await tips({});
  const s = r.data && r.data.stats && r.data.stats[id];
  check("the editor counts 1 like, 1 comment, 2 shares", s && s.likes === 1 && s.comments === 1 && s.shares === 2, s);
  check("…and zeros for one nobody has seen", r.data.stats[draft] && r.data.stats[draft].shares === 0, r.data.stats[draft]);

  r = await tips({ save: { liveId: before.liveId, articles: before.articles } });
  check("the articles are back as they were", r.status === 200 && r.data.articles.length === before.articles.length, r.status);

  // The same three counts on /admin's Club news.
  const news = (body) => anon.call("POST", "/api/admin/posts", Object.assign({ password: ADMIN }, body));
  r = await news({ action: "save", post: { title_en: "Share news " + stamp, body_en: "x", publish: true } });
  const post = r.data && (r.data.posts || []).find((p) => p.title_en === "Share news " + stamp);
  check("a news post goes up", !!post, r.status);
  const pt = "post:" + post.id;
  await a.call("POST", "/api/shares", { target: pt });
  await a.call("POST", "/api/shares", { target: pt });
  await b.call("POST", "/api/reactions", { target: pt, emoji: "🔥" });
  await a.call("POST", "/api/reactions", { target: pt, emoji: "👍" });
  await a.call("POST", "/api/comments", { action: "add", target: pt, text: "Great" });
  r = await news({ action: "list" });
  const ps = r.data && r.data.stats && r.data.stats[post.id];
  check("Club news counts 2 likes, 1 comment, 1 share", ps && ps.likes === 2 && ps.comments === 1 && ps.shares === 1, ps);
  r = await news({ action: "delete", id: post.id });
  check("the news post is taken back out", r.status === 200 && !(r.data.posts || []).some((p) => p.id === post.id), r.status);

  console.log(failures ? "\n" + failures + " failed" : "\nall passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
