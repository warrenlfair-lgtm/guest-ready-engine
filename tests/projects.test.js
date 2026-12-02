load("projects-core.js");
function assert(value, message) { if (!value) throw new Error(message); }
const core = ProjectsCore;
assert(core.completion([]) === 0, "Empty project completion");
assert(core.completion([{ status: "Completed", customer_visible: false }, { status: "Pending", customer_visible: true }]) === 0, "Hidden tasks do not contribute");
assert(core.completion([{ status: "Completed", customer_visible: true }, { status: "Pending", customer_visible: true }, { status: "Completed", customer_visible: false }]) === 50, "Visible completed percentage");
assert(core.completion([{ status: "Completed" }, { status: "Pending" }, { status: "Pending" }]) === 33, "Portal percentage rounding");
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
const controls = { prev: {}, next: {} };
const container = {
  innerHTML: "", textContent: "",
  replaceChildren() { this.innerHTML = ""; },
  querySelector(selector) { return selector.includes("prev") ? controls.prev : controls.next; },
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
assert(container.innerHTML.includes("Contractor / crew: &lt;Crew &amp; Co&gt;"), "Admin schedule shows escaped contractor name");
assert((container.innerHTML.match(/Contractor \/ crew:/g) || []).length === 1, "Unassigned tasks do not show a contractor label");
controls.next.onclick();
assert(container.innerHTML.includes("Contractor / crew: &lt;Crew &amp; Co&gt;"), "Contractor remains visible when changing schedule pages");
core.renderSchedule(container, { start_date: "2026-11-28", end_date: "2026-11-29" }, [
  { name: "Weekend", start_date: "2026-11-28", end_date: "2026-11-29", color: "#ea580c", status: "Pending" },
]);
assert(container.innerHTML.includes("2026-11-28") && container.innerHTML.includes("2026-11-29"), "Weekend-only project renders a schedule");
print("Project core tests passed");
