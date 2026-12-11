load("projects-core.js");
function assert(value, message) { if (!value) throw new Error(message); }
const core = ProjectsCore;
assert(core.completion([]) === 0, "Empty project completion");
const dated = { start_date: "2026-01-01", end_date: "2026-01-02" };
assert(core.completion([{ ...dated, status: "Completed", customer_visible: false }, { ...dated, status: "Pending", customer_visible: true }]) === 0, "Hidden tasks do not contribute");
assert(core.completion([{ ...dated, status: "Completed", customer_visible: true }, { ...dated, status: "Pending", customer_visible: true }, { ...dated, status: "Completed", customer_visible: false }]) === 50, "Visible completed percentage");
assert(core.completion([{ ...dated, status: "Completed" }, { ...dated, status: "Pending" }, { ...dated, status: "Pending" }]) === 33, "Portal percentage rounding");
assert(core.completion([{ status: "Completed", customer_visible: true, start_date: null, end_date: null }, { ...dated, status: "Pending", customer_visible: true }]) === 0, "Unscheduled tasks do not contribute");
assert(core.budgetCents("0.29") === 29 && core.budgetCents("10.1") === 1010, "Budget amounts convert exactly to cents");
let invalidBudget = false;
try { core.budgetCents("1.234"); } catch { invalidBudget = true; }
assert(invalidBudget, "Fractional cents are rejected");
const budget = core.budgetSummary({ cost_budget: "1000.00", contingency: "100.00" },
  [{ id: "a", task_id: "task", allocation: "400.00" }, { id: "b", task_id: "task", allocation: "300.00" }],
  [{ line_id: "a", amount: "450.00" }, { line_id: "a", amount: "0.29" }, { line_id: "b", amount: "100.00" }]);
assert(budget.actual === 55029 && budget.remaining === 44971 && Math.abs(budget.percent - 55.029) < 0.00001, "Spending and percentage reflect all costs");
assert(budget.taskTotals.get("task") === 55029, "Task spending combines all existing budget lines");
assert(core.budgetSummary(null, [], []).remaining === null, "Unset budget is not treated as zero");
const over = core.budgetSummary({ cost_budget: "0", contingency: "0" }, [{ id: "a", allocation: "0" }], [{ line_id: "a", amount: "1" }]);
assert(over.remaining === -100 && over.percent === null && over.projectWide === 100, "Zero budget and existing project-wide spending are handled");
const shared = core.budgetSummary({ cost_budget: "1000" }, [], [], [
  { task_ids: ["a", "b"], amount: "300.01" }, { task_ids: ["a"], amount: "20" },
]);
assert(shared.actual === 32001 && shared.remaining === 67999, "Shared cost is counted exactly once");
assert(shared.taskTotals.get("a") === 2000 && !shared.taskTotals.has("b"), "Shared cost is not divided or counted in task totals");
const fees = core.budgetSummary({ cost_budget: "1000" }, [{ id: "legacy", task_id: "a" }],
  [{ line_id: "legacy", amount: "12.34", fee: "0.66" }],
  [{ task_ids: ["a", "b"], amount: "300", fee: "25" }, { task_ids: ["a"], amount: "10", fee: "2.50" }]);
assert(fees.actual === 35050 && fees.remaining === 64950 && fees.taskTotals.get("a") === 2550,
  "Fees are counted once with shared and legacy spending and in single-task totals");
assert(fees.totalFees === 2816, "Fee total includes legacy and single or multi-task entries exactly once");
assert(core.budgetSummary(null, [], []).totalFees === 0, "Empty project has zero fees");
const paidFees = core.budgetSummary(null, [{ id: "l", task_id: null }], [
  { line_id: "l", amount: "1", fee: "0.29", paid: false },
], [{ task_ids: ["a", "b"], amount: "2", fee: "0.01", paid: true }]);
assert(paidFees.totalFees === 30, "Fee total uses cents and includes paid and unpaid entries");
const taskOptions = ["a", "b", "c", "d"].map((id) => ({ id }));
const optionLines = [{ id: "l", task_id: "a" }, { id: "unused", task_id: "d" }];
const optionActuals = [{ id: "old", line_id: "l", amount: "10" }];
const optionShared = [{ id: "s1", task_ids: ["a", "b"] }, { id: "s2", task_ids: ["b", "c"] }];
const optionIds = (actuals, entries, sharedId = null, actualId = null) =>
  core.availableSpendingTasks(taskOptions, optionLines, actuals, entries, sharedId, actualId).map((task) => task.id).join(",");
assert(optionIds(optionActuals, optionShared) === "d", "Assigned tasks are hidden; unused budget lines do not hide tasks");
assert(optionIds(optionActuals, optionShared, "s1") === "a,b,d", "Editing retains own tasks even when also assigned elsewhere");
assert(optionIds(optionActuals, optionShared, null, "old") === "a", "Legacy editing retains its original task");
assert(optionIds(optionActuals, optionShared.slice(1)) === "d", "Tasks remain hidden while another entry covers them");
assert(optionIds([], optionShared.slice(1)) === "a,d", "Removing the last assignment makes a task available");
assert(core.availableSpendingTasks([], [], [], []).length === 0, "Empty task list remains empty");
const phaseGroups = core.groupTasksByPhase([{ id: "a" }, { id: "b" }, { id: "c" }],
  [{ id: "p1", name: "First" }, { id: "p2", name: "Second" }],
  [{ task_id: "a", phase_id: "p2" }, { task_id: "c", phase_id: "p1" }]);
assert(phaseGroups.map((group) => `${group.name}:${group.tasks[0].id}`).join(",") === "First:c,Second:a,Unassigned:b", "Groups tasks by phase with unassigned last");
assert(core.groupTasksByPhase([], [], []).length === 0, "No empty phase groups");
let invalidPhase = false;
try { core.groupTasksByPhase([{ id: "a" }], [], [{ task_id: "a", phase_id: "missing" }]); } catch { invalidPhase = true; }
assert(invalidPhase, "Unknown phase assignment rejected");
invalidBudget = false;
try { core.budgetSummary(null, [], [], [{ task_ids: ["a"], amount: "1", fee: "-1" }]); } catch { invalidBudget = true; }
assert(invalidBudget, "Negative fees are rejected");
invalidBudget = false;
try { core.budgetSummary(null, [], [], [{ task_ids: ["a", "a"], amount: "1" }]); } catch { invalidBudget = true; }
assert(invalidBudget, "Duplicate task references are rejected");
invalidBudget = false;
try { core.budgetSummary(null, [], [{ line_id: "missing", amount: "1" }]); } catch { invalidBudget = true; }
assert(invalidBudget, "Unknown actual allocation is rejected");
const settings = { revision: 1, presets: Array.from({ length: 6 }, (_, index) => ({ name: `Preset ${index + 1}`, color: "#2563eb" })) };
assert(core.validColorSettings(settings), "Valid shared presets");
assert(!core.validColorSettings({ ...settings, revision: 0 }), "Invalid revision");
assert(!core.validColorSettings({ ...settings, presets: settings.presets.slice(0, 5) }), "Exactly six presets required");
assert(!core.validColorSettings({ ...settings, presets: [{ name: " ", color: "#2563eb" }, ...settings.presets.slice(1)] }), "Empty preset name rejected");
assert(!core.validColorSettings({ ...settings, presets: [{ name: "Preset", color: "red" }, ...settings.presets.slice(1)] }), "Invalid preset color rejected");
assert(!core.validColorSettings({ ...settings, presets: [{ name: "x".repeat(121), color: "#2563eb" }, ...settings.presets.slice(1)] }), "Long preset name rejected");
const friday = core.dayNumber("2026-11-27");
assert(core.isWorkday(friday), "Friday is a workday");
assert(!core.isWorkday(friday + 1) && !core.isWorkday(friday + 2), "Weekend is not a working day");
assert(core.isWorkday(friday + 3), "Monday is a workday");
assert(core.workdaysBefore(friday + 4) - core.workdaysBefore(friday) === 2, "Workday numbering excludes weekend");
assert(core.dateKey(friday + 3) === "2026-11-30", "UTC calendar math");
assert(!core.isWorkday(core.dayNumber("1969-12-28")), "Weekend before Unix epoch");
assert(core.escape('<script>"&') === "&lt;script&gt;&quot;&amp;", "HTML escaping");
const share = core.projectShareContent('https://example.test/p#t=abcd');
assert(share.text === 'View Your Project: https://example.test/p#t=abcd', "Text message includes the full link");
assert(share.html === '<a href="https://example.test/p#t=abcd">View Your Project</a>', "Email contains a named hyperlink");
assert(core.projectShareContent('https://example.test/p#t=a"&b').html.includes('a&quot;&amp;b'), "Email link attribute is escaped");
const sharedItem = core.renderProjectItem({ title: '<title>', category: 'Risk', status: 'Open', target_date: '2026-12-01', description: '<script>', response: 'A & B' });
assert(sharedItem.includes("&lt;title&gt;") && sharedItem.includes("&lt;script&gt;") && sharedItem.includes("A &amp; B"), "Project item fields are escaped");
assert(sharedItem.includes("Risk") && sharedItem.includes("Open") && sharedItem.includes("2026-12-01"), "Project item displays type, status and target");
const minimalItem = core.renderProjectItem({ title: "Test", category: "Issue", status: "Resolved", target_date: null, description: "", response: "" });
assert(!minimalItem.includes("Target:") && !minimalItem.includes("Response / next steps:"), "Optional item fields are omitted");
const controls = { prev: {}, next: {}, today: {}, scroll: {} };
const container = {
  innerHTML: "", textContent: "",
  replaceChildren() { this.innerHTML = ""; },
  querySelector(selector) { return selector.includes("prev") ? controls.prev : selector.includes("next") ? controls.next : selector.includes("today") ? controls.today : controls.scroll; },
};
core.renderSchedule(container, { start_date: "2026-11-27", end_date: "2027-01-30" }, [
  { name: "One", start_date: "2026-11-27", end_date: "2026-11-30", color: "#2563eb", status: "Completed", assigned_crew: '<Crew & Co>' },
  { name: "Two", start_date: "2026-11-28", end_date: "2026-11-29", color: "#ea580c", status: "Pending" },
]);
assert(!container.innerHTML.includes("Crew"), "Customer schedule does not display assigned crews by default");
assert(container.innerHTML.includes('2026-11-27<small>Day 1</small>'), "First working day is numbered");
assert(container.innerHTML.includes('2026-11-28<small>Weekend</small>') && container.innerHTML.includes('2026-11-29<small>Weekend</small>'), "Both weekend dates displayed");
assert(container.innerHTML.includes('2026-11-30<small>Day 2</small>'), "Working-day numbering skips the weekend");
assert((container.innerHTML.match(/class="gantt-cell weekend[^"]*"><span class="gantt-bar" style="background-color:#ea580c"/g) || []).length === 2, "Weekend-only task spans both days");
assert(container.innerHTML.includes("gantt-bar done") && container.innerHTML.includes("#ea580c"), "Gantt renders task styles");
assert(container.innerHTML.includes("Today:"), "Current date is identified even outside the displayed dates");
controls.next.onclick();
assert(container.innerHTML.includes("2027-01-11") && !container.innerHTML.includes("2027-01-10"), "Next page begins after 45 calendar days");
assert(container.innerHTML.includes("2027-01-30") && container.innerHTML.includes('data-page="next" disabled'), "Final page includes trailing weekend");
controls.prev.onclick();
assert(container.innerHTML.includes("2026-11-27") && !container.innerHTML.includes("2027-01-11"), "Previous page returns to original dates");
core.renderSchedule(container, { start_date: "2026-11-27", end_date: "2027-01-30" }, [
  { name: "One", start_date: "2026-11-27", end_date: "2026-11-30", color: "#2563eb", status: "Completed", assigned_crew: '<Crew & Co>' },
  { name: "Two", start_date: "2026-11-28", end_date: "2026-11-29", color: "#ea580c", status: "Pending", assigned_crew: '  ' },
], { showAssignedCrew: true });
assert(container.innerHTML.includes("Completed · &lt;Crew &amp; Co&gt;"), "Admin schedule shows escaped contractor name");
assert(container.innerHTML.includes("<small>Pending</small>"), "Unassigned tasks show only their status");
controls.next.onclick();
assert(container.innerHTML.includes("Completed · &lt;Crew &amp; Co&gt;"), "Contractor remains visible when changing schedule pages");
core.renderSchedule(container, { start_date: "2026-11-28", end_date: "2026-11-29" }, [
  { name: "Weekend", start_date: "2026-11-28", end_date: "2026-11-29", color: "#ea580c", status: "Pending" },
]);
assert(container.innerHTML.includes("2026-11-28") && container.innerHTML.includes("2026-11-29"), "Weekend-only project renders a schedule");
const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const todayNumber = core.dayNumber(today);
const longProject = { start_date: core.dateKey(todayNumber - 100), end_date: core.dateKey(todayNumber + 20) };
core.renderSchedule(container, longProject, [{ name: "Today", start_date: today, end_date: today, color: "#2563eb", status: "Pending" }]);
controls.today.onclick();
assert(container.innerHTML.includes(`${today}<small>`) && container.innerHTML.includes(" · Today</small>"), "Jump to today selects its page and marks today");
assert(controls.scroll.scrollLeft === 800, "Jump to today scrolls to the correct date on its page");
core.renderSchedule(container, longProject, [{ name: "Unscheduled", start_date: null, end_date: null, status: "Pending" }]);
assert(container.textContent === "No scheduled tasks yet.", "Backlog tasks do not appear on the schedule");
print("Project core tests passed");
