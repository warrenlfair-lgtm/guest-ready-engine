// Run with JavaScriptCore: jsc tests/labor_payment.test.js
function assert(value, message) { if (!value) throw new Error(message || "Assertion failed"); }
assert.equal = (actual, expected, message) => assert(actual === expected, message || `Expected ${expected}, got ${actual}`);
assert.ok = (value, message) => assert(Boolean(value), message);
assert.match = (value, pattern) => assert(pattern.test(value), `Expected ${value} to match ${pattern}`);
const source = readFile("app.js");
const start = source.indexOf("let laborPaymentInProgress = false;");
const end = source.indexOf("window.setLaborTaskPaymentStatus = setLaborTaskPaymentStatus;", start);
assert(start >= 0 && end > start, "Labor payment functions exist");

const elements = {
  laborPaymentMessage: { textContent: "" },
  laborPaymentDialogMessage: { textContent: "" },
  laborPaymentConfirmBtn: { textContent: "" },
  laborPaymentDialog: {
    returnValue: "",
    addEventListener(event, callback) { this.onClose = callback; },
    showModal() { this.open = true; },
    close(value) { this.returnValue = value; this.open = false; this.onClose(); },
  },
};
const tasks = [{ id: "task", property_id: "property", labor_amount: 125, technician_name: "Technician" }];
let payload, writes = 0, error = null, renders = 0;
const client = {
  from(table) {
    assert.equal(table, "cleaning_tasks");
    return {
      update(value) {
        payload = value;
        writes++;
        return {
          eq(key, id) {
            assert.equal(key, "id");
            assert.equal(id, "task");
            return { select: () => ({ single: async () => ({ data: error ? null : { ...payload }, error }) }) };
          },
        };
      },
    };
  },
};
const { setLaborTaskPaymentStatus } = new Function(
  "document", "cleaningTasks", "getPropertyName", "toMoney", "supabaseClient", "renderLaborReport",
  `${source.slice(start, end)}; return { setLaborTaskPaymentStatus };`,
)(
  { getElementById: (id) => elements[id] }, tasks, () => "Property", (amount) => `$${amount}`,
  client, () => { renders++; },
);

async function run() {
  const dialog = elements.laborPaymentDialog;
  let pending = setLaborTaskPaymentStatus("task", true);
  assert.equal(dialog.open, true);
  assert.match(elements.laborPaymentDialogMessage.textContent, /Mark \$125 labor for Property/);
  await setLaborTaskPaymentStatus("task", true);
  assert.equal(writes, 0, "Duplicate action cannot write while confirmation is open");
  dialog.close("cancel");
  await pending;
  assert.equal(writes, 0, "Cancellation does not write");

  pending = setLaborTaskPaymentStatus("task", true);
  dialog.close("confirm");
  await pending;
  assert.equal(writes, 1);
  assert.equal(tasks[0].labor_paid, true);
  assert.ok(tasks[0].labor_paid_at);
  assert.equal(elements.laborPaymentMessage.textContent, "Labor marked paid.");

  pending = setLaborTaskPaymentStatus("task", false);
  assert.equal(elements.laborPaymentConfirmBtn.textContent, "Reverse Paid");
  dialog.close("confirm");
  await pending;
  assert.equal(tasks[0].labor_paid, false);
  assert.equal(tasks[0].labor_paid_at, null);
  assert.equal(renders, 2);

  error = { message: "Permission denied" };
  pending = setLaborTaskPaymentStatus("task", true);
  dialog.close("confirm");
  await pending;
  assert.match(elements.laborPaymentMessage.textContent, /Permission denied/);
  assert.equal(tasks[0].labor_paid, false);
  assert.equal(renders, 2);
  print("Labor payment tests passed");
}
run().catch((error) => { throw error; });
