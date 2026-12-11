// Run with JavaScriptCore: jsc tests/project_fee_view.test.js
function assert(value, message) { if (!value) throw new Error(message); }
load("projects-core.js");
const source = readFile("projects.js");
const readStart = source.indexOf("async function readBudgetRows(");
const readEnd = source.indexOf("const savingSpendingNotes", readStart);
const loadStart = source.indexOf("async function loadBudget(");
const loadEnd = source.indexOf("function clearBudgetActualForm(", loadStart);
assert(readStart >= 0 && readEnd > readStart && loadStart >= 0 && loadEnd > loadStart, "Budget functions exist");
const ids = ["budget-status", "fee-status", "fee-summary", "budget-content"];
const elements = Object.fromEntries(ids.map((id) => [id, {
  textContent: "", innerHTML: "", hidden: false,
  replaceChildren() { this.innerHTML = ""; },
}]));
let failure = false;
const tables = {
  project_budget_lines: [{ id: "l", task_id: "a" }],
  project_budget_actuals: [{ id: "a", line_id: "l", amount: "20" }],
  project_shared_spending: [{ id: "s", amount: "100", fee: "5.25" }],
  project_shared_spending_tasks: [{ id: "t1", spending_id: "s", task_id: "a" }, { id: "t2", spending_id: "s", task_id: "b" }],
  project_legacy_spending_fees: [{ id: "a", fee: "0.29" }],
  project_spending_paid: [], project_spending_notes: [],
};
const client = { from(name) {
  let after = null;
  return {
    select() { return this; }, eq() { return this; }, gt(key, value) { after = value; return this; },
    order() { return this; }, limit() { return this; },
    maybeSingle: async () => ({ data: { cost_budget: "1000" }, error: null }),
    then(resolve) {
      return Promise.resolve(failure && name === "project_legacy_spending_fees"
        ? { data: null, error: { message: "fee query failed" } }
        : { data: (tables[name] || []).filter((row) => !after || row.id > after), error: null }).then(resolve);
    },
  };
} };
const context = new Function("$", "supabaseClient", "budgetSummary", "esc", "money",
  `${source.slice(readStart, readEnd)}
  let generation = 1, budgetGeneration = 0, budgetProject = null, budgetSettings, budgetLines, budgetActuals, sharedSpending;
  const currentProject = { id: "project" };
  const budgetSettingsForm = {};
  function resetBudget() { budgetProject = null; }
  function field() { return { value: "" }; }
  function renderBudget() {}
  ${source.slice(loadStart, loadEnd)}
  return { loadBudget };`)(
  (id) => elements[id], client, ProjectsCore.budgetSummary, ProjectsCore.escape, (value) => `$${value.toFixed(2)}`,
);
async function run() {
  await context.loadBudget("project", 1);
  assert(elements["fee-summary"].innerHTML.includes("$5.54"), "Shows combined legacy and shared fees once");
  assert(elements["fee-status"].textContent === "", "Successful load clears status");
  failure = true;
  await context.loadBudget("project", 1);
  assert(elements["fee-summary"].innerHTML === "", "Failed reload removes stale total");
  assert(elements["fee-status"].textContent.includes("fee query failed"), "Failed reload shows error");
  failure = false;
  tables.project_legacy_spending_fees = [];
  tables.project_shared_spending[0].fee = "0";
  await context.loadBudget("project", 1);
  assert(elements["fee-summary"].innerHTML.includes("$0.00"), "Shows zero after removing fees");
  print("Project fee view tests passed");
}
run().catch((error) => { throw error; });
