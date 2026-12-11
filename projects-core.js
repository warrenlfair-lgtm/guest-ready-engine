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
    const visible = tasks.filter((task) => task.customer_visible !== false && task.start_date && task.end_date);
    return visible.length ? Math.round(100 * visible.filter((task) => task.status === "Completed").length / visible.length) : 0;
  }
  function budgetCents(value) {
    const text = String(value);
    if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(text)) throw new Error("Invalid budget amount");
    const [whole, fraction = ""] = text.split(".");
    return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  }
  function budgetSummary(settings, lines, actuals, shared = []) {
    const linesById = new Map(lines.map((line) => [line.id, line]));
    const add = (a, b) => {
      const result = a + b;
      if (!Number.isSafeInteger(result)) throw new Error("Budget total exceeds supported range");
      return result;
    };
    let actual = 0, projectWide = 0, totalFees = 0;
    const taskTotals = new Map();
    for (const entry of actuals) {
      const line = linesById.get(entry.line_id);
      if (!line) throw new Error("Spending references an unavailable budget item");
      const fee = budgetCents(entry.fee ?? "0");
      totalFees = add(totalFees, fee);
      const spent = add(budgetCents(entry.amount), fee);
      actual = add(actual, spent);
      if (line.task_id) {
        taskTotals.set(line.task_id, add(taskTotals.get(line.task_id) || 0, spent));
      } else projectWide = add(projectWide, spent);
    }
    for (const entry of shared) {
      if (!Array.isArray(entry.task_ids) || !entry.task_ids.length || new Set(entry.task_ids).size !== entry.task_ids.length) throw new Error("Shared spending has invalid tasks");
      const fee = budgetCents(entry.fee ?? "0");
      totalFees = add(totalFees, fee);
      const spent = add(budgetCents(entry.amount), fee);
      actual = add(actual, spent);
      if (entry.task_ids.length === 1) {
        const id = entry.task_ids[0];
        taskTotals.set(id, add(taskTotals.get(id) || 0, spent));
      }
    }
    const budget = settings ? budgetCents(settings.cost_budget) : null;
    return { budget, actual, projectWide, taskTotals, totalFees,
      remaining: budget === null ? null : budget - actual,
      percent: budget === null || budget === 0 ? null : actual / budget * 100 };
  }
  function availableSpendingTasks(tasks, lines, actuals, shared, editingSharedId = null, editingActualId = null) {
    const linesById = new Map(lines.map((line) => [line.id, line]));
    const assigned = new Set();
    const editingTasks = new Set();
    for (const actual of actuals) {
      const line = linesById.get(actual.line_id);
      if (!line) throw new Error("Spending references an unavailable budget item");
      if (line.task_id) {
        assigned.add(line.task_id);
        if (actual.id === editingActualId) editingTasks.add(line.task_id);
      }
    }
    for (const entry of shared) {
      for (const id of entry.task_ids) {
        assigned.add(id);
        if (entry.id === editingSharedId) editingTasks.add(id);
      }
    }
    return tasks.filter((task) => editingTasks.has(task.id) || (!editingActualId && !assigned.has(task.id)));
  }
  function groupTasksByPhase(tasks, phases, assignments) {
    const phaseIds = new Set(phases.map((phase) => phase.id));
    const assigned = new Map();
    for (const assignment of assignments) {
      if (!phaseIds.has(assignment.phase_id) || assigned.has(assignment.task_id)) throw new Error("Invalid task phase assignment");
      assigned.set(assignment.task_id, assignment.phase_id);
    }
    const groups = phases.map((phase) => ({ name: phase.name, tasks: [] }));
    const unassigned = { name: "Unassigned", tasks: [] };
    const byId = new Map(phases.map((phase, index) => [phase.id, groups[index]]));
    for (const task of tasks) (byId.get(assigned.get(task.id)) || unassigned).tasks.push(task);
    return [...groups, unassigned].filter((group) => group.tasks.length);
  }
  function validColorSettings(data) {
    return data && Number.isInteger(data.revision) && data.revision > 0 &&
      Array.isArray(data.presets) && data.presets.length === 6 &&
      data.presets.every((preset) => preset && typeof preset.name === "string" &&
        preset.name.trim().length > 0 && preset.name.trim().length <= 120 &&
        typeof preset.color === "string" && /^#[0-9a-f]{6}$/i.test(preset.color));
  }
  function renderProjectItem(item) {
    return `<strong>${escape(item.title)}</strong> <span class="badge">${escape(item.category)}</span> <span class="badge">${escape(item.status)}</span>${item.target_date ? `<small>Target: ${escape(item.target_date)}</small>` : ""}${item.description ? `<p class="multiline">${escape(item.description)}</p>` : ""}${item.response ? `<p class="multiline"><strong>Response / next steps:</strong> ${escape(item.response)}</p>` : ""}`;
  }
  function projectShareContent(url) {
    return {
      text: `View Your Project: ${url}`,
      html: `<a href="${escape(url)}">View Your Project</a>`,
    };
  }
  function renderSchedule(container, project, tasks, { showAssignedCrew = false } = {}) {
    container.replaceChildren();
    const scheduled = tasks.filter((t) => t.start_date && t.end_date);
    if (!scheduled.length) { container.textContent = "No scheduled tasks yet."; return; }
    const start = Math.min(dayNumber(project.start_date), ...scheduled.map((t) => dayNumber(t.start_date)));
    const end = Math.max(dayNumber(project.end_date), ...scheduled.map((t) => dayNumber(t.end_date)));
    const anchor = dayNumber(project.start_date);
    let pageStart = start;
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const todayDay = dayNumber(todayKey);
    function draw(scrollToToday = false) {
      const days = [];
      let cursor = pageStart;
      while (cursor <= end && days.length < 45) {
        days.push(cursor++);
      }
      const next = cursor;
      const columns = days.map((d) => {
        const key = dateKey(d);
        const number = workdaysBefore(d + 1) - workdaysBefore(anchor);
        const label = isWorkday(d) ? (number > 0 ? `Day ${number}` : "Before start") : "Weekend";
        return `<div class="gantt-date${isWorkday(d) ? "" : " weekend"}${key === todayKey ? " today" : ""}">${escape(key)}<small>${label}${key === todayKey ? " · Today" : ""}</small></div>`;
      }).join("");
      const rows = scheduled.map((task) => {
        const cells = days.map((d) => {
          const active = d >= dayNumber(task.start_date) && d <= dayNumber(task.end_date);
          const color = /^#[0-9a-f]{6}$/i.test(task.color) ? task.color : "#64748b";
          return `<div class="gantt-cell${isWorkday(d) ? "" : " weekend"}${dateKey(d) === todayKey ? " today" : ""}">${active ? `<span class="gantt-bar${task.status === "Completed" ? " done" : ""}" style="background-color:${color}" title="${escape(task.status)}"></span>` : ""}</div>`;
        }).join("");
        const crew = showAssignedCrew && typeof task.assigned_crew === "string" ? task.assigned_crew.trim() : "";
        return `<div class="gantt-name">${escape(task.name)}<small>${escape(task.status)}${crew ? ` · ${escape(crew)}` : ""}</small></div>${cells}`;
      }).join("");
      container.innerHTML = `<div class="gantt-controls"><button type="button" data-page="prev" ${pageStart <= start ? "disabled" : ""}>Previous dates</button><button type="button" data-page="today" ${todayDay < start || todayDay > end ? "disabled" : ""}>Jump to today</button><span>Today: ${todayKey} · weekends shaded · completed tasks hatched</span><button type="button" data-page="next" ${next > end ? "disabled" : ""}>Next dates</button></div><div class="gantt-scroll"><div class="gantt-grid" style="grid-template-columns:220px repeat(${days.length},80px)"><div class="gantt-name gantt-corner">Task</div>${columns}${rows}</div></div>`;
      container.querySelector('[data-page="next"]').onclick = () => { pageStart = next; draw(); };
      container.querySelector('[data-page="prev"]').onclick = () => {
        pageStart = Math.max(start, pageStart - 45);
        draw();
      };
      container.querySelector('[data-page="today"]').onclick = () => {
        if (todayDay < start || todayDay > end) return;
        pageStart = start + Math.floor((todayDay - start) / 45) * 45;
        draw(true);
      };
      if (scrollToToday) container.querySelector(".gantt-scroll").scrollLeft = Math.max(0, (todayDay - pageStart) * 80);
    }
    draw();
  }
  root.ProjectsCore = { escape, completion, budgetCents, budgetSummary, availableSpendingTasks, groupTasksByPhase, validColorSettings, renderProjectItem, projectShareContent, renderSchedule, dayNumber, dateKey, isWorkday, workdaysBefore };
})(typeof globalThis === "object" ? globalThis : this);
