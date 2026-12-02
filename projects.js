"use strict";
const $ = (id) => document.getElementById(id);
const { escape: esc, completion, renderSchedule, renderProjectItem, projectShareContent, validColorSettings } = ProjectsCore;
const field = (form, name) => form.elements.namedItem(name);
const projectForm = $("project-form"), taskForm = $("task-form");
const updateForm = $("update-form"), photoForm = $("photo-form"), itemForm = $("item-form");
let properties = [], projects = [], tasks = [], updates = [], photos = [], projectItems = [];
let currentProject = null, editingProject = null, editingTask = null, editingItem = null, activeUser = null, generation = 0;
let photoUrls = [];
const defaultPresets = [...$("color-preset").options].filter((option) => option.value).map((option) => ({ name: option.textContent, color: option.value }));
let colorSettings = null, presets = defaultPresets, settingsGeneration = 0, itemsGeneration = 0;

function message(text) { $("message").textContent = text; }
function clearPhotos() { photoUrls.forEach((url) => URL.revokeObjectURL(url)); photoUrls = []; $("photos").replaceChildren(); }
function clearWorkspace() {
  generation++;
  settingsGeneration++;
  itemsGeneration++;
  activeUser = null; currentProject = null; editingProject = null; editingTask = null; editingItem = null;
  properties = []; projects = []; tasks = []; updates = []; photos = []; projectItems = [];
  colorSettings = null; presets = defaultPresets; renderPresetOptions();
  $("settings-editor").hidden = true; $("preset-fields").replaceChildren(); $("preset-status").textContent = "";
  clearPhotos();
  for (const id of ["project-cards", "overview", "schedule", "tasks", "updates", "project-items"]) $(id).replaceChildren();
  for (const form of [projectForm, taskForm, updateForm, photoForm, itemForm]) form.reset();
  $("items-status").textContent = "";
  $("portal-link").value = "";
  $("workspace").hidden = true; $("login").hidden = false; $("password").value = "";
}
function showError(context, error) { message(`${context}: ${error.message || error}`); }
function renderPresetOptions() {
  const select = $("color-preset");
  select.innerHTML = presets.map((preset) => `<option value="${esc(preset.color)}">${esc(preset.name)}</option>`).join("") + '<option value="">Custom</option>';
  const color = field(taskForm, "color").value.toLowerCase();
  select.value = presets.some((preset) => preset.color.toLowerCase() === color) ? color : "";
}
async function loadColorSettings() {
  const version = ++settingsGeneration, user = activeUser;
  const { data, error } = await supabaseClient.rpc("admin_get_project_color_settings");
  if (version !== settingsGeneration || !user || user !== activeUser) return false;
  if (error || !validColorSettings(data)) {
    colorSettings = null; presets = defaultPresets; renderPresetOptions();
    $("preset-status").textContent = error
      ? `Project color settings unavailable; built-in presets are shown. Review and run the project color settings migration: ${error.message}`
      : "Project color settings are invalid; built-in presets are shown.";
    return false;
  }
  colorSettings = data; presets = data.presets; renderPresetOptions();
  $("preset-status").textContent = "";
  return true;
}
function renderSettings() {
  $("preset-fields").innerHTML = presets.map((preset, index) => `<div class="preset-row">
    <label>Preset ${index + 1} name <input class="preset-name" maxlength="120" required value="${esc(preset.name)}"></label>
    <label>Color <input class="preset-color" type="color" required value="${esc(preset.color)}" aria-label="Preset ${index + 1} color"></label>
  </div>`).join("");
}
function money(value) { return Number(value).toLocaleString("en-US", { style: "currency", currency: "USD" }); }
function overview(project, projectTasks) {
  const percent = completion(projectTasks);
  return `<h3>${esc(project.name)}</h3><p>${esc(project.property_name)} · <span class="badge">${esc(project.status)}</span></p>
    ${project.description ? `<p class="multiline">${esc(project.description)}</p>` : ""}
    <div class="stats"><div>${esc(money(project.approved_amount))}<span>Approved amount</span></div><div>${esc(project.start_date)}<span>Start date</span></div><div>${esc(project.end_date)}<span>Estimated completion</span></div><div>${percent}%<span>Customer-visible tasks completed</span></div></div><p class="progress"><span style="width:${percent}%"></span></p>`;
}
function renderCards() {
  $("project-cards").innerHTML = projects.map((project) => `<article class="card">${overview(project, project.tasks)}<button type="button" data-open="${esc(project.id)}">Open project</button></article>`).join("") || "<p>No active projects yet.</p>";
}
function resetProjectForm(project = null) {
  projectForm.reset(); editingProject = project?.id || null;
  field(projectForm, "property_id").innerHTML = '<option value="">Select a property</option>' + properties.map((p) => `<option value="${esc(p.id)}">${esc(p.property_name)}</option>`).join("");
  if (project) for (const name of ["property_id", "name", "description", "start_date", "end_date", "approved_amount", "status"]) field(projectForm, name).value = project[name];
  $("project-form-title").textContent = project ? "Edit project" : "New project";
}
function listView() { $("detail-view").hidden = true; $("list-view").hidden = false; $("project-editor").hidden = true; $("settings-editor").hidden = true; currentProject = null; resetItem(); projectItems = []; $("project-items").replaceChildren(); clearPhotos(); }

async function loadList() {
  const version = ++generation;
  const results = await Promise.all([
    supabaseClient.from("properties").select("id, property_name").order("property_name"),
    supabaseClient.from("projects").select("*").is("archived_at", null).order("created_at", { ascending: false }),
    supabaseClient.from("project_tasks").select("project_id, status, customer_visible"),
  ]);
  if (version !== generation) return false;
  const failure = results.find((result) => result.error);
  if (failure) { $("workspace").hidden = true; showError("Unable to load projects", failure.error); return false; }
  properties = results[0].data; const allTasks = results[2].data;
  projects = results[1].data.map((p) => ({ ...p, property_name: properties.find((item) => item.id === p.property_id)?.property_name || "Property unavailable", tasks: allTasks.filter((t) => t.project_id === p.id) }));
  renderCards(); $("login").hidden = true; $("workspace").hidden = false; message("");
  await loadColorSettings();
  if (version !== generation) return false;
  return true;
}
async function loadDetail(id) {
  const version = ++generation;
  const results = await Promise.all([
    supabaseClient.from("projects").select("*").eq("id", id).is("archived_at", null).maybeSingle(),
    supabaseClient.from("project_tasks").select("*").eq("project_id", id).order("start_date"),
    supabaseClient.from("project_updates").select("*").eq("project_id", id).order("update_date", { ascending: false }).order("created_at", { ascending: false }),
    supabaseClient.from("project_photos").select("*").eq("project_id", id).order("created_at", { ascending: false }),
    supabaseClient.rpc("admin_project_portal_link", { target_project: id, action: "get" }),
  ]);
  if (version !== generation) return false;
  const failure = results.find((result) => result.error);
  if (failure) { showError("Unable to load project", failure.error); return false; }
  if (!results[0].data) { message("Project is unavailable or archived."); listView(); await loadList(); return false; }
  currentProject = { ...results[0].data, property_name: properties.find((p) => p.id === results[0].data.property_id)?.property_name || "Property unavailable" };
  tasks = results[1].data; updates = results[2].data; photos = results[3].data;
  $("portal-link").value = results[4].data ? portalUrl(results[4].data) : "";
  $("overview").innerHTML = overview(currentProject, tasks);
  renderSchedule($("schedule"), currentProject, tasks, { showAssignedCrew: true });
  $("tasks").innerHTML = tasks.map((t) => `<div class="record"><strong>${esc(t.name)}</strong> <span class="badge">${esc(t.status)}</span><small>${esc(t.start_date)} – ${esc(t.end_date)} · ${t.customer_visible ? "Customer visible" : "Internal"}${t.assigned_crew ? ` · ${esc(t.assigned_crew)}` : ""}</small><p class="multiline">${esc(t.description)}</p><button type="button" data-edit-task="${esc(t.id)}">Edit</button> <button type="button" class="danger" data-delete-task="${esc(t.id)}">Delete</button></div>`).join("") || "<p>No tasks yet.</p>";
  $("updates").innerHTML = updates.map((u) => `<div class="record"><strong>${esc(u.update_date)}</strong><p class="multiline">${esc(u.body)}</p><button type="button" class="danger" data-delete-update="${esc(u.id)}">Delete</button></div>`).join("") || "<p>No updates yet.</p>";
  $("list-view").hidden = true; $("detail-view").hidden = false;
  projectItems = []; $("project-items").replaceChildren(); $("items-status").textContent = "Loading project considerations…";
  void loadProjectItems(id, version);
  clearPhotos();
  $("photos").innerHTML = photos.map((p) => `<figure><img data-photo="${esc(p.id)}" alt="${esc(p.caption || "Project progress")}"><figcaption>${esc(p.caption)}</figcaption><button type="button" class="danger" data-delete-photo="${esc(p.id)}">Delete</button></figure>`).join("") || "<p>No photographs yet.</p>";
  for (const photo of photos) {
    const result = await supabaseClient.storage.from("project-photos").download(photo.object_path);
    if (version !== generation) return false;
    if (result.error) { showError("Unable to load photograph", result.error); continue; }
    const url = URL.createObjectURL(result.data); photoUrls.push(url);
    const image = $("photos").querySelector(`[data-photo="${photo.id}"]`);
    if (image) image.src = url;
  }
  return true;
}
function portalUrl(token) {
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1" || location.protocol === "file:";
  const url = new URL(local ? "project-portal.html" : "p", location.href);
  url.hash = `t=${token}`;
  return url.href;
}
function resetItem() { itemForm.reset(); editingItem = null; }
async function loadProjectItems(projectId, version) {
  const itemVersion = ++itemsGeneration;
  const { data, error } = await supabaseClient.from("project_items").select("*").eq("project_id", projectId).order("updated_at", { ascending: false }).order("id");
  if (version !== generation || itemVersion !== itemsGeneration || currentProject?.id !== projectId) return;
  if (error || !Array.isArray(data)) {
    $("items-status").textContent = error ? `Unable to load project considerations: ${error.message}` : "Invalid project considerations data received.";
    return;
  }
  projectItems = data;
  $("items-status").textContent = "";
  $("project-items").innerHTML = data.map((item) => `<div class="record">${renderProjectItem(item)}<small>${item.customer_visible ? "Shared with customer" : "Internal only"}</small><button type="button" data-edit-item="${esc(item.id)}">Edit</button> <button type="button" class="danger" data-delete-item="${esc(item.id)}">Delete</button></div>`).join("") || "<p>No project considerations yet.</p>";
}
function resetTask() {
  taskForm.reset(); editingTask = null;
  field(taskForm, "color").value = presets[0].color;
  $("color-preset").value = presets[0].color.toLowerCase();
}
async function refreshDetail(success) { if (currentProject && await loadDetail(currentProject.id)) message(success); }
function formValues(form, names) { return Object.fromEntries(names.map((name) => [name, field(form, name).value.trim()])); }
function validDates(values) { if (values.end_date < values.start_date) { message("End date must be on or after the start date."); return false; } return true; }

$("login").addEventListener("submit", async (event) => {
  event.preventDefault();
  const { error } = await supabaseClient.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
  if (error) showError("Sign in failed", error);
});
supabaseClient.auth.onAuthStateChange((_event, session) => {
  if (!session) { clearWorkspace(); return; }
  if (activeUser !== session.user.id) {
    clearWorkspace(); activeUser = session.user.id;
    setTimeout(async () => {
      const { data, error } = await supabaseClient.rpc("get_current_app_access");
      if (!activeUser || activeUser !== session.user.id) return;
      if (error || !data?.[0]?.active || data[0].role !== "admin") {
        $("login").hidden = true;
        message(error ? `Unable to verify access: ${error.message}` : "Active administrator access is required.");
        return;
      }
      await loadList();
    }, 0);
  }
});
$("new-project").onclick = () => { resetProjectForm(); $("settings-editor").hidden = true; $("project-editor").hidden = false; $("project-editor").scrollIntoView(); };
$("open-settings").onclick = async () => {
  if (!await loadColorSettings()) return;
  renderSettings(); $("project-editor").hidden = true; $("settings-editor").hidden = false;
  $("settings-editor").scrollIntoView({ behavior: "smooth" });
};
$("cancel-settings").onclick = () => { $("settings-editor").hidden = true; $("preset-fields").replaceChildren(); };
$("settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!colorSettings) { $("preset-status").textContent = "Reload settings before saving."; return; }
  const nextPresets = [...$("preset-fields").querySelectorAll(".preset-row")].map((row) => ({
    name: row.querySelector(".preset-name").value.trim(),
    color: row.querySelector(".preset-color").value,
  }));
  if (!validColorSettings({ revision: colorSettings.revision, presets: nextPresets })) {
    $("preset-status").textContent = "Enter a name and color for each of the six presets."; return;
  }
  const button = $("settings-form").querySelector('[type=submit]');
  button.disabled = true;
  const user = activeUser, version = settingsGeneration;
  const { data, error } = await supabaseClient.rpc("admin_save_project_color_settings", {
    next_presets: nextPresets, expected_revision: colorSettings.revision,
  });
  button.disabled = false;
  if (user !== activeUser || version !== settingsGeneration) return;
  if (error || !validColorSettings(data)) {
    $("preset-status").textContent = error ? `Unable to save settings: ${error.message}` : "Invalid settings response; reload before saving.";
    return;
  }
  colorSettings = data; presets = data.presets; renderPresetOptions();
  $("settings-editor").hidden = true; $("preset-fields").replaceChildren();
  $("preset-status").textContent = "Project settings saved. Existing tasks were not changed.";
});
$("cancel-project").onclick = () => { $("project-editor").hidden = true; if (currentProject) { $("list-view").hidden = true; $("detail-view").hidden = false; } };
$("back-projects").onclick = async () => { generation++; listView(); resetTask(); await loadList(); };
$("project-cards").addEventListener("click", async (e) => { if (e.target.dataset.open) { resetTask(); resetItem(); message(""); await loadDetail(e.target.dataset.open); } });
$("edit-project").onclick = () => { resetProjectForm(currentProject); $("detail-view").hidden = true; $("list-view").hidden = false; $("project-editor").hidden = false; $("project-editor").scrollIntoView(); };
projectForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const values = formValues(projectForm, ["property_id", "name", "description", "start_date", "end_date", "approved_amount", "status"]);
  if (!values.name || !validDates(values)) { if (!values.name) message("Enter a project name."); return; }
  const button = projectForm.querySelector('[type=submit]'); button.disabled = true;
  const result = editingProject ? await supabaseClient.from("projects").update(values).eq("id", editingProject).select("id").single() : await supabaseClient.from("projects").insert(values).select("id").single();
  button.disabled = false;
  if (result.error) { showError("Unable to save project", result.error); return; }
  const id = result.data.id;
  if (await loadList()) { $("project-editor").hidden = true; await loadDetail(id); message("Project saved."); }
});
$("archive-project").onclick = async () => {
  if (!currentProject || !confirm("Archive this project and revoke its customer link?")) return;
  const { error } = await supabaseClient.rpc("admin_archive_project", { target_project: currentProject.id });
  if (error) { showError("Unable to archive project", error); return; }
  listView(); if (await loadList()) message("Project archived and customer link revoked.");
};
$("color-preset").onchange = (e) => { if (e.target.value) field(taskForm, "color").value = e.target.value; };
field(taskForm, "color").oninput = (e) => {
  const color = e.target.value.toLowerCase();
  $("color-preset").value = [...$("color-preset").options].some((option) => option.value === color) ? color : "";
};
$("cancel-task").onclick = resetTask;
taskForm.addEventListener("submit", async (e) => {
  e.preventDefault(); if (!currentProject) return;
  const values = formValues(taskForm, ["name", "description", "start_date", "end_date", "assigned_crew", "color", "status"]);
  values.customer_visible = field(taskForm, "customer_visible").checked;
  values.project_id = currentProject.id;
  if (!values.name || !validDates(values)) { if (!values.name) message("Enter a task name."); return; }
  const button = taskForm.querySelector('[type=submit]'); button.disabled = true;
  const result = editingTask ? await supabaseClient.from("project_tasks").update(values).eq("id", editingTask).eq("project_id", currentProject.id).select("id").single() : await supabaseClient.from("project_tasks").insert(values).select("id").single();
  button.disabled = false;
  if (result.error) { showError("Unable to save task", result.error); return; }
  resetTask(); await refreshDetail("Task saved.");
});
$("tasks").addEventListener("click", async (e) => {
  const edit = tasks.find((t) => t.id === e.target.dataset.editTask);
  if (edit) {
    editingTask = edit.id;
    for (const name of ["name", "description", "start_date", "end_date", "assigned_crew", "color", "status"]) field(taskForm, name).value = edit[name];
    field(taskForm, "color").dispatchEvent(new Event("input"));
    field(taskForm, "customer_visible").checked = edit.customer_visible; taskForm.scrollIntoView({ behavior: "smooth" }); return;
  }
  const id = e.target.dataset.deleteTask;
  if (!id || !confirm("Delete this task?")) return;
  const { error } = await supabaseClient.from("project_tasks").delete().eq("id", id).eq("project_id", currentProject.id);
  if (error) { showError("Unable to delete task", error); return; }
  resetTask(); await refreshDetail("Task deleted.");
});
$("cancel-item").onclick = resetItem;
itemForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentProject) return;
  const projectId = currentProject.id;
  const values = formValues(itemForm, ["category", "title", "description", "response", "status", "target_date"]);
  if (!values.title) { $("items-status").textContent = "Enter a title."; return; }
  values.target_date = values.target_date || null;
  values.customer_visible = field(itemForm, "customer_visible").checked;
  values.project_id = projectId;
  const button = itemForm.querySelector('[type=submit]'); button.disabled = true;
  const result = editingItem
    ? await supabaseClient.from("project_items").update(values).eq("id", editingItem).eq("project_id", projectId).select("id").single()
    : await supabaseClient.from("project_items").insert(values).select("id").single();
  button.disabled = false;
  if (currentProject?.id !== projectId) return;
  if (result.error) { $("items-status").textContent = `Unable to save entry: ${result.error.message}`; return; }
  resetItem(); await loadProjectItems(projectId, generation);
});
$("project-items").addEventListener("click", async (event) => {
  const item = projectItems.find((entry) => entry.id === event.target.dataset.editItem);
  if (item) {
    editingItem = item.id;
    for (const name of ["category", "title", "description", "response", "status", "target_date"]) field(itemForm, name).value = item[name] || "";
    field(itemForm, "customer_visible").checked = item.customer_visible;
    itemForm.scrollIntoView({ behavior: "smooth" }); return;
  }
  const id = event.target.dataset.deleteItem;
  if (!id || !currentProject || !confirm("Delete this project consideration?")) return;
  const projectId = currentProject.id;
  const { error } = await supabaseClient.from("project_items").delete().eq("id", id).eq("project_id", projectId).select("id").single();
  if (currentProject?.id !== projectId) return;
  if (error) { $("items-status").textContent = `Unable to delete entry: ${error.message}`; return; }
  if (editingItem === id) resetItem();
  await loadProjectItems(projectId, generation);
});
updateForm.addEventListener("submit", async (e) => {
  e.preventDefault(); if (!currentProject) return;
  const values = formValues(updateForm, ["update_date", "body"]);
  if (!values.body) { message("Enter an update."); return; }
  const button = updateForm.querySelector("button"); button.disabled = true;
  const { error } = await supabaseClient.from("project_updates").insert({ ...values, project_id: currentProject.id });
  button.disabled = false;
  if (error) { showError("Unable to post update", error); return; }
  updateForm.reset(); await refreshDetail("Update posted.");
});
$("updates").addEventListener("click", async (e) => {
  const id = e.target.dataset.deleteUpdate;
  if (!id || !confirm("Delete this update?")) return;
  const { error } = await supabaseClient.from("project_updates").delete().eq("id", id).eq("project_id", currentProject.id);
  if (error) { showError("Unable to delete update", error); return; }
  await refreshDetail("Update deleted.");
});
photoForm.addEventListener("submit", async (e) => {
  e.preventDefault(); if (!currentProject) return;
  const file = field(photoForm, "photo").files[0];
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10485760) { message("Choose a JPEG, PNG or WebP photo up to 10 MB."); return; }
  const button = photoForm.querySelector("button"); button.disabled = true;
  const projectId = currentProject.id;
  const path = `${projectId}/${crypto.randomUUID()}`;
  const upload = await supabaseClient.storage.from("project-photos").upload(path, file, { contentType: file.type });
  if (upload.error) { button.disabled = false; showError("Unable to upload photo", upload.error); return; }
  const insert = await supabaseClient.from("project_photos").insert({ project_id: projectId, object_path: path, caption: field(photoForm, "caption").value.trim() });
  if (insert.error) {
    const cleanup = await supabaseClient.storage.from("project-photos").remove([path]);
    button.disabled = false;
    message(`Unable to save photo: ${insert.error.message}${cleanup.error ? `; uploaded file cleanup failed: ${cleanup.error.message} (${path})` : ""}`);
    return;
  }
  button.disabled = false; photoForm.reset(); await refreshDetail("Photo uploaded.");
});
$("photos").addEventListener("click", async (e) => {
  const photo = photos.find((p) => p.id === e.target.dataset.deletePhoto);
  if (!photo || !confirm("Delete this photograph?")) return;
  const removed = await supabaseClient.storage.from("project-photos").remove([photo.object_path]);
  if (removed.error) { showError("Unable to remove photograph file", removed.error); return; }
  const result = await supabaseClient.from("project_photos").delete().eq("id", photo.id).eq("project_id", currentProject.id);
  if (result.error) { showError("File removed, but photograph record could not be deleted", result.error); return; }
  await refreshDetail("Photograph deleted.");
});
async function linkAction(action) {
  if (!currentProject) return;
  const { data, error } = await supabaseClient.rpc("admin_project_portal_link", { target_project: currentProject.id, action });
  if (error) { showError("Unable to manage customer link", error); return; }
  $("portal-link").value = data ? portalUrl(data) : "";
  message(action === "revoke" ? "Customer link revoked." : "Customer link generated. Copy it to share.");
}
$("generate-link").onclick = () => { if (!$("portal-link").value || confirm("Regenerate the link and revoke the existing link?")) void linkAction("generate"); };
$("revoke-link").onclick = () => { if (confirm("Revoke the customer link?")) void linkAction("revoke"); };
$("copy-link").onclick = async () => {
  if (!$("portal-link").value) { message("Generate a customer link first."); return; }
  try { await navigator.clipboard.writeText($("portal-link").value); message("Customer link copied."); }
  catch { $("portal-link").select(); message("Clipboard unavailable. Select and copy the link manually."); }
};
$("copy-email-link").onclick = async () => {
  const url = $("portal-link").value;
  if (!url) { message("Generate a customer link first."); return; }
  const content = projectShareContent(url);
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("Rich-text clipboard unavailable");
    await navigator.clipboard.write([new ClipboardItem({
      "text/html": new Blob([content.html], { type: "text/html" }),
      "text/plain": new Blob([content.text], { type: "text/plain" }),
    })]);
    message("Email hyperlink copied. Paste it into a rich-text email.");
  } catch {
    try {
      await navigator.clipboard.writeText(content.text);
      message("Rich-text copying unavailable. A message with the link was copied instead.");
    } catch {
      $("portal-link").select();
      message("Clipboard unavailable. Select and copy the link manually.");
    }
  }
};
$("copy-text-link").onclick = async () => {
  const url = $("portal-link").value;
  if (!url) { message("Generate a customer link first."); return; }
  try { await navigator.clipboard.writeText(projectShareContent(url).text); message("Text message with project link copied."); }
  catch { $("portal-link").select(); message("Clipboard unavailable. Select and copy the link manually."); }
};
