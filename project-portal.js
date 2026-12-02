"use strict";
const portal = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "guest-ready-project-portal" } });
const el = (id) => document.getElementById(id);
const { escape: escapePortal, completion: portalCompletion, renderProjectItem, renderSchedule: portalSchedule } = ProjectsCore;
const token = new URLSearchParams(location.hash.slice(1)).get("t");
const portalPhotoUrls = [];

async function loadPortal() {
  if (!token || !/^[0-9a-f]{32}$/.test(token)) { el("portal-message").textContent = "This project link is invalid or unavailable."; return; }
  const { data, error } = await portal.rpc("customer_project_data", { portal_token: token });
  if (error) { el("portal-message").textContent = `Unable to load project: ${error.message}`; return; }
  if (!data) { el("portal-message").textContent = "This project link is invalid, revoked, or unavailable."; return; }
  if (!Array.isArray(data.tasks) || !Array.isArray(data.updates) || !Array.isArray(data.photos)) {
    el("portal-message").textContent = "Invalid project data received."; return;
  }
  const percent = portalCompletion(data.tasks);
  el("project-name").textContent = data.name;
  el("property-name").textContent = data.property_name;
  el("portal-overview").innerHTML = `<p><span class="badge">${escapePortal(data.status)}</span></p><div class="stats">
    <div>${escapePortal(Number(data.approved_amount).toLocaleString("en-US", { style: "currency", currency: "USD" }))}<span>Approved amount</span></div>
    <div id="portal-spending" role="status">Loading…<span>Spent toward approved amount</span></div>
    <div>${escapePortal(data.start_date)}<span>Start date</span></div><div>${escapePortal(data.end_date)}<span>Estimated completion</span></div>
    <div>${percent}%<span>Tasks completed</span></div></div><p class="progress"><span style="width:${percent}%"></span></p>`;
  portalSchedule(el("portal-schedule"), data, data.tasks);
  el("portal-tasks").innerHTML = data.tasks.map((t) => `<div class="record"><strong>${escapePortal(t.name)}</strong> <span class="badge">${escapePortal(t.status)}</span><small>${escapePortal(t.start_date)} – ${escapePortal(t.end_date)}</small><p class="multiline">${escapePortal(t.description)}</p></div>`).join("") || "<p>No customer-visible tasks yet.</p>";
  el("portal-updates").innerHTML = data.updates.map((u) => `<div class="record"><strong>${escapePortal(u.update_date)}</strong><p class="multiline">${escapePortal(u.body)}</p></div>`).join("") || "<p>No updates yet.</p>";
  el("portal-photos").innerHTML = data.photos.map((p) => `<figure><img data-photo="${escapePortal(p.id)}" alt="${escapePortal(p.caption || "Project progress")}"><figcaption>${escapePortal(p.caption)}</figcaption></figure>`).join("") || "<p>No photographs yet.</p>";
  const branding = data.branding || {};
  const contact = [branding.phone, branding.email].filter(Boolean);
  el("portal-contact").textContent = contact.length ? contact.join(" · ") : "Contact information is not currently available.";
  if (branding.logo && /^https:\/\//i.test(branding.logo)) { el("brand-logo").src = branding.logo; el("brand-logo").hidden = false; }
  el("portal-content").hidden = false; el("portal-message").textContent = "";
  const spendingResult = await portal.rpc("customer_project_spending", { portal_token: token });
  if (spendingResult.error) {
    el("portal-spending").textContent = `Spending unavailable: ${spendingResult.error.message}`;
  } else if (spendingResult.data === null) {
    el("portal-content").hidden = true;
    el("portal-message").textContent = "This project link is invalid, revoked, or unavailable.";
    return;
  } else if ((typeof spendingResult.data !== "number" && typeof spendingResult.data !== "string") ||
    String(spendingResult.data).trim() === "" || !Number.isFinite(Number(spendingResult.data)) || Number(spendingResult.data) < 0) {
    el("portal-spending").textContent = "Invalid spending total received.";
  } else {
    el("portal-spending").innerHTML = `${escapePortal(Number(spendingResult.data).toLocaleString("en-US", { style: "currency", currency: "USD" }))}<span>Spent toward approved amount</span>`;
  }
  const itemsResult = await portal.rpc("customer_project_items", { portal_token: token });
  if (itemsResult.error) {
    el("portal-items").textContent = `Project considerations are unavailable: ${itemsResult.error.message}`;
  } else if (itemsResult.data === null) {
    el("portal-content").hidden = true;
    el("portal-message").textContent = "This project link is invalid, revoked, or unavailable.";
    return;
  } else if (!Array.isArray(itemsResult.data)) {
    el("portal-items").textContent = "Invalid project considerations data received.";
  } else {
    el("portal-items").innerHTML = itemsResult.data.map((item) => `<div class="record">${renderProjectItem(item)}</div>`).join("") || "<p>No shared project considerations.</p>";
  }
  for (const photo of data.photos) {
    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/project-photo`, {
        method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
        body: JSON.stringify({ token, photoId: photo.id }), cache: "no-store",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const url = URL.createObjectURL(await response.blob()); portalPhotoUrls.push(url);
      const image = el("portal-photos").querySelector(`[data-photo="${photo.id}"]`);
      if (image) image.src = url;
    } catch (error) { el("portal-message").textContent = `One or more photographs could not be loaded: ${error.message}`; }
  }
}
window.addEventListener("pagehide", () => portalPhotoUrls.forEach((url) => URL.revokeObjectURL(url)));
window.addEventListener("hashchange", () => location.reload());
void loadPortal();
