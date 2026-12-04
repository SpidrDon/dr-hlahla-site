// Admin inbox: sign in with an approved email + password, then read form submissions.
// Accounts live in the ADMIN_USERS env var (email:salt:scryptHash, comma separated);
// sessions are signed with ADMIN_SECRET. Neither is stored in this repository.
import { getStore } from "@netlify/blobs";
import { scryptSync, timingSafeEqual, createHmac } from "node:crypto";

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const users = () => Object.fromEntries((process.env.ADMIN_USERS || "").split(",").filter(Boolean).map(u => { const [e, salt, hash] = u.split(":"); return [e.toLowerCase(), { salt, hash }]; }));
const sign = v => createHmac("sha256", process.env.ADMIN_SECRET || "").update(v).digest("base64url");
const sleep = ms => new Promise(r => setTimeout(r, ms));

function checkPassword(email, password) {
  const u = users()[email];
  if (!u || !password) return false;
  const got = scryptSync(String(password), u.salt, 32), want = Buffer.from(u.hash, "hex");
  return want.length === got.length && timingSafeEqual(got, want);
}
function readToken(req) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const [body, mac] = t.split(".");
  if (!body || !mac || sign(body) !== mac) return null;
  const [email, exp] = Buffer.from(body, "base64url").toString().split("|");
  return Number(exp) > Date.now() && users()[email] ? email : null;
}

export default async (req) => {
  if (!process.env.ADMIN_SECRET || !process.env.ADMIN_USERS) return json({ error: "Admin login is not set up." }, 503);
  if (req.method === "POST" && !new URL(req.url).searchParams.has("prefs")) {
    let b; try { b = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
    const email = String(b.email || "").trim().toLowerCase();
    if (!checkPassword(email, b.password)) { await sleep(1500); return json({ error: "Email or password is incorrect." }, 401); }
    const body = Buffer.from(`${email}|${Date.now() + 12 * 3600e3}`).toString("base64url");
    return json({ token: `${body}.${sign(body)}`, email });
  }
  const who = readToken(req);
  if (!who) return json({ error: "Please sign in again." }, 401);

  // Notification preferences, one record per admin account.
  const prefs = getStore({ name: "admin-prefs", consistency: "strong" });
  const ready = { email: !!process.env.NOTIFY_EMAIL_READY, sms: !!process.env.NOTIFY_SMS_READY };
  if (new URL(req.url).searchParams.has("prefs")) {
    if (req.method === "PUT") {
      let b; try { b = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
      const phone = String(b.phone || "").replace(/[^\d+ ]/g, "").trim().slice(0, 20);
      const rec = { email: b.email === true, sms: b.sms === true, phone, updated: new Date().toISOString() };
      await prefs.setJSON(who, rec);
      return json({ ok: true, prefs: rec, ready });
    }
    const rec = (await prefs.get(who, { type: "json" })) || { email: true, sms: false, phone: "" };
    return json({ prefs: rec, ready });
  }
  const store = getStore({ name: "inbox", consistency: "strong" });
  const { blobs } = await store.list();
  const keys = blobs.map(b => b.key).sort().reverse().slice(0, 500);
  const items = (await Promise.all(keys.map(k => store.get(k, { type: "json" })))).filter(Boolean);
  return json({ email: who, items });
};

export const config = { path: "/api/admin" };
