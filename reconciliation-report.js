"use strict";
let reconciliationRows = [], reconciliationGeneration = 0, reconciliationBusy = false, reconciliationPreviewTaskId = null;
const reconciliationSelection = new Set();
let reconciliationBatchResult = null;
const reconciliationElement = (id) => document.getElementById(id);
const reconciliationRowKey = (row) => `${row.id}:${row.type}`;

async function showReconciliationReportWorkspace(show) {
  const workspace = reconciliationElement("reconciliationReportWorkspace");
  if (!workspace) return;
  reconciliationGeneration++;
  workspace.classList.toggle("hidden", !show);
  reconciliationElement("reportsDashboardCards").classList.toggle("hidden", Boolean(show));
  if (!show) {
    reconciliationSelection.clear();
    reconciliationPreviewTaskId = null;
    reconciliationElement("reconciliationTaskWorkspace").classList.add("hidden");
    reconciliationElement("reconciliationTaskCard").replaceChildren();
    reconciliationRows = [];
    reconciliationElement("reconciliationResults").replaceChildren();
    reconciliationElement("reconciliationStatus").textContent = "";
    reconciliationElement("reconciliationProperty").innerHTML = '<option value="">All properties</option>';
    const dialog = reconciliationElement("reconciliationDialog");
    if (dialog.open) dialog.close();
    return;
  }
  if (!isAdminUser() || !isProtectedAccessUnlocked) {
    workspace.classList.add("hidden");
    reconciliationElement("reportsDashboardCards").classList.remove("hidden");
    return;
  }
  reconciliationElement("chemicalReportWorkspace").classList.add("hidden");
  renderReconciliationBatchResult();
  await loadReconciliationReport();
}

async function readReconciliationPages(fetchPage, getId) {
  const rows = [];
  let after = null;
  for (;;) {
    const { data, error } = await fetchPage(after);
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) throw new Error("Invalid report data received");
    if (!data.length) return rows;
    for (const row of data) {
      const id = getId(row);
      if (!id || (after && id <= after)) throw new Error("Report results are incomplete or out of order");
      after = id;
      rows.push(row);
    }
  }
}

function reconciliationCandidates(records, reportProperties, reportReservations, hiddenItems = []) {
  const previousProperties = properties, previousReservations = reservations;
  properties = reportProperties;
  reservations = reportReservations.filter(isReservationActive);
  try {
    const rows = [];
    const hiddenByTask = new Map(hiddenItems.map((item) => [item.task_id, item]));
    for (const record of records) {
      const task = record.task;
      if (!task || !task.id || typeof record.task_eligible !== "boolean" || typeof record.surcharge_eligible !== "boolean") {
        throw new Error("Invalid task eligibility data received");
      }
      const date = normalizeDateKey(task.service_date || task.scheduled_date);
      const property = reportProperties.find((item) => item.id === task.property_id);
      const base = {
        id: task.id, date: date || "", propertyId: task.property_id || "",
        property: property?.property_name || "Property unavailable",
        service: getServiceTypeDisplayLabel(task.service_type),
        technician: task.completed_by_technician_name || task.technician_name || task.technician || "Unassigned",
      };
      const taskOpen = !isTaskReconciled(task) && !task.invoice_id && !task.invoiced_invoice_id;
      const surchargeOpen = !isSdsReconciled(task) && !task.same_day_surcharge_invoice_id;
      for (const item of [
        { type: "task", open: taskOpen, admin: taskOpen && shouldShowReconcileForTask(task), server: record.task_eligible, amount: taskOpen ? getTaskBillingAmount(task) : 0, serverAmount: record.task_amount },
        { type: "sds", open: surchargeOpen, admin: surchargeOpen && shouldShowSdsReconcileForTask(task), server: record.surcharge_eligible, amount: surchargeOpen ? getSdsBillingAmount(task) : 0, serverAmount: record.surcharge_amount },
      ]) {
        if (!item.open || (!item.admin && !item.server)) continue;
        const amount = Number(item.amount), serverAmount = Number(item.serverAmount);
        if (item.amount == null || item.serverAmount == null || !Number.isFinite(amount) || !Number.isFinite(serverAmount)
          || (item.server && serverAmount <= 0)) throw new Error("Invalid reconciliation amount received");
        const review = item.admin !== item.server || Math.round(amount * 100) !== Math.round(serverAmount * 100);
        const hidden = hiddenByTask.get(task.id);
        rows.push({ ...base, type: item.type, amount: serverAmount, review,
          hidden: item.type === "task" ? hidden?.task_hidden === true : hidden?.surcharge_hidden === true });
      }
    }
    return rows.sort((a, b) => a.date.localeCompare(b.date) || a.property.localeCompare(b.property) || a.id.localeCompare(b.id) || a.type.localeCompare(b.type));
  } finally {
    properties = previousProperties;
    reservations = previousReservations;
  }
}

async function loadReconciliationReport() {
  reconciliationSelection.clear();
  updateReconciliationSelectionControls();
  const version = ++reconciliationGeneration;
  const status = reconciliationElement("reconciliationStatus");
  reconciliationRows = [];
  reconciliationElement("reconciliationResults").replaceChildren();
  status.textContent = "Loading reconciliation items…";
  try {
    const [records, reportProperties, reportReservations, hiddenItems] = await Promise.all([
      readReconciliationPages((after) => supabaseClient.rpc("admin_reconciliation_report_page", { after_task: after, page_size: 200 }), (row) => row.task?.id),
      readReconciliationPages((after) => {
        let query = supabaseClient.from("properties").select("*");
        if (after) query = query.gt("id", after);
        return query.order("id").limit(200);
      }, (row) => row.id),
      readReconciliationPages((after) => {
        let query = supabaseClient.from("reservations").select("*");
        if (after) query = query.gt("id", after);
        return query.order("id").limit(200);
      }, (row) => row.id),
      readReconciliationPages((after) => {
        let query = supabaseClient.from("reconciliation_report_hidden_items").select("task_id,task_hidden,surcharge_hidden");
        if (after) query = query.gt("task_id", after);
        return query.order("task_id").limit(200);
      }, (row) => row.task_id),
    ]);
    if (version !== reconciliationGeneration || !isAdminUser()) return;
    reconciliationRows = reconciliationCandidates(records, reportProperties, reportReservations, hiddenItems);
    const select = reconciliationElement("reconciliationProperty"), selected = select.value;
    const propertyOptions = [...new Map(reconciliationRows.map((row) => [row.propertyId, row.property])).entries()]
      .sort((a, b) => a[1].localeCompare(b[1]));
    select.innerHTML = '<option value="">All properties</option>' + propertyOptions.map(([id, name]) => `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`).join("");
    select.value = propertyOptions.some(([id]) => id === selected) ? selected : "";
    status.textContent = "";
    renderReconciliationReport();
  } catch (error) {
    if (version !== reconciliationGeneration) return;
    status.textContent = `Unable to load reconciliation report. Review and apply both reconciliation report migrations if needed: ${error.message}`;
  }
}

function renderReconciliationReport() {
  const start = reconciliationElement("reconciliationStart").value;
  const end = reconciliationElement("reconciliationEnd").value;
  const propertyId = reconciliationElement("reconciliationProperty").value;
  const showHidden = reconciliationElement("reconciliationShowHidden").checked;
  const target = reconciliationElement("reconciliationResults");
  if (start && end && start > end) {
    target.textContent = "Start date must be on or before end date.";
    updateReconciliationSelectionControls();
    return;
  }
  const rows = reconciliationRows.filter((row) =>
    row.hidden === showHidden && (!propertyId || row.propertyId === propertyId) &&
    (!start || (row.date && row.date >= start)) && (!end || (row.date && row.date <= end)));
  const body = rows.map((row) => `<tr>
    <td><input type="checkbox" data-select-task="${escapeHtml(row.id)}" data-select-type="${row.type}" ${reconciliationSelection.has(reconciliationRowKey(row)) ? "checked" : ""} ${reconciliationBusy || row.hidden ? "disabled" : ""} aria-label="Select ${escapeHtml(row.property)} ${escapeHtml(row.type === "sds" ? "same-day surcharge" : row.service)} ${escapeHtml(row.date || "no date")}"></td>
    <td>${escapeHtml(row.date || "No service date")}</td><td>${escapeHtml(row.property)}</td>
    <td>${escapeHtml(row.service)}${row.type === "sds" ? " · Same-day surcharge" : ""}</td>
    <td>${escapeHtml(row.technician)}</td><td>${row.review ? "Needs review" : escapeHtml(toMoney(row.amount))}</td>
    <td><button type="button" data-report-action="view" data-task-id="${escapeHtml(row.id)}" data-item-type="${row.type}">View Task</button>
    ${!row.hidden && !row.review ? `<button type="button" data-report-action="reconcile" data-task-id="${escapeHtml(row.id)}" data-item-type="${row.type}">Reconcile</button>` : ""}
    <button type="button" class="secondary-btn" data-report-action="${row.hidden ? "restore" : "remove"}" data-task-id="${escapeHtml(row.id)}" data-item-type="${row.type}">${row.hidden ? "Restore" : "Remove"}</button></td></tr>`).join("");
  target.innerHTML = `<div class="billing-report-sheet"><p><strong>${rows.length} item${rows.length === 1 ? "" : "s"}</strong> · ${rows.filter((row) => row.review).length} need review</p>
    <div class="service-pnl-table-wrap"><table class="route-frag-table"><thead><tr><th>Select</th><th>Service date</th><th>Property</th><th>Service</th><th>Technician</th><th>Charge / status</th><th>Action</th></tr></thead>
    <tbody>${body || '<tr><td colspan="7">No items for the selected filters.</td></tr>'}</tbody></table></div></div>`;
  updateReconciliationSelectionControls();
}

function updateReconciliationSelectionControls() {
  const count = reconciliationSelection.size;
  const hidden = reconciliationElement("reconciliationShowHidden").checked;
  reconciliationElement("reconciliationSelectionCount").textContent = `${count} selected`;
  reconciliationElement("reconcileSelectedBtn").disabled = reconciliationBusy || !count || hidden;
  reconciliationElement("removeSelectedBtn").disabled = reconciliationBusy || !count || hidden;
  reconciliationElement("reconciliationRefreshBtn").disabled = reconciliationBusy;
  for (const id of ["reconciliationStart", "reconciliationEnd", "reconciliationProperty", "reconciliationShowHidden"]) {
    reconciliationElement(id).disabled = reconciliationBusy;
  }
}

function renderReconciliationBatchResult() {
  const target = reconciliationElement("reconciliationBatchResult");
  if (!reconciliationBatchResult) { target.replaceChildren(); return; }
  const { action, succeeded, failed, skipped } = reconciliationBatchResult;
  const details = [...failed, ...skipped].map(({ row, reason }) =>
    `<li>${escapeHtml(row.property)} — ${escapeHtml(row.date || "No service date")} — ${escapeHtml(row.type === "sds" ? "Same-day surcharge" : row.service)}: ${escapeHtml(reason)}</li>`).join("");
  target.innerHTML = `<p>Last bulk action: <strong>${succeeded.length} ${action === "reconcile" ? "reconciled" : "removed"}</strong>; ${failed.length} failed; ${skipped.length} skipped.</p>${details ? `<ul>${details}</ul>` : ""}`;
}

function clearReconciliationBatchResult() {
  reconciliationBatchResult = null;
  renderReconciliationBatchResult();
}

async function reconcileReportItem(row) {
  if (reconciliationBusy || !isAdminUser() || !isProtectedAccessUnlocked || row.review) return;
  reconciliationBusy = true;
  const dialog = reconciliationElement("reconciliationDialog");
  const version = reconciliationGeneration;
  let activeVersion = version;
  let saved = false;
  try {
    reconciliationElement("reconciliationDialogTitle").textContent = "Confirm reconciliation";
    reconciliationElement("reconciliationDialogConfirm").textContent = "Reconcile";
    reconciliationElement("reconciliationDialogMessage").textContent = `Reconcile ${toMoney(row.amount)} for ${row.property} (${row.type === "sds" ? "same-day surcharge" : row.service})?`;
    dialog.returnValue = "";
    dialog.showModal();
    const confirmed = await new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true }));
    if (!confirmed || version !== reconciliationGeneration || !isAdminUser() || !isProtectedAccessUnlocked) return;
    const status = reconciliationElement("reconciliationStatus");
    status.textContent = "Saving reconciliation…";
    const { error } = await supabaseClient.rpc("admin_reconcile_report_item", {
      target_task_id: row.id, reconciliation_type: row.type, expected_amount: row.amount,
    });
    if (error) throw new Error(error.message);
    saved = true;
    if (version !== reconciliationGeneration) return;
    activeVersion = reconciliationGeneration + 1;
    await loadReconciliationReport();
    if (activeVersion !== reconciliationGeneration) return;
    const refreshed = await supabaseClient.from("cleaning_tasks").select("*").eq("id", row.id).single();
    if (activeVersion !== reconciliationGeneration || !isAdminUser()) return;
    if (refreshed.error || !refreshed.data) {
      const reportError = status.textContent;
      status.textContent = `${reportError ? `${reportError} ` : ""}Reconciliation saved, but the task view could not be refreshed: ${refreshed.error?.message || "Task not returned"}`;
    } else {
      const index = cleaningTasks.findIndex((task) => task.id === row.id);
      if (index >= 0) cleaningTasks[index] = refreshed.data;
      renderTaskViews();
      refreshBillingCard();
      if (!status.textContent) status.textContent = "Reconciliation saved.";
    }
  } catch (error) {
    if (activeVersion === reconciliationGeneration) {
      reconciliationElement("reconciliationStatus").textContent = saved
        ? `Reconciliation saved, but refreshing failed: ${error.message}`
        : `Unable to reconcile: ${error.message}`;
    }
  } finally {
    reconciliationBusy = false;
  }
}

async function setReconciliationItemHidden(row, hidden) {
  if (reconciliationBusy || !isAdminUser() || !isProtectedAccessUnlocked || row.hidden === hidden) return;
  const version = reconciliationGeneration;
  const dialog = reconciliationElement("reconciliationDialog");
  reconciliationBusy = true;
  try {
    if (hidden) {
      reconciliationElement("reconciliationDialogTitle").textContent = "Remove from report";
      reconciliationElement("reconciliationDialogConfirm").textContent = "Remove";
      reconciliationElement("reconciliationDialogMessage").textContent =
        `Remove ${row.type === "sds" ? "the same-day surcharge" : row.service} for ${row.property} from this report? The task and its billing status will not change. You can restore the item later.`;
      dialog.returnValue = "";
      dialog.showModal();
      const confirmed = await new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true }));
      if (!confirmed || version !== reconciliationGeneration || !isAdminUser() || !isProtectedAccessUnlocked) return;
    }
    const status = reconciliationElement("reconciliationStatus");
    status.textContent = hidden ? "Removing item from report…" : "Restoring item…";
    const { error } = await supabaseClient.rpc("admin_set_reconciliation_report_hidden", {
      target_task_id: row.id, reconciliation_type: row.type, hide_item: hidden,
    });
    if (version !== reconciliationGeneration || !isAdminUser()) return;
    if (error) throw new Error(error.message);
    const refreshVersion = reconciliationGeneration + 1;
    await loadReconciliationReport();
    if (refreshVersion === reconciliationGeneration && !status.textContent) {
      status.textContent = hidden ? "Item removed from this report." : "Item restored to the report.";
    }
  } catch (error) {
    if (version === reconciliationGeneration) {
      reconciliationElement("reconciliationStatus").textContent = `Unable to ${hidden ? "remove" : "restore"} item: ${error.message}`;
    }
  } finally {
    reconciliationBusy = false;
  }
}

function renderReconciliationTaskPreview() {
  if (!reconciliationPreviewTaskId) return;
  const target = reconciliationElement("reconciliationTaskCard");
  const task = cleaningTasks.find((item) => item.id === reconciliationPreviewTaskId);
  target.innerHTML = task ? renderTaskCard(task) : '<div class="empty">This task is no longer available.</div>';
}

async function openReconciliationTask(row) {
  if (reconciliationBusy || !isAdminUser() || !isProtectedAccessUnlocked) return;
  reconciliationBusy = true;
  const version = reconciliationGeneration;
  const status = reconciliationElement("reconciliationStatus");
  status.textContent = "Loading task…";
  try {
    const { data, error } = await supabaseClient.from("cleaning_tasks").select("*").eq("id", row.id).maybeSingle();
    if (version !== reconciliationGeneration || !isAdminUser() || !isProtectedAccessUnlocked) return;
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Task not found. It may have been deleted.");
    const index = cleaningTasks.findIndex((task) => task.id === data.id);
    if (index >= 0) cleaningTasks[index] = data;
    else cleaningTasks.push(data);
    reconciliationPreviewTaskId = data.id;
    renderReconciliationTaskPreview();
    reconciliationGeneration++;
    reconciliationElement("reconciliationReportWorkspace").classList.add("hidden");
    reconciliationElement("reconciliationTaskWorkspace").classList.remove("hidden");
    reconciliationElement("reconciliationTaskWorkspace").scrollIntoView({ block: "start" });
  } catch (error) {
    if (version === reconciliationGeneration) status.textContent = `Unable to open task: ${error.message}`;
  } finally {
    reconciliationBusy = false;
  }
}

async function runReconciliationBatch(rows, action, isActive, invoke) {
  const result = { action, succeeded: [], failed: [], skipped: [] };
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!isActive()) {
      result.skipped.push(...rows.slice(index).map((remaining) => ({ row: remaining, reason: "Not attempted because the report was closed or access changed." })));
      break;
    }
    if (action === "reconcile" && (row.review || row.hidden)) {
      result.skipped.push({ row, reason: row.hidden ? "Removed from report; restore it first." : "Needs review before reconciliation." });
      continue;
    }
    try {
      const { error } = await invoke(row);
      if (error) {
        result.failed.push({ row, reason: `${error.message || "Request failed"}. Check the item before retrying.` });
      } else {
        result.succeeded.push(row);
      }
    } catch (error) {
      result.failed.push({ row, reason: `${error.message || "Request failed"}. Check the item before retrying.` });
    }
  }
  return result;
}

async function performReconciliationBatch(action) {
  if (reconciliationBusy || !isAdminUser() || !isProtectedAccessUnlocked || reconciliationElement("reconciliationShowHidden").checked) return;
  const rows = reconciliationRows.filter((row) => reconciliationSelection.has(reconciliationRowKey(row)) && !row.hidden);
  if (!rows.length) return;
  const version = reconciliationGeneration;
  const userId = currentSessionUserId;
  const dialog = reconciliationElement("reconciliationDialog");
  reconciliationBusy = true;
  updateReconciliationSelectionControls();
  renderReconciliationReport();
  try {
    const reconcile = action === "reconcile";
    reconciliationElement("reconciliationDialogTitle").textContent = reconcile ? "Reconcile selected items" : "Remove selected items";
    reconciliationElement("reconciliationDialogConfirm").textContent = reconcile ? "Reconcile" : "Remove";
    reconciliationElement("reconciliationDialogMessage").textContent = reconcile
      ? `Reconcile up to ${rows.length} selected item${rows.length === 1 ? "" : "s"}? Items needing review will be skipped. Each charge is checked again by the server.`
      : `Remove ${rows.length} selected item${rows.length === 1 ? "" : "s"} from this report? Tasks and billing statuses will not change. Removed items can be restored.`;
    dialog.returnValue = "";
    dialog.showModal();
    const confirmed = await new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true }));
    if (!confirmed || version !== reconciliationGeneration || !isAdminUser() || !isProtectedAccessUnlocked || userId !== currentSessionUserId) return;
    clearReconciliationBatchResult();
    const status = reconciliationElement("reconciliationStatus");
    status.textContent = reconcile ? "Reconciling selected items…" : "Removing selected items…";
    const active = () => version === reconciliationGeneration && isAdminUser() && isProtectedAccessUnlocked && userId === currentSessionUserId;
    const result = await runReconciliationBatch(rows, action, active, (row) => reconcile
      ? supabaseClient.rpc("admin_reconcile_report_item", { target_task_id: row.id, reconciliation_type: row.type, expected_amount: row.amount })
      : supabaseClient.rpc("admin_set_reconciliation_report_hidden", { target_task_id: row.id, reconciliation_type: row.type, hide_item: true }));
    if (!isAdminUser() || userId !== currentSessionUserId) return;
    reconciliationBatchResult = result;
    renderReconciliationBatchResult();
    if (reconcile && (result.succeeded.length || result.failed.length)) {
      const ids = [...new Set([...result.succeeded, ...result.failed.map((item) => item.row)].map((row) => row.id))];
      let refreshFailed = false;
      for (const id of ids) {
        if (!isAdminUser() || userId !== currentSessionUserId) return;
        try {
          const { data, error } = await supabaseClient.from("cleaning_tasks").select("*").eq("id", id).maybeSingle();
          if (error || !data) throw new Error(error?.message || "Task not returned");
          const index = cleaningTasks.findIndex((task) => task.id === id);
          if (index >= 0) cleaningTasks[index] = data;
        } catch (error) {
          refreshFailed = true;
          console.error("Could not refresh reconciled task", { taskId: id, error });
        }
      }
      if (isAdminUser() && userId === currentSessionUserId) {
        renderTaskViews();
        refreshBillingCard();
      }
      if (refreshFailed && active()) status.textContent = "Some attempted tasks could not be refreshed in the task view. Reload the application.";
    }
    if (active()) {
      const refreshWarning = status.textContent.startsWith("Some attempted tasks") ? status.textContent : "";
      const refreshVersion = reconciliationGeneration + 1;
      await loadReconciliationReport();
      if (refreshVersion === reconciliationGeneration && refreshWarning) {
        status.textContent = status.textContent ? `${status.textContent} ${refreshWarning}` : refreshWarning;
      }
    }
  } catch (error) {
    if (version === reconciliationGeneration) {
      reconciliationElement("reconciliationStatus").textContent = `Unable to process selected items: ${error.message}. Refresh and check items before retrying.`;
    }
  } finally {
    reconciliationBusy = false;
    if (isAdminUser()) {
      updateReconciliationSelectionControls();
      if (!reconciliationElement("reconciliationReportWorkspace").classList.contains("hidden")
        && !reconciliationElement("reconciliationStatus").textContent.startsWith("Unable to load reconciliation report.")) {
        renderReconciliationReport();
      }
    }
  }
}

reconciliationElement("reconciliationBackBtn").addEventListener("click", () => showReconciliationReportWorkspace(false));
reconciliationElement("reconciliationRefreshBtn").addEventListener("click", () => { if (!reconciliationBusy) void loadReconciliationReport(); });
reconciliationElement("reconcileSelectedBtn").addEventListener("click", () => void performReconciliationBatch("reconcile"));
reconciliationElement("removeSelectedBtn").addEventListener("click", () => void performReconciliationBatch("remove"));
reconciliationElement("reconciliationTaskBackBtn").addEventListener("click", () => {
  reconciliationPreviewTaskId = null;
  reconciliationElement("reconciliationTaskWorkspace").classList.add("hidden");
  reconciliationElement("reconciliationTaskCard").replaceChildren();
  reconciliationElement("reconciliationReportWorkspace").classList.remove("hidden");
  void loadReconciliationReport();
});
for (const id of ["reconciliationStart", "reconciliationEnd", "reconciliationProperty", "reconciliationShowHidden"]) {
  reconciliationElement(id).addEventListener("change", () => {
    reconciliationSelection.clear();
    renderReconciliationReport();
  });
}
reconciliationElement("reconciliationResults").addEventListener("change", (event) => {
  const input = event.target.closest("input[data-select-task]");
  if (!input) return;
  const row = reconciliationRows.find((item) => item.id === input.dataset.selectTask && item.type === input.dataset.selectType);
  if (!row) return;
  const key = reconciliationRowKey(row);
  if (reconciliationBusy || row.hidden) {
    input.checked = reconciliationSelection.has(key);
    return;
  }
  if (input.checked) reconciliationSelection.add(key);
  else reconciliationSelection.delete(key);
  updateReconciliationSelectionControls();
});
reconciliationElement("reconciliationResults").addEventListener("click", (event) => {
  if (reconciliationBusy) return;
  const button = event.target.closest("button[data-report-action]");
  if (!button) return;
  const row = reconciliationRows.find((item) => item.id === button.dataset.taskId && item.type === button.dataset.itemType);
  if (!row) return;
  if (button.dataset.reportAction === "view") void openReconciliationTask(row);
  if (button.dataset.reportAction === "reconcile") void reconcileReportItem(row);
  if (button.dataset.reportAction === "remove") void setReconciliationItemHidden(row, true);
  if (button.dataset.reportAction === "restore") void setReconciliationItemHidden(row, false);
});
