"use strict";
const $ = (id) => document.getElementById(id);
const { escape: esc, completion, budgetCents, budgetSummary, availableSpendingTasks, groupTasksByPhase, renderSchedule, renderProjectItem, projectShareContent, validColorSettings } = ProjectsCore;
const field = (form, name) => form.elements.namedItem(name);
const projectForm = $("project-form"), taskForm = $("task-form");
const updateForm = $("update-form"), photoForm = $("photo-form"), itemForm = $("item-form");
const budgetSettingsForm = $("budget-settings-form"), budgetActualForm = $("budget-actual-form");
let properties = [], projects = [], tasks = [], updates = [], photos = [], projectItems = [];
let currentProject = null, editingProject = null, editingTask = null, editingItem = null, activeUser = null, generation = 0;
let photoUrls = [];
const defaultPresets = [...$("color-preset").options].filter((option) => option.value).map((option) => ({ name: option.textContent, color: option.value }));
let colorSettings = null, presets = defaultPresets, settingsGeneration = 0, itemsGeneration = 0;
let budgetGeneration = 0, budgetProject = null, budgetSettings = null, budgetLines = [], budgetActuals = [], sharedSpending = [], editingBudgetActual = null, editingSharedSpending = null;
let phases = [], taskPhases = [], phasesReady = false, editingPhase = null, phasesGeneration = 0;
const phaseForm = $("phase-form");

function message(text) { $("message").textContent = text; }
function showProjectSection(name) {
  const sections = $("detail-view").querySelectorAll("[data-project-section]");
  if (![...sections].some((section) => section.dataset.projectSection === name)) return;
  sections.forEach((section) => { section.hidden = section.dataset.projectSection !== name; });
  $("detail-view").querySelectorAll("[data-section]").forEach((button) => {
    if (button.dataset.section === name) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}
function clearPhotos() { photoUrls.forEach((url) => URL.revokeObjectURL(url)); photoUrls = []; $("photos").replaceChildren(); }
function clearWorkspace() {
  generation++;
  settingsGeneration++;
  itemsGeneration++;
  resetBudget();
  resetPhases();
  activeUser = null; currentProject = null; editingProject = null; editingTask = null; editingItem = null;
  properties = []; projects = []; tasks = []; updates = []; photos = []; projectItems = [];
  colorSettings = null; presets = defaultPresets; renderPresetOptions();
  $("settings-editor").hidden = true; $("preset-fields").replaceChildren(); $("preset-status").textContent = "";
  clearPhotos();
  for (const id of ["project-cards", "overview", "schedule", "backlog", "tasks", "completed-tasks", "updates", "project-items"]) $(id).replaceChildren();
  $("backlog-count").textContent = "0";
  $("backlog-nav-count").textContent = "";
  $("project-nav-name").textContent = "";
  showProjectSection("overview");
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
function listView() { $("detail-view").hidden = true; $("list-view").hidden = false; $("project-editor").hidden = true; $("settings-editor").hidden = true; currentProject = null; resetBudget(); resetPhases(); resetItem(); projectItems = []; $("project-items").replaceChildren(); clearPhotos(); }

async function loadList() {
  const version = ++generation;
  const results = await Promise.all([
    supabaseClient.from("properties").select("id, property_name").order("property_name"),
    supabaseClient.from("projects").select("*").is("archived_at", null).order("created_at", { ascending: false }),
    supabaseClient.from("project_tasks").select("project_id, status, customer_visible, start_date, end_date"),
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
  const previousPhase = currentProject?.id === id && editingTask ? field(taskForm, "phase_id").value : null;
  resetPhases();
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
  $("project-nav-name").textContent = currentProject.name;
  tasks = results[1].data; updates = results[2].data; photos = results[3].data;
  $("portal-link").value = results[4].data ? portalUrl(results[4].data) : "";
  $("overview").innerHTML = overview(currentProject, tasks);
  renderSchedule($("schedule"), currentProject, tasks, { showAssignedCrew: true });
  renderTaskLists();
  void loadPhases(id, version, previousPhase);
  $("updates").innerHTML = updates.map((u) => `<div class="record"><strong>${esc(u.update_date)}</strong><p class="multiline">${esc(u.body)}</p><button type="button" class="danger" data-delete-update="${esc(u.id)}">Delete</button></div>`).join("") || "<p>No updates yet.</p>";
  $("list-view").hidden = true; $("detail-view").hidden = false;
  projectItems = []; $("project-items").replaceChildren(); $("items-status").textContent = "Loading project considerations…";
  void loadProjectItems(id, version);
  void loadBudget(id, version);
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
function renderTaskLists() {
  const backlog = tasks.filter((t) => !t.start_date || !t.end_date);
  const scheduledTasks = tasks.filter((t) => t.start_date && t.end_date && t.status !== "Completed");
  const completedTasks = tasks.filter((t) => t.status === "Completed");
  $("backlog-count").textContent = String(backlog.length);
  $("backlog-nav-count").textContent = backlog.length ? `(${backlog.length})` : "";
  function taskRecord(t, scheduled) {
    const visibility = t.customer_visible ? (scheduled ? "Customer visible" : "Customer visible once scheduled") : "Internal";
    return `<div class="record"><strong>${esc(t.name)}</strong> <span class="badge">${esc(t.status)}</span><small>${scheduled ? `${esc(t.start_date)} – ${esc(t.end_date)} · ` : ""}${visibility}${t.assigned_crew ? ` · ${esc(t.assigned_crew)}` : ""}</small><p class="multiline">${esc(t.description)}</p><button type="button" data-edit-task="${esc(t.id)}">${scheduled ? "Edit" : "Plan / edit"}</button> <button type="button" class="danger" data-delete-task="${esc(t.id)}">Delete</button></div>`;
  }
  const renderGroups = (items, empty) => {
    if (!items.length) return `<p>${empty}</p>`;
    if (!phasesReady) return `<p>Phase grouping is loading or unavailable. See Task management for details.</p>${items.map((t) => taskRecord(t, Boolean(t.start_date && t.end_date))).join("")}`;
    return groupTasksByPhase(items, phases, taskPhases)
      .map((group) => `<div class="task-phase-group"><h4>${esc(group.name)}</h4>${group.tasks.map((t) => taskRecord(t, Boolean(t.start_date && t.end_date))).join("")}</div>`).join("");
  };
  $("backlog").innerHTML = renderGroups(backlog, "No unscheduled tasks.");
  $("tasks").innerHTML = renderGroups(scheduledTasks, "No active scheduled tasks.");
  $("completed-tasks").innerHTML = renderGroups(completedTasks, "No completed tasks yet.");
}
function resetPhases() {
  phasesGeneration++;
  phases = []; taskPhases = []; phasesReady = false; editingPhase = null;
  phaseForm.reset();
  for (const control of phaseForm.elements) control.disabled = true;
  field(taskForm, "phase_id").innerHTML = '<option value="">Unassigned</option>';
  field(taskForm, "phase_id").disabled = true;
  taskForm.querySelector('[type=submit]').disabled = true;
  $("phase-list").replaceChildren();
  $("phases-status").textContent = "Loading phases…";
}
async function loadPhases(projectId, version, selected = null) {
  const request = ++phasesGeneration;
  $("phases-status").textContent = "Loading phases…";
  try {
    const [phaseRows, assignments] = await Promise.all([
      readBudgetRows((after) => {
        let query = supabaseClient.from("project_phases").select("*").eq("project_id", projectId);
        if (after) query = query.gt("id", after);
        return query.order("id").limit(500);
      }),
      readBudgetRows((after) => {
        let query = supabaseClient.from("project_task_phases").select("id:task_id, task_id, phase_id").eq("project_id", projectId);
        if (after) query = query.gt("task_id", after);
        return query.order("task_id").limit(500);
      }),
    ]);
    if (version !== generation || request !== phasesGeneration || currentProject?.id !== projectId) return;
    if (assignments.some((a) => !tasks.some((task) => task.id === a.task_id))) throw new Error("Phase assignment references an unavailable task");
    groupTasksByPhase(tasks, phaseRows, assignments);
    phases = phaseRows.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    taskPhases = assignments; phasesReady = true;
    const select = field(taskForm, "phase_id");
    const currentSelection = selected ?? (editingTask ? assignments.find((item) => item.task_id === editingTask)?.phase_id ?? "" : select.value);
    select.innerHTML = '<option value="">Unassigned</option>' + phases.map((phase) => `<option value="${esc(phase.id)}">${esc(phase.name)}</option>`).join("");
    select.value = currentSelection;
    if (select.selectedIndex < 0) select.value = "";
    select.disabled = false;
    taskForm.querySelector('[type=submit]').disabled = false;
    for (const control of phaseForm.elements) control.disabled = false;
    $("phase-list").innerHTML = phases.map((phase) => `<div class="record"><strong>${esc(phase.name)}</strong> <button type="button" data-edit-phase="${esc(phase.id)}">Edit</button> <button type="button" class="danger" data-delete-phase="${esc(phase.id)}">Delete</button></div>`).join("") || "<p>No phases yet.</p>";
    $("phases-status").textContent = "";
    renderTaskLists();
  } catch (error) {
    if (version !== generation || request !== phasesGeneration || currentProject?.id !== projectId) return;
    phasesReady = false; phases = []; taskPhases = [];
    field(taskForm, "phase_id").disabled = true;
    taskForm.querySelector('[type=submit]').disabled = false;
    for (const control of phaseForm.elements) control.disabled = true;
    $("phases-status").textContent = `Unable to load phases. Review and apply the project phases migration: ${error.message}`;
    renderTaskLists();
  }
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
  $("task-status").textContent = "";
  field(taskForm, "color").value = presets[0].color;
  $("color-preset").value = presets[0].color.toLowerCase();
}
async function refreshDetail(success) { if (currentProject && await loadDetail(currentProject.id)) message(success); }
function formValues(form, names) { return Object.fromEntries(names.map((name) => [name, field(form, name).value.trim()])); }
function validDates(values) { if (values.end_date < values.start_date) { message("End date must be on or after the start date."); return false; } return true; }

function resetBudget() {
  budgetGeneration++;
  budgetProject = null; budgetSettings = null; budgetLines = []; budgetActuals = []; sharedSpending = [];
  editingBudgetActual = null; editingSharedSpending = null;
  for (const form of [budgetSettingsForm, budgetActualForm]) form.reset();
  for (const id of ["budget-summary", "budget-task-totals", "budget-actuals", "budget-task-options", "fee-summary"]) $(id).replaceChildren();
  $("budget-content").hidden = true; $("budget-status").textContent = ""; $("fee-status").textContent = "";
}
async function readBudgetRows(fetchPage) {
  const rows = [];
  let after = null;
  for (;;) {
    const { data, error } = await fetchPage(after);
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) throw new Error("Invalid budget data received");
    if (!data.length) return rows;
    for (const row of data) {
      if (!row.id || (after && row.id <= after)) throw new Error("Budget results were not ordered");
      after = row.id; rows.push(row);
    }
  }
}
const savingSpendingNotes = new Set();
function renderBudget() {
  const summary = budgetSummary(budgetSettings, budgetLines, budgetActuals, sharedSpending);
  const display = (amount) => amount === null ? "Not set" : money(amount / 100);
  const stat = (label, amount) => `<div>${esc(display(amount))}<span>${esc(label)}</span></div>`;
  $("budget-summary").innerHTML = `<div class="stats">
    ${stat("Internal spending budget", summary.budget)}
    ${stat("Total spent", summary.actual)}${stat("Remaining", summary.remaining)}
    </div>${summary.percent === null
      ? `<p>${summary.budget === 0 ? "Budget is zero; a percentage cannot be calculated." : "Set a budget to see the percentage used."}</p>`
      : `<p><strong>${esc(summary.percent.toFixed(1))}% of budget used${summary.remaining < 0 ? " — over budget" : ""}</strong></p><progress max="100" value="${Math.min(summary.percent, 100)}" aria-label="Budget used"></progress>`}`;
  $("budget-task-totals").innerHTML = [...summary.taskTotals].map(([taskId, total]) => {
    const task = tasks.find((entry) => entry.id === taskId);
    if (!task) throw new Error("Spending references an unavailable task");
    const percentage = summary.budget ? ` · ${(total / summary.budget * 100).toFixed(1)}% of budget` : "";
    return `<div class="record"><strong>${esc(task.name)}</strong><small>${esc(money(total / 100))}${esc(percentage)}</small></div>`;
  }).join("") || "<p>No individual task spending recorded.</p>";
  if (sharedSpending.some((entry) => entry.task_ids.length > 1)) $("budget-task-totals").innerHTML += "<p>Shared costs appear in spending history and the project total, not in individual task totals.</p>";
  if (summary.projectWide) $("budget-task-totals").innerHTML += `<div class="record"><strong>Existing project-wide spending</strong><small>${esc(money(summary.projectWide / 100))}</small></div>`;
  const checked = new Set([...$("budget-task-options").querySelectorAll('input:checked')].map((input) => input.value));
  if (editingBudgetActual) {
    const editing = budgetActuals.find((actual) => actual.id === editingBudgetActual);
    const line = editing && budgetLines.find((item) => item.id === editing.line_id);
    checked.clear();
    if (line?.task_id) checked.add(line.task_id);
  }
  const availableTasks = availableSpendingTasks(tasks, budgetLines, budgetActuals, sharedSpending, editingSharedSpending, editingBudgetActual);
  const emptyTasksMessage = !tasks.length ? "Add a task first." : editingBudgetActual ? "This existing entry is project-wide." : "All tasks already have a spending entry.";
  $("budget-task-options").innerHTML = availableTasks.map((task) => `<label><input type="checkbox" name="task_ids" value="${esc(task.id)}" ${checked.has(task.id) ? "checked" : ""} ${editingBudgetActual ? "disabled" : ""}> ${esc(task.name)}</label>`).join("") || `<p>${emptyTasksMessage}</p>`;
  const noteDrafts = new Map([...$("budget-actuals").querySelectorAll("textarea[data-note-type]")]
    .filter((input) => input.value !== decodeURIComponent(input.dataset.noteSaved))
    .map((input) => [`${input.dataset.noteType}:${input.dataset.noteId}`, input.value]));
  const noteForm = (type, entry, name) => `<form class="spending-note" data-note-form data-note-type="${esc(type)}" data-note-id="${esc(entry.id)}">
    <label>Internal note<textarea data-note-type="${esc(type)}" data-note-id="${esc(entry.id)}" data-note-saved="${esc(encodeURIComponent(entry.note ?? ""))}" aria-label="Internal note: ${esc(name)}" rows="2" maxlength="1000" placeholder="e.g. Partial payment made" ${savingSpendingNotes.has(`${currentProject.id}:${type}:${entry.id}`) ? "disabled" : ""}>${esc(noteDrafts.get(`${type}:${entry.id}`) ?? entry.note ?? "")}</textarea></label>
    <button type="submit" class="secondary" ${savingSpendingNotes.has(`${currentProject.id}:${type}:${entry.id}`) ? "disabled" : ""}>Save note</button> <span role="status" aria-live="polite"></span></form>`;
  const oldEntries = budgetActuals.map((actual) => {
    const line = budgetLines.find((entry) => entry.id === actual.line_id);
    const task = tasks.find((entry) => entry.id === line.task_id);
    const fee = budgetCents(actual.fee);
    const name = task ? task.name : "Existing project-wide spending";
    return `<div class="record"><strong>${esc(name)}</strong><small>Cost ${esc(money(budgetCents(actual.amount) / 100))} + fee ${esc(money(fee / 100))} = ${esc(money((budgetCents(actual.amount) + fee) / 100))}</small><label class="spending-paid"><input type="checkbox" data-paid-type="legacy" data-paid-id="${esc(actual.id)}" aria-label="Paid: ${esc(name)}" ${actual.paid ? "checked" : ""}> Paid</label><button type="button" data-edit-budget-actual="${esc(actual.id)}">Edit</button> <button type="button" class="danger" data-delete-budget-actual="${esc(actual.id)}">Delete</button>${noteForm("legacy", actual, name)}</div>`;
  });
  const sharedEntries = sharedSpending.map((entry) => {
    const names = entry.task_ids.map((id) => {
      const task = tasks.find((item) => item.id === id);
      if (!task) throw new Error("Shared spending references an unavailable task");
      return task.name;
    });
    const label = names.length > 1 ? `Shared: ${names.join(", ")}` : names[0];
    const fee = budgetCents(entry.fee);
    return `<div class="record"><strong>${esc(label)}</strong><small>Cost ${esc(money(budgetCents(entry.amount) / 100))} + fee ${esc(money(fee / 100))} = ${esc(money((budgetCents(entry.amount) + fee) / 100))}${names.length > 1 ? " · counted once; not split among tasks" : ""}</small><label class="spending-paid"><input type="checkbox" data-paid-type="shared" data-paid-id="${esc(entry.id)}" aria-label="Paid: ${esc(label)}" ${entry.paid ? "checked" : ""}> Paid</label><button type="button" data-edit-shared="${esc(entry.id)}">Edit</button> <button type="button" class="danger" data-delete-shared="${esc(entry.id)}">Delete</button>${noteForm("shared", entry, label)}</div>`;
  });
  $("budget-actuals").innerHTML = [...oldEntries, ...sharedEntries].join("") || "<p>No spending recorded.</p>";
}
async function loadBudget(projectId, version, { refreshSettings = false } = {}) {
  if (budgetProject !== projectId) { resetBudget(); budgetProject = projectId; refreshSettings = true; }
  const request = ++budgetGeneration;
  $("budget-status").textContent = "Loading budget…";
  $("fee-summary").replaceChildren(); $("fee-status").textContent = "Loading fees…";
  try {
    const [settings, lines, actuals, groups, links, fees, payments, notes] = await Promise.all([
      supabaseClient.from("project_budgets").select("*").eq("project_id", projectId).maybeSingle(),
      readBudgetRows((after) => {
        let query = supabaseClient.from("project_budget_lines").select("*").eq("project_id", projectId);
        if (after) query = query.gt("id", after);
        return query.order("id").limit(500);
      }),
      readBudgetRows((after) => {
        let query = supabaseClient.from("project_budget_actuals").select("*, project_budget_lines!inner(project_id)").eq("project_budget_lines.project_id", projectId);
        if (after) query = query.gt("id", after);
        return query.order("id").limit(500);
      }),
      readBudgetRows((after) => {
        let query = supabaseClient.from("project_shared_spending").select("*").eq("project_id", projectId);
        if (after) query = query.gt("id", after);
        return query.order("id").limit(500);
      }),
      readBudgetRows((after) => {
        let query = supabaseClient.from("project_shared_spending_tasks").select("*").eq("project_id", projectId);
        if (after) query = query.gt("id", after);
        return query.order("id").limit(500);
      }),
      readBudgetRows((after) => {
        let query = supabaseClient.from("project_legacy_spending_fees").select("*").eq("project_id", projectId);
        if (after) query = query.gt("id", after);
        return query.order("id").limit(500);
      }),
      readBudgetRows((after) => {
        let query = supabaseClient.from("project_spending_paid").select("*").eq("project_id", projectId);
        if (after) query = query.gt("id", after);
        return query.order("id").limit(500);
      }),
      readBudgetRows((after) => {
        let query = supabaseClient.from("project_spending_notes").select("*").eq("project_id", projectId);
        if (after) query = query.gt("id", after);
        return query.order("id").limit(500);
      }),
    ]);
    if (version !== generation || request !== budgetGeneration || currentProject?.id !== projectId) return;
    if (settings.error) throw new Error(settings.error.message);
    if (fees.some((fee) => !actuals.some((actual) => actual.id === fee.id))) throw new Error("Fee references an unavailable spending entry");
    budgetSettings = settings.data; budgetLines = lines;
    if (payments.some((payment) => payment.legacy_actual_id ? !actuals.some((actual) => actual.id === payment.legacy_actual_id) : !groups.some((group) => group.id === payment.shared_spending_id))) throw new Error("Payment status references an unavailable spending entry");
    if (notes.some((note) => note.legacy_actual_id ? !actuals.some((actual) => actual.id === note.legacy_actual_id) : !groups.some((group) => group.id === note.shared_spending_id))) throw new Error("Note references an unavailable spending entry");
    budgetActuals = actuals.map((actual) => ({ ...actual, fee: fees.find((fee) => fee.id === actual.id)?.fee ?? "0", paid: payments.some((payment) => payment.legacy_actual_id === actual.id), note: notes.find((note) => note.legacy_actual_id === actual.id)?.note ?? "" }));
    if (links.some((link) => !groups.some((group) => group.id === link.spending_id))) throw new Error("Shared spending task references an unavailable entry");
    sharedSpending = groups.map((group) => ({ ...group, task_ids: links.filter((link) => link.spending_id === group.id).map((link) => link.task_id), paid: payments.some((payment) => payment.shared_spending_id === group.id), note: notes.find((note) => note.shared_spending_id === group.id)?.note ?? "" }));
    if (refreshSettings) {
      field(budgetSettingsForm, "cost_budget").value = settings.data?.cost_budget ?? "";
    }
    renderBudget();
    const totalFees = budgetSummary(budgetSettings, budgetLines, budgetActuals, sharedSpending).totalFees;
    $("fee-summary").innerHTML = `<div class="stats"><div>${esc(money(totalFees / 100))}<span>Total fees</span></div></div>`;
    $("fee-status").textContent = "";
    $("budget-content").hidden = false;
    $("budget-status").textContent = settings.data ? "" : "Set an internal cost budget to see budget remaining.";
  } catch (error) {
    if (version !== generation || request !== budgetGeneration || currentProject?.id !== projectId) return;
    $("budget-content").hidden = true;
    $("fee-summary").replaceChildren();
    $("fee-status").textContent = `Unable to load fees: ${error.message}`;
    $("budget-status").textContent = `Unable to load budget. Review and apply the project budget, shared spending, spending fees, spending paid, and spending notes migrations if not installed: ${error.message}`;
  }
}

function clearBudgetActualForm() {
  budgetActualForm.reset();
  $("budget-task-options").querySelectorAll('input[type="checkbox"]').forEach((input) => { input.checked = false; });
  editingBudgetActual = null; editingSharedSpending = null;
}
$("cancel-budget-actual").onclick = () => { clearBudgetActualForm(); renderBudget(); };
budgetSettingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentProject) return;
  const values = formValues(budgetSettingsForm, ["cost_budget"]);
  try {
    if (budgetSettings && budgetCents(budgetSettings.contingency) > budgetCents(values.cost_budget)) throw new Error("The new budget is below an existing contingency reserve. The reserve was preserved; increase the budget or ask for help updating the reserve.");
    budgetCents(values.cost_budget);
  } catch (error) { $("budget-status").textContent = error.message; return; }
  const projectId = currentProject.id, version = generation;
  const button = budgetSettingsForm.querySelector('[type=submit]'); button.disabled = true;
  const { error } = budgetSettings
    ? await supabaseClient.from("project_budgets").update(values).eq("project_id", projectId).select("project_id").single()
    : await supabaseClient.from("project_budgets").insert({ project_id: projectId, ...values }).select("project_id").single();
  button.disabled = false;
  if (currentProject?.id !== projectId || generation !== version) return;
  if (error) { $("budget-status").textContent = `Unable to save budget: ${error.message}`; return; }
  await loadBudget(projectId, version, { refreshSettings: true });
  if (!$("budget-content").hidden) $("budget-status").textContent = "Budget saved.";
});
budgetActualForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentProject) return;
  const projectId = currentProject.id, version = generation;
  const values = formValues(budgetActualForm, ["amount", "fee"]);
  if (!values.fee) values.fee = "0";
  const taskIds = [...$("budget-task-options").querySelectorAll('input:checked')].map((input) => input.value);
  if (!editingBudgetActual && (!taskIds.length || taskIds.some((id) => !tasks.some((task) => task.id === id)))) {
    $("budget-status").textContent = "Select at least one task."; return;
  }
  try { if (budgetCents(values.amount) <= 0) throw new Error("Actual cost must be greater than zero."); budgetCents(values.fee); }
  catch (error) { $("budget-status").textContent = error.message; return; }
  const button = budgetActualForm.querySelector('[type=submit]'); button.disabled = true;
  const result = editingBudgetActual
    ? await supabaseClient.rpc("admin_save_project_legacy_spending_with_fee", { target_project: projectId, spending_id: editingBudgetActual, spending_amount: values.amount, spending_fee: values.fee })
    : await supabaseClient.rpc("admin_save_project_shared_spending_with_fee", { target_project: projectId, spending_id: editingSharedSpending, task_ids: taskIds, spending_amount: values.amount, spending_fee: values.fee });
  button.disabled = false;
  if (currentProject?.id !== projectId || generation !== version) return;
  if (result.error) {
    $("budget-status").textContent = `Unable to save spending: ${result.error.message}`;
    return;
  }
  clearBudgetActualForm(); await loadBudget(projectId, version);
});
$("budget-actuals").addEventListener("submit", async (event) => {
  const form = event.target;
  if (!form.matches("form[data-note-form]")) return;
  event.preventDefault();
  if (!currentProject) return;
  const { noteType: type, noteId: id } = form.dataset;
  const entry = (type === "legacy" ? budgetActuals : type === "shared" ? sharedSpending : []).find((item) => item.id === id);
  const status = form.querySelector('[role="status"]');
  if (!entry) { status.textContent = "Spending entry not found. Reload and try again."; return; }
  const input = form.querySelector("textarea"), button = form.querySelector('button[type="submit"]');
  const note = input.value, projectId = currentProject.id, version = generation;
  const key = `${projectId}:${type}:${id}`;
  if (savingSpendingNotes.has(key)) return;
  savingSpendingNotes.add(key);
  input.disabled = true; button.disabled = true; status.textContent = "Saving…";
  try {
    const { data, error } = await supabaseClient.rpc("admin_save_project_spending_note", {
      target_project: projectId, spending_id: id, spending_type: type, note_text: note,
    });
    if (error) throw new Error(error.message);
    if (data !== note) throw new Error("The saved note was not returned.");
    if (currentProject?.id !== projectId || generation !== version) return;
    const currentEntry = (type === "legacy" ? budgetActuals : sharedSpending).find((item) => item.id === id);
    if (currentEntry) currentEntry.note = note;
    await loadBudget(projectId, version);
    if (currentProject?.id !== projectId || generation !== version) return;
    const currentForm = [...$("budget-actuals").querySelectorAll("form[data-note-form]")]
      .find((item) => item.dataset.noteType === type && item.dataset.noteId === id);
    if (currentForm) {
      currentForm.querySelector("textarea").dataset.noteSaved = encodeURIComponent(note);
      currentForm.querySelector('[role="status"]').textContent = $("budget-content").hidden ? "Note saved, but the budget could not be reloaded." : "Note saved.";
    }
  } catch (error) {
    if (currentProject?.id === projectId && generation === version) {
      const currentForm = [...$("budget-actuals").querySelectorAll("form[data-note-form]")]
        .find((item) => item.dataset.noteType === type && item.dataset.noteId === id);
      if (currentForm) currentForm.querySelector('[role="status"]').textContent = `Unable to save note: ${error.message}`;
      else $("budget-status").textContent = `Unable to save note: ${error.message}`;
    }
  } finally {
    savingSpendingNotes.delete(key);
    if (currentProject?.id === projectId && generation === version) {
      const currentForm = [...$("budget-actuals").querySelectorAll("form[data-note-form]")]
        .find((item) => item.dataset.noteType === type && item.dataset.noteId === id);
      if (currentForm) {
        currentForm.querySelector("textarea").disabled = false;
        currentForm.querySelector('button[type="submit"]').disabled = false;
      }
    }
  }
});
$("budget-actuals").addEventListener("change", async (event) => {
  const input = event.target;
  const type = input.dataset.paidType;
  if (!["legacy", "shared"].includes(type) || !currentProject) return;
  const entry = (type === "legacy" ? budgetActuals : sharedSpending).find((item) => item.id === input.dataset.paidId);
  if (!entry) {
    input.checked = false;
    $("budget-status").textContent = "Spending entry not found. Reload the budget and try again.";
    return;
  }
  const desired = input.checked, previous = entry.paid;
  const projectId = currentProject.id, version = generation;
  const checkboxes = [...$("budget-actuals").querySelectorAll('input[data-paid-type]')];
  checkboxes.forEach((checkbox) => { checkbox.disabled = true; });
  $("budget-status").textContent = "Saving payment status…";
  try {
    const { data, error } = await supabaseClient.rpc("admin_set_project_spending_paid", {
      target_project: projectId, spending_id: entry.id, spending_type: type, is_paid: desired,
    });
    if (error) throw new Error(error.message);
    if (data !== desired) throw new Error("The updated payment status was not returned.");
    if (currentProject?.id !== projectId || generation !== version) return;
    await loadBudget(projectId, version);
    if (currentProject?.id === projectId && generation === version && !$("budget-content").hidden) {
      $("budget-status").textContent = desired ? "Marked paid." : "Marked unpaid.";
    }
  } catch (error) {
    if (currentProject?.id !== projectId || generation !== version) return;
    input.checked = previous;
    $("budget-status").textContent = `Unable to save payment status: ${error.message}`;
  } finally {
    checkboxes.forEach((checkbox) => { checkbox.disabled = false; });
  }
});
$("budget-actuals").addEventListener("click", async (event) => {
  const shared = sharedSpending.find((item) => item.id === (event.target.dataset.editShared || event.target.dataset.deleteShared));
  if (shared && currentProject) {
    if (event.target.dataset.editShared) {
      editingBudgetActual = null; editingSharedSpending = shared.id;
      renderBudget();
      $("budget-task-options").querySelectorAll("input").forEach((input) => { input.checked = shared.task_ids.includes(input.value); });
      field(budgetActualForm, "amount").value = shared.amount;
      field(budgetActualForm, "fee").value = shared.fee;
      budgetActualForm.scrollIntoView({ behavior: "smooth" }); field(budgetActualForm, "amount").focus(); return;
    }
    if (!confirm("Delete this spending entry?")) return;
    const projectId = currentProject.id, version = generation;
    const { error } = await supabaseClient.rpc("admin_delete_project_shared_spending", { target_project: projectId, spending_id: shared.id });
    if (currentProject?.id !== projectId || generation !== version) return;
    if (error) { $("budget-status").textContent = `Unable to delete spending: ${error.message}`; return; }
    if (editingSharedSpending === shared.id) clearBudgetActualForm();
    await loadBudget(projectId, version); return;
  }
  const actual = budgetActuals.find((item) => item.id === (event.target.dataset.editBudgetActual || event.target.dataset.deleteBudgetActual));
  if (!actual || !currentProject) return;
  if (event.target.dataset.editBudgetActual) {
    editingBudgetActual = actual.id; editingSharedSpending = null;
    renderBudget();
    $("budget-status").textContent = "Editing an existing entry: its task cannot be changed here.";
    field(budgetActualForm, "amount").value = actual.amount;
    field(budgetActualForm, "fee").value = actual.fee;
    budgetActualForm.scrollIntoView({ behavior: "smooth" }); field(budgetActualForm, "amount").focus(); return;
  }
  if (!confirm("Delete this actual cost?")) return;
  const projectId = currentProject.id, version = generation;
  const { error } = await supabaseClient.from("project_budget_actuals").delete().eq("id", actual.id).select("id").single();
  if (currentProject?.id !== projectId || generation !== version) return;
  if (error) { $("budget-status").textContent = `Unable to delete actual cost: ${error.message}`; return; }
  if (editingBudgetActual === actual.id) clearBudgetActualForm();
  await loadBudget(projectId, version);
});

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
$("project-cards").addEventListener("click", async (e) => { if (e.target.dataset.open) { resetTask(); resetItem(); showProjectSection("overview"); message(""); await loadDetail(e.target.dataset.open); } });
$("detail-view").querySelector(".project-nav").addEventListener("click", (e) => {
  const button = e.target.closest("button[data-section]");
  if (button) showProjectSection(button.dataset.section);
});
$("add-backlog-task").onclick = () => { showProjectSection("tasks"); field(taskForm, "name").focus(); };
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
function resetPhaseForm() { phaseForm.reset(); editingPhase = null; }
$("cancel-phase").onclick = resetPhaseForm;
phaseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentProject || !phasesReady) return;
  const name = field(phaseForm, "name").value.trim();
  if (!name) { $("phases-status").textContent = "Enter a phase name."; return; }
  const projectId = currentProject.id, version = generation;
  const button = phaseForm.querySelector('[type=submit]'); button.disabled = true;
  const result = editingPhase
    ? await supabaseClient.from("project_phases").update({ name }).eq("id", editingPhase).eq("project_id", projectId).select("id").single()
    : await supabaseClient.from("project_phases").insert({ name, project_id: projectId }).select("id").single();
  button.disabled = false;
  if (currentProject?.id !== projectId || generation !== version) return;
  if (result.error) { $("phases-status").textContent = `Unable to save phase: ${result.error.message}`; return; }
  resetPhaseForm(); await loadPhases(projectId, version);
});
$("phase-list").addEventListener("click", async (event) => {
  const phase = phases.find((item) => item.id === (event.target.dataset.editPhase || event.target.dataset.deletePhase));
  if (!phase || !currentProject) return;
  if (event.target.dataset.editPhase) {
    editingPhase = phase.id; field(phaseForm, "name").value = phase.name; field(phaseForm, "name").focus(); return;
  }
  if (taskPhases.some((assignment) => assignment.phase_id === phase.id)) {
    $("phases-status").textContent = "Move tasks out of this phase before deleting it."; return;
  }
  if (!confirm(`Delete the phase "${phase.name}"?`)) return;
  const projectId = currentProject.id, version = generation;
  const { error } = await supabaseClient.from("project_phases").delete().eq("id", phase.id).eq("project_id", projectId).select("id").single();
  if (currentProject?.id !== projectId || generation !== version) return;
  if (error) { $("phases-status").textContent = `Unable to delete phase: ${error.message}`; return; }
  if (editingPhase === phase.id) resetPhaseForm();
  await loadPhases(projectId, version);
});
taskForm.addEventListener("submit", async (e) => {
  e.preventDefault(); if (!currentProject) return;
  $("task-status").textContent = "";
  const values = formValues(taskForm, ["name", "description", "start_date", "end_date", "assigned_crew", "color", "status"]);
  values.customer_visible = field(taskForm, "customer_visible").checked;
  values.project_id = currentProject.id;
  if (!values.name) { $("task-status").textContent = "Enter a task name."; return; }
  if (Boolean(values.start_date) !== Boolean(values.end_date)) { $("task-status").textContent = "Enter both task dates, or leave both blank for the planning backlog."; return; }
  if (values.start_date && values.end_date < values.start_date) { $("task-status").textContent = "End date must be on or after the start date."; return; }
  values.start_date = values.start_date || null;
  values.end_date = values.end_date || null;
  const button = taskForm.querySelector('[type=submit]'); button.disabled = true;
  const projectId = currentProject.id, version = generation;
  let result;
  try {
    result = phasesReady
      ? await supabaseClient.rpc("admin_save_project_task_with_phase", { target_project: projectId, task_id: editingTask, task_data: values, selected_phase: field(taskForm, "phase_id").value || null })
      : editingTask ? await supabaseClient.from("project_tasks").update(values).eq("id", editingTask).eq("project_id", projectId).select("id").single() : await supabaseClient.from("project_tasks").insert(values).select("id").single();
  } catch (error) {
    if (currentProject?.id === projectId && generation === version) $("task-status").textContent = `Unable to save task: ${error.message}`;
    return;
  } finally { button.disabled = false; }
  if (currentProject?.id !== projectId || generation !== version) return;
  if (result.error) {
    if (!values.start_date && result.error.code === "23502") $("task-status").textContent = "Unable to save an unscheduled task. The project backlog SQL migration must be reviewed and applied first.";
    else $("task-status").textContent = `Unable to save task: ${result.error.message}`;
    return;
  }
  if (!result.data) { $("task-status").textContent = "Unable to save task: no saved task was returned."; return; }
  resetTask(); await refreshDetail("Task saved.");
});
async function handleTaskClick(e) {
  const edit = tasks.find((t) => t.id === e.target.dataset.editTask);
  if (edit) {
    editingTask = edit.id;
    for (const name of ["name", "description", "start_date", "end_date", "assigned_crew", "color", "status"]) field(taskForm, name).value = edit[name] ?? "";
    field(taskForm, "color").dispatchEvent(new Event("input"));
    field(taskForm, "customer_visible").checked = edit.customer_visible;
    field(taskForm, "phase_id").value = taskPhases.find((entry) => entry.task_id === edit.id)?.phase_id ?? "";
    showProjectSection("tasks"); taskForm.scrollIntoView({ behavior: "smooth" }); field(taskForm, "name").focus(); return;
  }
  const id = e.target.dataset.deleteTask;
  if (!id || !confirm("Delete this task?")) return;
  if (budgetProject === currentProject.id && sharedSpending.some((entry) => entry.task_ids.includes(id))) {
    message("This task is included in shared spending. Edit or delete that spending entry before deleting the task."); return;
  }
  const taskLines = budgetProject === currentProject.id ? budgetLines.filter((line) => line.task_id === id) : [];
  if (taskLines.length) {
    if (taskLines.some((line) => budgetCents(line.allocation) !== 0 || budgetActuals.some((actual) => actual.line_id === line.id))) {
      message("This task has budget records. Remove its spending first; existing nonzero allocations must be reviewed before the task can be deleted."); return;
    }
    if (!confirm("This task has empty budget records. Delete those empty records too?")) return;
    const projectId = currentProject.id;
    const { error: lineError } = await supabaseClient.from("project_budget_lines").delete().eq("project_id", projectId).in("id", taskLines.map((line) => line.id)).eq("allocation", 0);
    if (currentProject?.id !== projectId) return;
    if (lineError) { showError("Unable to remove empty budget records", lineError); return; }
  }
  const { error } = await supabaseClient.from("project_tasks").delete().eq("id", id).eq("project_id", currentProject.id);
  if (error) {
    if (error.code === "23503") message("Unable to delete task because it has budget records. Review its spending and shared costs before deleting it.");
    else showError("Unable to delete task", error);
    return;
  }
  resetTask(); await refreshDetail("Task deleted.");
}
$("tasks").addEventListener("click", handleTaskClick);
$("backlog").addEventListener("click", handleTaskClick);
$("completed-tasks").addEventListener("click", handleTaskClick);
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
