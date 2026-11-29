// Client reviews for dhlahlawebsite: GET lists public reviews, POST adds or updates one.
// One review per email address: posting again with the same email updates that review.
// Emails are stored privately and never returned to the browser.
import { getStore } from "@netlify/blobs";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const line = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const validEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const pub = r => ({ id: r.id, name: `${r.first} ${r.last}`, org: r.org || "", service: r.service || "", stars: r.stars, text: r.text, date: r.created, edited: !!r.updated });

async function keyFor(email) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export default async (req) => {
  const store = getStore({ name: "reviews", consistency: "strong" });

  if (req.method === "GET") {
    const { blobs } = await store.list();
    const all = (await Promise.all(blobs.map(b => store.get(b.key, { type: "json" })))).filter(Boolean);
    all.sort((a, b) => String(b.created).localeCompare(String(a.created)));
    return json({ reviews: all.slice(0, 300).map(pub) });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  if (body.website) return json({ ok: true }); // honeypot: bots fill this, people never see it

  const first = line(body.first, 40), last = line(body.last, 40), email = line(body.email, 120).toLowerCase();
  const org = line(body.org, 80), service = line(body.service, 80);
  const text = String(body.text ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 800);
  const stars = Number(body.stars);

  if (!first || !last || !validEmail(email)) return json({ error: "Please add your first name, surname and a valid email address." }, 400);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return json({ error: "Please choose a star rating." }, 400);
  if (text.length < 10) return json({ error: "Please write a few words about your experience." }, 400);
  if (body.consent !== true) return json({ error: "Please agree that your review may be shown on the website." }, 400);

  const key = await keyFor(email);
  const prev = await store.get(key, { type: "json" });
  const now = new Date().toISOString();
  const rec = { id: key.slice(0, 12), first, last, email, org, service, stars, text, created: prev?.created || now, updated: prev ? now : null };
  await store.setJSON(key, rec);
  return json({ ok: true, updated: !!prev, review: pub(rec) });
};

export const config = { path: "/api/reviews" };
