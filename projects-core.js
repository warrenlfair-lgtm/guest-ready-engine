(function (root) {
  "use strict";
  const DAY = 86400000;
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dayNumber = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY);
  const dateKey = (day) => new Date(day * DAY).toISOString().slice(0, 10);
  const weekday = (day) => ((day + 4) % 7 + 7) % 7;
  const isWorkday = (day) => weekday(day) !== 0 && weekday(day) !== 6;
  function workdaysBefore(day) {
    const weeks = Math.floor(day / 7);
    let result = weeks * 5;
    for (let d = weeks * 7; d < day; d++) if (isWorkday(d)) result++;
    return result;
  }
  function completion(tasks) {
    const visible = tasks.filter((task) => task.customer_visible !== false);
    return visible.length ? Math.round(100 * visible.filter((task) => task.status === "Completed").length / visible.length) : 0;
  }
  function validColorSettings(data) {
    return data && Number.isInteger(data.revision) && data.revision > 0 &&
      Array.isArray(data.presets) && data.presets.length === 6 &&
      data.presets.every((preset) => preset && typeof preset.name === "string" &&
        preset.name.trim().length > 0 && preset.name.trim().length <= 120 &&
        typeof preset.color === "string" && /^#[0-9a-f]{6}$/i.test(preset.color));
  }
  function renderSchedule(container, project, tasks) {
    container.replaceChildren();
    const scheduled = tasks.filter((t) => t.start_date && t.end_date);
    if (!scheduled.length) { container.textContent = "No scheduled tasks yet."; return; }
    const start = Math.min(dayNumber(project.start_date), ...scheduled.map((t) => dayNumber(t.start_date)));
    const end = Math.max(dayNumber(project.end_date), ...scheduled.map((t) => dayNumber(t.end_date)));
    const anchor = dayNumber(project.start_date);
    let pageStart = start;
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    function draw() {
      const days = [];
      let cursor = pageStart;
      while (cursor <= end && days.length < 45) {
        if (isWorkday(cursor)) days.push(cursor);
        cursor++;
      }
      while (cursor <= end && !isWorkday(cursor)) cursor++;
      if (!days.length) {
        container.textContent = "The schedule contains only weekend dates. Weekends are excluded.";
        return;
      }
      const next = cursor;
      const columns = days.map((d) => {
        const key = dateKey(d);
        const number = workdaysBefore(d + 1) - workdaysBefore(anchor);
        return `<div class="gantt-date${key === todayKey ? " today" : ""}">${escape(key)}<small>${number > 0 ? `Day ${number}` : `Before start`}</small></div>`;
      }).join("");
      const rows = scheduled.map((task) => {
        const cells = days.map((d) => {
          const active = d >= dayNumber(task.start_date) && d <= dayNumber(task.end_date);
          const color = /^#[0-9a-f]{6}$/i.test(task.color) ? task.color : "#64748b";
          return `<div class="gantt-cell${dateKey(d) === todayKey ? " today" : ""}">${active ? `<span class="gantt-bar${task.status === "Completed" ? " done" : ""}" style="background-color:${color}" title="${escape(task.status)}"></span>` : ""}</div>`;
        }).join("");
        return `<div class="gantt-name">${escape(task.name)}<small>${escape(task.status)}</small></div>${cells}`;
      }).join("");
      container.innerHTML = `<div class="gantt-controls"><button type="button" data-page="prev" ${pageStart <= start ? "disabled" : ""}>Previous dates</button><span>Today: ${todayKey}${isWorkday(dayNumber(todayKey)) ? "" : " (weekend excluded)"} · completed tasks hatched</span><button type="button" data-page="next" ${next > end ? "disabled" : ""}>Next dates</button></div><div class="gantt-scroll"><div class="gantt-grid" style="grid-template-columns:180px repeat(${days.length},64px)"><div class="gantt-name">Task</div>${columns}${rows}</div></div>`;
      container.querySelector('[data-page="next"]').onclick = () => { pageStart = next; draw(); };
      container.querySelector('[data-page="prev"]').onclick = () => {
        let d = pageStart - 1, count = 0;
        while (d > start && count < 45) { if (isWorkday(d)) count++; d--; }
        pageStart = d <= start ? start : d + 1;
        draw();
      };
    }
    draw();
  }
  root.ProjectsCore = { escape, completion, validColorSettings, renderSchedule, dayNumber, dateKey, isWorkday, workdaysBefore };
})(typeof globalThis === "object" ? globalThis : this);
