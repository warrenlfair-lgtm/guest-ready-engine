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
assert(!core.isWorkday(friday + 1) && !core.isWorkday(friday + 2), "Weekend excluded");
assert(core.isWorkday(friday + 3), "Monday is a workday");
assert(core.workdaysBefore(friday + 4) - core.workdaysBefore(friday) === 2, "Workday numbering excludes weekend");
assert(core.dateKey(friday + 3) === "2026-11-30", "UTC calendar math");
assert(!core.isWorkday(core.dayNumber("1969-12-28")), "Weekend before Unix epoch");
assert(core.escape('<script>"&') === "&lt;script&gt;&quot;&amp;", "HTML escaping");
const controls = { prev: {}, next: {} };
const container = {
  innerHTML: "", textContent: "",
  replaceChildren() { this.innerHTML = ""; },
  querySelector(selector) { return selector.includes("prev") ? controls.prev : controls.next; },
};
core.renderSchedule(container, { start_date: "2026-11-30", end_date: "2027-01-30" }, [
  { name: "One", start_date: "2026-11-30", end_date: "2026-12-01", color: "#2563eb", status: "Completed" },
  { name: "Two", start_date: "2026-11-30", end_date: "2026-12-01", color: "#ea580c", status: "Pending" },
]);
assert(container.innerHTML.includes("2026-11-30") && !container.innerHTML.includes("2026-12-05"), "Gantt excludes weekend dates");
assert(container.innerHTML.includes("gantt-bar done") && container.innerHTML.includes("#ea580c"), "Gantt renders task styles");
assert(container.innerHTML.includes('data-page="next" disabled'), "Trailing weekend does not create an empty page");
assert(container.innerHTML.includes("Today:"), "Current date is identified even outside the displayed dates");
print("Project core tests passed");
