// Run with JavaScriptCore: jsc tests/project_phases.test.js
function assert(value, message) { if (!value) throw new Error(message); }
load("projects-core.js");
const source = readFile("projects.js");
const setupSql = readFile("supabase_setup_project_phases.sql");
const fixSql = readFile("supabase_fix_project_phase_assignment.sql");
const functionBody = (sql) => sql.slice(sql.indexOf("RETURNS UUID LANGUAGE plpgsql"), sql.indexOf("\n$$;", sql.indexOf("RETURNS UUID LANGUAGE plpgsql")) + 4);
assert(functionBody(setupSql) === functionBody(fixSql), "Fresh and corrective migrations use the same save function");
assert(fixSql.includes("ON CONFLICT ON CONSTRAINT project_task_phases_pkey"), "Conflict target does not collide with task_id parameter");
const start = source.indexOf("function renderTaskLists()");
const end = source.indexOf("function resetPhases()", start);
assert(start >= 0 && end > start, "Task list renderer exists");
const ids = ["backlog-count", "backlog-nav-count", "backlog", "tasks", "completed-tasks"];
const elements = Object.fromEntries(ids.map((id) => [id, { textContent: "", innerHTML: "" }]));
const tasks = [
  { id: "a", name: "Floor", status: "Pending", start_date: "2026-01-01", end_date: "2026-01-02", customer_visible: true, description: "" },
  { id: "b", name: "Paint", status: "Pending", start_date: null, end_date: null, customer_visible: false, description: "" },
  { id: "c", name: "Finish", status: "Completed", start_date: "2026-01-03", end_date: "2026-01-04", customer_visible: false, description: "" },
  { id: "d", name: "Other", status: "Pending", start_date: "2026-01-01", end_date: "2026-01-02", customer_visible: false, description: "" },
];
const phases = [{ id: "p", name: "Phase <1>" }];
const assignments = [{ task_id: "a", phase_id: "p" }, { task_id: "b", phase_id: "p" }, { task_id: "c", phase_id: "p" }];
new Function("$", "tasks", "phases", "taskPhases", "phasesReady", "esc", "groupTasksByPhase", `${source.slice(start, end)}; renderTaskLists();`)(
  (id) => elements[id], tasks, phases, assignments, true, ProjectsCore.escape, ProjectsCore.groupTasksByPhase,
);
assert(elements.tasks.innerHTML.includes("Phase &lt;1&gt;") && elements.tasks.innerHTML.includes("Floor") && elements.tasks.innerHTML.includes("Unassigned") && elements.tasks.innerHTML.includes("Other"), "Scheduled tasks grouped and names escaped");
assert(elements.backlog.innerHTML.includes("Phase &lt;1&gt;") && elements.backlog.innerHTML.includes("Paint"), "Backlog grouped");
assert(elements["completed-tasks"].innerHTML.includes("Phase &lt;1&gt;") && elements["completed-tasks"].innerHTML.includes("Finish"), "Completed tasks grouped");
assert(elements["backlog-count"].textContent === "1", "Backlog count unchanged");
const submitStart = source.indexOf('taskForm.addEventListener("submit",');
const submitEnd = source.indexOf("async function handleTaskClick(", submitStart);
assert(submitStart >= 0 && submitEnd > submitStart, "Task submit handler exists");
let submit, rpcArgs, reset = 0, refreshed = 0;
const button = { disabled: false };
const values = { name: "Floor", description: "", start_date: "2026-01-01", end_date: "2026-01-02", assigned_crew: "", color: "#2563eb", status: "Pending" };
const fields = { phase_id: { value: "p" }, customer_visible: { checked: true } };
const taskForm = { addEventListener(type, callback) { submit = callback; }, querySelector() { return button; } };
const taskStatus = { textContent: "" };
let result = { data: "a", error: null }, networkFailure = false;
new Function("$", "taskForm", "currentProject", "phasesReady", "editingTask", "generation", "formValues", "field", "message", "validDates", "supabaseClient", "showError", "resetTask", "refreshDetail",
  source.slice(submitStart, submitEnd))(
  (id) => { assert(id === "task-status", "Task form status"); return taskStatus; }, taskForm, { id: "project" }, true, "a", 1, () => ({ ...values }), (form, name) => fields[name],
  (text) => { throw new Error(text); }, () => true,
  { rpc: async (name, args) => { assert(name === "admin_save_project_task_with_phase", "Task and phase saved atomically"); rpcArgs = args; if (networkFailure) throw new Error("Network error"); return result; } },
  () => { throw new Error("Save failed"); }, () => { reset++; }, async () => { refreshed++; },
);
async function run() {
  await submit({ preventDefault() {} });
  assert(rpcArgs.task_id === "a" && rpcArgs.target_project === "project" && rpcArgs.selected_phase === "p", "Correct task phase selected");
  assert(rpcArgs.task_data.name === "Floor" && rpcArgs.task_data.customer_visible === true, "Task fields retained");
  assert(reset === 1 && refreshed === 1 && !button.disabled, "Successful save refreshes tasks");
  fields.phase_id.value = "";
  await submit({ preventDefault() {} });
  assert(rpcArgs.selected_phase === null, "Tasks can be returned to unassigned");
  result = { data: null, error: { message: 'column reference "task_id" is ambiguous' } };
  await submit({ preventDefault() {} });
  assert(taskStatus.textContent.includes("ambiguous") && reset === 2 && !button.disabled, "Database errors remain visible and preserve task form");
  networkFailure = true;
  await submit({ preventDefault() {} });
  assert(taskStatus.textContent.includes("Network error") && !button.disabled, "Network errors are visible and form is re-enabled");
  print("Project phase view tests passed");
}
run().catch((error) => { throw error; });
