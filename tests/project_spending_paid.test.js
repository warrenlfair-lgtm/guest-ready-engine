// Run with JavaScriptCore: jsc tests/project_spending_paid.test.js
function assert(value, message) { if (!value) throw new Error(message); }
const source = readFile("projects.js");
load("projects-core.js");
const renderStart = source.indexOf("function renderBudget()");
const renderEnd = source.indexOf("async function loadBudget(", renderStart);
assert(renderStart >= 0 && renderEnd > renderStart, "Budget renderer exists");
const rendered = {};
const renderElements = Object.fromEntries(["budget-summary", "budget-task-totals", "budget-task-options", "budget-actuals"]
  .map((id) => [id, { innerHTML: "", querySelectorAll: () => [] }]));
const core = ProjectsCore;
new Function("$", "budgetSummary", "budgetCents", "availableSpendingTasks", "esc", "money", "savingSpendingNotes", "currentProject",
  "budgetSettings", "budgetLines", "budgetActuals", "sharedSpending", "tasks", "editingBudgetActual", "editingSharedSpending",
  `${source.slice(renderStart, renderEnd)}; renderBudget();`)(
  (id) => renderElements[id], core.budgetSummary, core.budgetCents, core.availableSpendingTasks, core.escape, (n) => `$${n}`, new Set(), { id: "project" },
  { cost_budget: "1000" }, [{ id: "line", task_id: "a" }], [{ id: "legacy", line_id: "line", amount: "20", fee: "0", paid: true }],
  [{ id: "shared", task_ids: ["a", "b"], amount: "100", fee: "10", paid: false }],
  [{ id: "a", name: "One" }, { id: "b", name: "Two" }], null, null,
);
rendered.history = renderElements["budget-actuals"].innerHTML;
assert(/data-paid-type="legacy"[^>]*checked/.test(rendered.history), "Paid legacy entry is checked");
assert(/data-paid-type="shared"[^>]*> Paid/.test(rendered.history) && !/data-paid-type="shared"[^>]*checked/.test(rendered.history), "Unpaid shared entry is unchecked");
assert(renderElements["budget-summary"].innerHTML.includes("$130"), "Payment state does not change budget spending");
const start = source.indexOf('$("budget-actuals").addEventListener("change",');
const end = source.indexOf('$("budget-actuals").addEventListener("click",', start);
assert(start >= 0 && end > start, "Payment status handler exists");
let handler, rpcResult = { data: true, error: null }, rpcArgs, loads = 0;
const status = { textContent: "" };
const content = { hidden: false };
const checkboxes = [];
const container = {
  addEventListener(type, callback) { assert(type === "change", "Change handler expected"); handler = callback; },
  querySelectorAll() { return checkboxes; },
};
const elements = { "budget-actuals": container, "budget-status": status, "budget-content": content };
const shared = [{ id: "shared", paid: false }];
const legacy = [{ id: "legacy", paid: true }];
const rpc = async (name, args) => { assert(name === "admin_set_project_spending_paid", "Correct RPC"); rpcArgs = args; return rpcResult; };
new Function("$", "budgetActuals", "sharedSpending", "currentProject", "generation", "supabaseClient", "loadBudget",
  source.slice(start, end))(
  (id) => elements[id], legacy, shared, { id: "project" }, 1, { rpc },
  async (project, version) => { assert(project === "project" && version === 1, "Reload current project"); loads++; },
);
async function run() {
  const first = { dataset: { paidType: "shared", paidId: "shared" }, checked: true, disabled: false };
  checkboxes.push(first);
  await handler({ target: first });
  assert(rpcArgs.is_paid === true && rpcArgs.spending_type === "shared" && rpcArgs.target_project === "project", "Save shared payment");
  assert(loads === 1 && status.textContent === "Marked paid." && !first.disabled, "Reload after successful payment");
  const second = { dataset: { paidType: "legacy", paidId: "legacy" }, checked: false, disabled: false };
  checkboxes.push(second);
  rpcResult = { data: false, error: null };
  await handler({ target: second });
  assert(rpcArgs.is_paid === false && rpcArgs.spending_type === "legacy" && loads === 2, "Unmark legacy payment");
  rpcResult = { data: null, error: { message: "Permission denied" } };
  await handler({ target: second });
  assert(second.checked === true && status.textContent.includes("Permission denied") && loads === 2, "Restore checkbox and report errors");
  second.checked = false;
  rpcResult = { data: true, error: null };
  await handler({ target: second });
  assert(second.checked === true && status.textContent.includes("not returned"), "Reject incorrect server response");
  assert(checkboxes.every((input) => !input.disabled), "Controls re-enabled after failure");
  print("Project spending payment tests passed");
}
run().catch((error) => { throw error; });
