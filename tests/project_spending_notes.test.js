// Run with JavaScriptCore: jsc tests/project_spending_notes.test.js
function assert(value, message) { if (!value) throw new Error(message); }
const source = readFile("projects.js");
load("projects-core.js");
const core = ProjectsCore;
const renderStart = source.indexOf("function renderBudget()");
const renderEnd = source.indexOf("async function loadBudget(", renderStart);
assert(renderStart >= 0 && renderEnd > renderStart, "Budget renderer exists");
let drafts = [];
const elements = Object.fromEntries(["budget-summary", "budget-task-totals", "budget-task-options", "budget-actuals"]
  .map((id) => [id, { innerHTML: "", querySelectorAll: () => [] }]));
elements["budget-actuals"].querySelectorAll = () => drafts;
const actuals = [{ id: "legacy", line_id: "line", amount: "20", fee: "0", paid: false, note: 'Paid <half>' }];
const shared = [{ id: "shared", task_ids: ["a"], amount: "100", fee: "0", paid: true, note: "Original" }];
const render = new Function("$", "budgetSummary", "budgetCents", "availableSpendingTasks", "esc", "money", "savingSpendingNotes", "currentProject",
  "budgetSettings", "budgetLines", "budgetActuals", "sharedSpending", "tasks", "editingBudgetActual", "editingSharedSpending",
  `${source.slice(renderStart, renderEnd)}; return renderBudget;`)(
  (id) => elements[id], core.budgetSummary, core.budgetCents, core.availableSpendingTasks, core.escape, (n) => `$${n}`, new Set(), { id: "project" },
  { cost_budget: "1000" }, [{ id: "line", task_id: "a" }], actuals, shared, [{ id: "a", name: "One" }], null, null,
);
render();
assert(elements["budget-actuals"].innerHTML.includes("Paid &lt;half&gt;"), "Notes are escaped");
assert(elements["budget-actuals"].innerHTML.includes('data-note-type="legacy"') && elements["budget-actuals"].innerHTML.includes('data-note-type="shared"'), "Both entry types have notes");
drafts = [{ dataset: { noteType: "shared", noteId: "shared", noteSaved: encodeURIComponent("Original") }, value: "Unsaved draft" }];
shared[0].note = "New saved value";
render();
assert(elements["budget-actuals"].innerHTML.includes(">Unsaved draft</textarea>"), "Unsaved draft survives re-render");
drafts[0].value = "Original";
render();
assert(elements["budget-actuals"].innerHTML.includes(">New saved value</textarea>"), "Clean field picks up reloaded note");

const start = source.indexOf('$("budget-actuals").addEventListener("submit",');
const end = source.indexOf('$("budget-actuals").addEventListener("change",', start);
assert(start >= 0 && end > start, "Note handler exists");
let handler, rpcResult = { data: "Partial payment", error: null }, rpcArgs, loads = 0;
const input = { value: "Partial payment", dataset: {}, disabled: false };
const button = { disabled: false }, status = { textContent: "" };
const form = {
  dataset: { noteType: "shared", noteId: "shared" },
  matches: () => true,
  querySelector(selector) {
    if (selector === "textarea") return input;
    if (selector === 'button[type="submit"]') return button;
    if (selector === '[role="status"]') return status;
    throw new Error(`Unknown selector ${selector}`);
  },
};
const container = {
  addEventListener(type, callback) { assert(type === "submit", "Submit handler expected"); handler = callback; },
  querySelectorAll() { return [form]; },
};
const budgetContent = { hidden: false }, budgetStatus = { textContent: "" }, saving = new Set();
const rpc = async (name, args) => { assert(name === "admin_save_project_spending_note", "Correct RPC"); rpcArgs = args; return rpcResult; };
new Function("$", "budgetActuals", "sharedSpending", "currentProject", "generation", "savingSpendingNotes", "supabaseClient", "loadBudget",
  source.slice(start, end))(
  (id) => ({ "budget-actuals": container, "budget-content": budgetContent, "budget-status": budgetStatus })[id],
  actuals, shared, { id: "project" }, 1, saving, { rpc }, async () => { loads++; },
);
async function run() {
  let prevented = false;
  await handler({ target: form, preventDefault() { prevented = true; } });
  assert(prevented && rpcArgs.note_text === "Partial payment" && rpcArgs.spending_type === "shared", "Save shared note");
  assert(shared[0].note === "Partial payment" && input.dataset.noteSaved === encodeURIComponent("Partial payment") && loads === 1, "Saved note updates state");
  assert(status.textContent === "Note saved." && !input.disabled && !button.disabled, "Successful save is visible");
  form.dataset = { noteType: "legacy", noteId: "legacy" };
  input.value = "";
  rpcResult = { data: "", error: null };
  await handler({ target: form, preventDefault() {} });
  assert(rpcArgs.spending_type === "legacy" && actuals[0].note === "", "Clear legacy note");
  input.value = "Retry";
  rpcResult = { data: null, error: { message: "Permission denied" } };
  await handler({ target: form, preventDefault() {} });
  assert(input.value === "Retry" && status.textContent.includes("Permission denied") && !input.disabled, "Failure preserves note and reports error");
  print("Project spending note tests passed");
}
run().catch((error) => { throw error; });
