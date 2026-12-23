// Run with JavaScriptCore: jsc tests/reconciliation_report.test.js
function assert(value, message) { if (!value) throw new Error(message); }
const source = readFile("reconciliation-report.js");
const stylesheet = readFile("styles.css");
const migration = readFile("supabase_setup_reconciliation_report_hidden_items.sql");
assert(/ENABLE ROW LEVEL SECURITY/.test(migration) && /is_active_app_admin\(\)/.test(migration)
  && /REVOKE ALL ON FUNCTION/.test(migration), "Hidden item migration restricts access to admins");
assert(/\.reports-dashboard-cards\.hidden\s*\{[^}]*display\s*:\s*none\s*;/.test(stylesheet),
  "Hidden report dashboard overrides its grid display");
const workspaceStart = source.indexOf("async function showReconciliationReportWorkspace(");
const start = source.indexOf("async function readReconciliationPages(");
const end = source.indexOf("async function loadReconciliationReport(", start);
assert(workspaceStart >= 0 && start > workspaceStart && end > start, "Report functions found");
function workspaceHarness() {
  const element = () => ({
    classes: new Set(), textContent: "", innerHTML: "",
    replaceChildren() {},
    classList: {
      owner: null,
      toggle(name, force) { if (force) this.owner.classes.add(name); else this.owner.classes.delete(name); },
      add(name) { this.owner.classes.add(name); },
      remove(name) { this.owner.classes.delete(name); },
    },
  });
  const elements = {};
  for (const id of ["reconciliationReportWorkspace", "reportsDashboardCards", "reconciliationResults",
    "reconciliationStatus", "reconciliationProperty", "reconciliationDialog", "chemicalReportWorkspace",
    "reconciliationTaskWorkspace", "reconciliationTaskCard", "reconciliationBatchResult"]) {
    elements[id] = element();
    elements[id].classList.owner = elements[id];
  }
  let loads = 0;
  const show = new Function("reconciliationElement", "loadReport",
    `let reconciliationGeneration = 0, reconciliationRows = [], reconciliationPreviewTaskId = null, isProtectedAccessUnlocked = true;
     const reconciliationSelection = new Set(), renderReconciliationBatchResult = () => {};
     const isAdminUser = () => true;
     const loadReconciliationReport = loadReport;
     ${source.slice(workspaceStart, start)}
     return showReconciliationReportWorkspace;`,
  )((id) => elements[id], async () => { loads++; });
  return { elements, show, loads: () => loads };
}
let originalProperties = [{ id: "original" }], originalReservations = [{ id: "original" }];
const helpers = new Function(
  "initialProperties", "initialReservations", "isReservationActive", "normalizeDateKey", "getServiceTypeDisplayLabel",
  "isTaskReconciled", "isSdsReconciled", "shouldShowReconcileForTask", "getTaskBillingAmount", "shouldShowSdsReconcileForTask", "getSdsBillingAmount",
  `let properties = initialProperties, reservations = initialReservations;
   ${source.slice(start, end)}
   return { readReconciliationPages, reconciliationCandidates, current: () => ({ properties, reservations }) };`,
)(
  originalProperties, originalReservations, (r) => r.status !== "cancelled", (date) => date,
  (service) => service || "Manual", (task) => task.invoiced === true, (task) => task.same_day_surcharge_reconciled === true,
  (task) => task.adminTask, (task) => task.adminAmount, (task) => task.adminSds, (task) => task.adminSdsAmount,
);
const task = (id, changes = {}) => ({
  id, property_id: "p", service_date: "2026-01-02", service_type: "Manual", adminTask: true, adminAmount: 100,
  adminSds: false, adminSdsAmount: 0, ...changes,
});
const record = (t, taskEligible = true, sdsEligible = false, taskAmount = 100, sdsAmount = 0) =>
  ({ task: t, task_eligible: taskEligible, surcharge_eligible: sdsEligible, task_amount: taskAmount, surcharge_amount: sdsAmount });
const actionStart = source.indexOf("async function reconcileReportItem(");
const actionEnd = source.indexOf('\nreconciliationElement("reconciliationBackBtn")', actionStart);
assert(actionStart >= 0 && actionEnd > actionStart, "Reconciliation action found");
function actionHarness(options = {}) {
  const status = { textContent: "" }, message = { textContent: "" }, title = { textContent: "" }, confirm = { textContent: "" };
  const dialog = {
    showModal() {}, addEventListener(_name, listener) { this.listener = listener; },
    closeWith(value) { this.returnValue = value; this.listener(); },
  };
  let calls = 0;
  const rpc = async () => { calls++; return { error: options.error || null }; };
  const client = {
    rpc,
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { id: "a" }, error: null }) }) }) }),
  };
  const action = new Function(
    "reconciliationElement", "isAdminUser", "toMoney", "supabaseClient", "loadReport",
    `let reconciliationBusy = false, reconciliationGeneration = 1, isProtectedAccessUnlocked = true, cleaningTasks = [];
     const loadReconciliationReport = async () => { reconciliationGeneration++; await loadReport(); };
     const renderTaskViews = () => {}, refreshBillingCard = () => {};
     ${source.slice(actionStart, actionEnd)}
     return reconcileReportItem;`,
  )((id) => ({ reconciliationDialog: dialog, reconciliationDialogMessage: message, reconciliationDialogTitle: title,
    reconciliationDialogConfirm: confirm, reconciliationStatus: status })[id],
    () => true, (value) => `$${value}`, client,
    async () => { status.textContent = options.loadError || ""; });
  return { action, dialog, status, calls: () => calls };
}
function reportControlsHarness(options = {}) {
  const status = { textContent: "" }, title = { textContent: "" }, message = { textContent: "" }, confirm = { textContent: "" };
  const element = () => ({
    innerHTML: "", classes: new Set(), scrollIntoView() {},
    classList: { owner: null, add(name) { this.owner.classes.add(name); }, remove(name) { this.owner.classes.delete(name); } },
  });
  const report = element(), preview = element(), card = element();
  for (const item of [report, preview, card]) item.classList.owner = item;
  const dialog = {
    showModal() {}, addEventListener(_name, listener) { this.listener = listener; },
    closeWith(value) { this.returnValue = value; this.listener(); },
  };
  const calls = [];
  const client = {
    rpc: async (name, args) => { calls.push({ name, args }); return { error: options.error || null }; },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: options.task || null, error: options.fetchError || null }) }) }) }),
  };
  const controls = new Function("reconciliationElement", "supabaseClient", "loadReport",
    `let reconciliationBusy = false, reconciliationGeneration = 1, reconciliationPreviewTaskId = null, isProtectedAccessUnlocked = true, cleaningTasks = [];
     const isAdminUser = () => true;
     const loadReconciliationReport = async () => { reconciliationGeneration++; await loadReport(); };
     const renderTaskCard = (task) => "task card " + task.id;
     ${source.slice(source.indexOf("async function setReconciliationItemHidden("), actionEnd)}
     return { setReconciliationItemHidden, openReconciliationTask, tasks: () => cleaningTasks };`,
  )((id) => ({
    reconciliationDialog: dialog, reconciliationDialogMessage: message, reconciliationDialogTitle: title, reconciliationDialogConfirm: confirm,
    reconciliationStatus: status, reconciliationReportWorkspace: report, reconciliationTaskWorkspace: preview,
    reconciliationTaskCard: card,
  })[id], client, async () => { status.textContent = options.loadError || ""; });
  return { ...controls, status, dialog, calls, report, preview, card };
}
function renderHarness(rows, showHidden) {
  const elements = {
    reconciliationStart: { value: "" }, reconciliationEnd: { value: "" },
    reconciliationProperty: { value: "" }, reconciliationShowHidden: { checked: showHidden },
    reconciliationResults: { innerHTML: "" }, reconciliationSelectionCount: {}, reconcileSelectedBtn: {},
    removeSelectedBtn: {}, reconciliationRefreshBtn: {},
  };
  new Function("reconciliationElement", "rows",
    `const reconciliationRows = rows, escapeHtml = (value) => String(value), toMoney = (value) => "$" + value;
     const reconciliationSelection = new Set(), reconciliationRowKey = (row) => row.id + ":" + row.type;
     let reconciliationBusy = false;
     ${source.slice(source.indexOf("function renderReconciliationReport()"), actionStart)}
     renderReconciliationReport();`,
  )((id) => elements[id], rows);
  return elements.reconciliationResults.innerHTML;
}
function batchHarness(rows, options = {}) {
  const status = { textContent: "" }, title = {}, message = {}, confirm = {};
  const workspace = { classList: { contains: () => false } };
  const dialog = { showModal() {}, addEventListener(_name, listener) { this.listener = listener; },
    closeWith(value) { this.returnValue = value; this.listener(); } };
  const calls = [], refreshed = [], views = [];
  const supabase = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { error: args.target_task_id === options.failId ? { message: "Charge changed" } : null };
    },
    from: () => ({ select: () => ({ eq: (_column, id) => ({ maybeSingle: async () => {
      refreshed.push(id); return { data: { id }, error: null };
    } }) }) }),
  };
  const controls = new Function("reconciliationElement", "supabaseClient", "rows", "views",
    `let reconciliationRows = rows, reconciliationBusy = false, reconciliationGeneration = 1, isProtectedAccessUnlocked = true;
     let reconciliationBatchResult = null, currentSessionUserId = "admin", cleaningTasks = rows.map((row) => ({ id: row.id }));
     const reconciliationSelection = new Set(rows.map((row) => row.id + ":" + row.type));
     const reconciliationRowKey = (row) => row.id + ":" + row.type, isAdminUser = () => true;
     const updateReconciliationSelectionControls = () => {}, renderReconciliationReport = () => {};
     const clearReconciliationBatchResult = () => { reconciliationBatchResult = null; };
     const renderReconciliationBatchResult = () => {};
     const renderTaskViews = () => views.push("tasks"), refreshBillingCard = () => views.push("billing");
     const loadReconciliationReport = async () => { reconciliationGeneration++; };
     ${source.slice(source.indexOf("async function runReconciliationBatch("), actionEnd)}
     return { performReconciliationBatch, result: () => reconciliationBatchResult };`,
  )((id) => ({
    reconciliationDialog: dialog, reconciliationDialogTitle: title, reconciliationDialogMessage: message,
    reconciliationDialogConfirm: confirm, reconciliationStatus: status, reconciliationShowHidden: { checked: false },
    reconciliationReportWorkspace: workspace,
  })[id], supabase, rows, views);
  return { ...controls, status, dialog, calls, refreshed, views };
}
async function run() {
  const workspace = workspaceHarness();
  await workspace.show(true);
  assert(workspace.elements.reportsDashboardCards.classes.has("hidden")
    && !workspace.elements.reconciliationReportWorkspace.classes.has("hidden") && workspace.loads() === 1,
  "Opening report hides dashboard, shows workspace, and loads report");
  await workspace.show(false);
  assert(!workspace.elements.reportsDashboardCards.classes.has("hidden")
    && workspace.elements.reconciliationReportWorkspace.classes.has("hidden"),
  "Closing report restores dashboard");
  const pages = [[{ id: "a" }, { id: "b" }], [{ id: "c" }], []];
  const calls = [];
  const records = await helpers.readReconciliationPages(async (after) => { calls.push(after); return { data: pages.shift(), error: null }; }, (row) => row.id);
  assert(records.length === 3 && calls.join(",") === ",b,c", "Reads every page, including a short page");
  let failed = false;
  try { await helpers.readReconciliationPages(async () => ({ data: [{ id: "a" }], error: null }), (row) => row.id); } catch { failed = true; }
  assert(failed, "Rejects repeated page instead of returning partial results");
  failed = false;
  try { await helpers.readReconciliationPages(async () => ({ data: null, error: { message: "page failed" } }), (row) => row.id); } catch { failed = true; }
  assert(failed, "Page failures are surfaced");
  const result = helpers.reconciliationCandidates([
    record(task("a")),
    record(task("b", { adminTask: false, adminAmount: 0 }), true),
    record(task("c"), false),
    record(task("d"), true, false, 110),
    record(task("e", { invoiced: true, adminSds: true, adminSdsAmount: 25 }), false, true, 0, 25),
    record(task("f", { invoice_id: "invoice" }), false),
    record(task("g", { adminTask: false, adminAmount: 0 }), false),
    record(task("h", { adminTask: false, adminSds: true, adminSdsAmount: 25, same_day_surcharge_invoice_id: "invoice" }), false, false, 0, 25),
  ], [{ id: "p", property_name: "Test" }], [{ id: "r", status: "cancelled" }]);
  assert(result.length === 5, "Eligible and mismatching entries included, reconciled, linked and nonbillable excluded");
  assert(result.find((r) => r.id === "a").review === false, "Matching task is actionable");
  assert(["b", "c", "d"].every((id) => result.find((r) => r.id === id).review), "Eligibility and charge differences require review");
  assert(result.find((r) => r.id === "e").type === "sds" && !result.find((r) => r.id === "e").review, "Surcharge remains independent of task reconciliation");
  const hiddenRows = helpers.reconciliationCandidates([
    record(task("shared", { adminSds: true, adminSdsAmount: 25 }), true, true, 100, 25),
  ], [], [], [{ task_id: "shared", task_hidden: true, surcharge_hidden: false }]);
  assert(hiddenRows.find((r) => r.type === "task").hidden && !hiddenRows.find((r) => r.type === "sds").hidden,
    "Hiding the task charge does not hide the surcharge");
  const activeMarkup = renderHarness(hiddenRows, false);
  const hiddenMarkup = renderHarness(hiddenRows, true);
  assert(activeMarkup.includes("Same-day surcharge") && !activeMarkup.includes(">Restore</button>")
    && activeMarkup.includes(">View Task</button>") && activeMarkup.includes(">Remove</button>"),
  "Default report shows only visible rows with View Task and Remove");
  assert(!hiddenMarkup.includes("Same-day surcharge") && hiddenMarkup.includes(">Restore</button>")
    && !hiddenMarkup.includes(">Reconcile</button>"), "Removed view offers restore but not reconciliation");
  assert(activeMarkup.includes('type="checkbox"') && activeMarkup.indexOf('type="checkbox"') < activeMarkup.indexOf("Same-day surcharge"),
    "Selection checkbox appears at the left of the report row");
  const missing = helpers.reconciliationCandidates([record(task("missing", { property_id: null, service_date: null }))], [], []);
  assert(missing[0].property === "Property unavailable" && missing[0].date === "", "Missing property and date remain visible");
  assert(helpers.current().properties === originalProperties && helpers.current().reservations === originalReservations, "Global data restored after calculation");
  let invalid = false;
  try { helpers.reconciliationCandidates([record(task("z"), true, false, null)], [], []); } catch { invalid = true; }
  assert(invalid, "Missing server charge is rejected");
  let h = actionHarness();
  await h.action({ ...result[0], review: true });
  assert(h.calls() === 0, "Review-only items cannot be submitted");
  h = actionHarness();
  let pending = h.action(result[0]);
  h.dialog.closeWith("cancel"); await pending;
  assert(h.calls() === 0, "Cancel does not reconcile");
  h = actionHarness({ error: { message: "Charge changed" } });
  pending = h.action(result[0]);
  h.dialog.closeWith("confirm"); await pending;
  assert(h.calls() === 1 && h.status.textContent.includes("Charge changed"), "Server rejection is shown");
  h = actionHarness({ loadError: "Unable to load reconciliation report." });
  pending = h.action(result[0]);
  h.dialog.closeWith("confirm"); await pending;
  assert(h.calls() === 1 && h.status.textContent === "Unable to load reconciliation report.", "Successful save does not hide report refresh failure");
  h = actionHarness();
  pending = h.action(result[0]);
  h.dialog.closeWith("confirm"); await pending;
  assert(h.calls() === 1 && h.status.textContent === "Reconciliation saved.", "Confirmed reconciliation refreshes");
  const row = { ...result.find((r) => r.id === "a"), hidden: false };
  let controls = reportControlsHarness();
  pending = controls.setReconciliationItemHidden(row, true);
  controls.dialog.closeWith("cancel"); await pending;
  assert(controls.calls.length === 0, "Cancel does not remove a report item");
  controls = reportControlsHarness();
  pending = controls.setReconciliationItemHidden(row, true);
  controls.dialog.closeWith("confirm"); await pending;
  assert(controls.calls.length === 1 && controls.calls[0].args.hide_item === true
    && controls.calls[0].args.reconciliation_type === "task", "Confirmed removal hides only the selected charge");
  controls = reportControlsHarness();
  await controls.setReconciliationItemHidden({ ...row, hidden: true }, false);
  assert(controls.calls.length === 1 && controls.calls[0].args.hide_item === false, "Removed items can be restored");
  controls = reportControlsHarness({ error: { message: "Access denied" } });
  pending = controls.setReconciliationItemHidden(row, true);
  controls.dialog.closeWith("confirm"); await pending;
  assert(controls.status.textContent.includes("Access denied"), "Removal errors are displayed");
  controls = reportControlsHarness({ loadError: "Unable to load report" });
  pending = controls.setReconciliationItemHidden(row, true);
  controls.dialog.closeWith("confirm"); await pending;
  assert(controls.status.textContent === "Unable to load report", "Removal does not hide refresh failures");
  controls = reportControlsHarness({ task: task("a") });
  await controls.openReconciliationTask(row);
  assert(controls.card.innerHTML === "task card a" && controls.report.classes.has("hidden")
    && controls.tasks().length === 1, "View Task loads the selected task and opens its card");
  controls = reportControlsHarness();
  await controls.openReconciliationTask(row);
  assert(controls.status.textContent.includes("Task not found") && !controls.report.classes.has("hidden"),
    "Missing task is reported without leaving the report");
  const selected = [
    { ...row, id: "ok" },
    { ...row, id: "review", review: true },
    { ...row, id: "changed" },
    { ...row, id: "last", type: "sds" },
  ];
  let batch = batchHarness(selected, { failId: "changed" });
  pending = batch.performReconciliationBatch("reconcile");
  batch.dialog.closeWith("cancel"); await pending;
  assert(batch.calls.length === 0, "Cancel does not process a bulk selection");
  batch = batchHarness(selected, { failId: "changed" });
  pending = batch.performReconciliationBatch("reconcile");
  batch.dialog.closeWith("confirm"); await pending;
  assert(batch.calls.length === 3 && batch.calls.every((call) => call.name === "admin_reconcile_report_item"),
    "Only eligible selected items reach the existing reconciliation RPC");
  assert(batch.result().succeeded.length === 2 && batch.result().failed.length === 1 && batch.result().skipped.length === 1,
    "Bulk reconciliation reports success, failed and review-only items independently");
  assert(batch.result().failed[0].reason.includes("Charge changed") && batch.result().skipped[0].row.id === "review",
    "Bulk results identify individual failures and skipped items");
  assert(batch.refreshed.length === 3 && batch.views.includes("billing"), "Bulk reconciliation refreshes attempted task and billing views");
  batch = batchHarness(selected);
  pending = batch.performReconciliationBatch("remove");
  batch.dialog.closeWith("confirm"); await pending;
  assert(batch.calls.length === 4 && batch.calls.every((call) => call.name === "admin_set_reconciliation_report_hidden" && call.args.hide_item === true),
    "Bulk removal uses the report-only RPC, including review items");
  batch = batchHarness([{ ...row, id: "shared", type: "task" }, { ...row, id: "shared", type: "sds" }]);
  pending = batch.performReconciliationBatch("reconcile");
  batch.dialog.closeWith("confirm"); await pending;
  assert(batch.calls.length === 2 && batch.calls[0].args.reconciliation_type !== batch.calls[1].args.reconciliation_type
    && batch.refreshed.length === 1, "Task and surcharge are selected independently and refresh the task once");
  batch = batchHarness(selected, { failId: "changed" });
  pending = batch.performReconciliationBatch("remove");
  batch.dialog.closeWith("confirm"); await pending;
  assert(batch.result().succeeded.length === 3 && batch.result().failed.length === 1,
    "Bulk removal reports partial failures without deleting tasks");
  const batchFunction = new Function(`${source.slice(source.indexOf("async function runReconciliationBatch("), source.indexOf("async function performReconciliationBatch("))} return runReconciliationBatch;`)();
  let active = true;
  const interrupted = await batchFunction(selected, "remove", () => active, async () => { active = false; return { error: null }; });
  assert(interrupted.succeeded.length === 1 && interrupted.skipped.length === 3,
    "Closing the report stops the batch and marks remaining items unattempted");
  const network = await batchFunction(selected.slice(0, 2), "remove", () => true, async (item) => {
    if (item.id === "ok") throw new Error("Network error");
    return { error: null };
  });
  assert(network.failed.length === 1 && network.succeeded.length === 1 && network.failed[0].reason.includes("before retrying"),
    "Network errors are reported and do not stop other items");
  print("Reconciliation report tests passed");
}
run().catch((error) => { throw error; });
