// Runs automatically on every verified Netlify Forms submission (event-triggered function).
// Keeps a private copy in Netlify Blobs so the admin inbox on the site can show it.
import { getStore } from "@netlify/blobs";

export default async (req) => {
  let body;
  try { body = await req.json(); } catch { return new Response("bad request", { status: 400 }); }
  const p = body?.payload;
  if (!p?.id) return new Response("no payload", { status: 400 });
  const { ip, user_agent, referrer, ...data } = p.data || {};
  const rec = { id: p.id, form: p.form_name || "", created: p.created_at || new Date().toISOString(), data };
  await getStore({ name: "inbox", consistency: "strong" }).setJSON(`${rec.created}_${rec.id}`, rec);
  return new Response("ok");
};
