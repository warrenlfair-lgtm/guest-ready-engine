import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !key) throw new Error("Missing Supabase server configuration");
const client = createClient(url, key, { auth: { persistSession: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers });
  let input: { token?: unknown; photoId?: unknown };
  try { input = await request.json(); } catch { return new Response("Invalid request", { status: 400, headers }); }
  if (typeof input.token !== "string" || !/^[0-9a-f]{32}$/.test(input.token) ||
      typeof input.photoId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.photoId)) {
    return new Response("Invalid request", { status: 400, headers });
  }
  const params = { portal_token: input.token, photo_id: input.photoId };
  const { data: path, error } = await client.rpc("project_portal_photo_path", params);
  if (error) { console.error("Photo authorization failed", error.message); return new Response("Photo unavailable", { status: 503, headers }); }
  if (!path) return new Response("Photo unavailable", { status: 404, headers });
  const { data: photo, error: downloadError } = await client.storage.from("project-photos").download(path);
  if (downloadError || !photo) { console.error("Photo download failed", downloadError?.message); return new Response("Photo unavailable", { status: 503, headers }); }
  const { data: stillAllowed, error: recheckError } = await client.rpc("project_portal_photo_path", params);
  if (recheckError) { console.error("Photo recheck failed", recheckError.message); return new Response("Photo unavailable", { status: 503, headers }); }
  if (stillAllowed !== path) return new Response("Photo unavailable", { status: 404, headers });
  return new Response(photo, { headers: { ...headers, "Content-Type": photo.type || "application/octet-stream" } });
});
