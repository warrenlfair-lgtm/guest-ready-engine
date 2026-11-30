// Run with JavaScriptCore: jsc tests/invoice_number.test.js
const source = readFile("app.js");
const start = source.indexOf("function buildInvoiceNumber(");
const end = source.indexOf("async function finalizeInvoiceDraft()", start);
if (start < 0 || end < 0) throw new Error("Invoice saving functions not found");
function assert(value, message) { if (!value) throw new Error(message); }
const numbers = [];
let insertAttempts = 0;
let failInsert = null;
let queryError = null;
let pauseQuery = null;
let itemInserts = 0;
const alerts = [];
let draft = null;
const supabase = {
  from(table) {
    if (table === "invoice_items") return { insert: async () => { itemInserts++; return {}; } };
    if (table !== "invoices") throw new Error(`Unexpected table ${table}`);
    return {
      select() {
        return {
          like(key, prefix) {
            return {
              order() {
                return {
                  async range(from, to) {
                    if (pauseQuery) await pauseQuery;
                    if (queryError) return { error: { message: queryError } };
                    return { data: numbers.filter((number) => number.startsWith(prefix.slice(0, -1)))
                      .sort().slice(from, to + 1).map((invoice_number) => ({ invoice_number })) };
                  },
                };
              },
            };
          },
        };
      },
      insert(payload) {
        const number = payload[0].invoice_number;
        return { select() { return { async single() {
          insertAttempts++;
          if (failInsert) return { error: failInsert };
          if (numbers.includes(number)) return { error: { code: "23505", message: 'duplicate key violates unique constraint "invoices_invoice_number_key"' } };
          numbers.push(number);
          return { data: { id: `invoice-${insertAttempts}`, invoice_number: number } };
        } }; } };
      },
    };
  },
};
const api = new Function("supabaseClient", "requireAdminAccess", "recalculateInvoiceDraftTotals", "alert",
  "loadInvoices", "renderInvoiceHistory", "renderInvoicePreview", "INVOICE_ITEM_SOURCES", "DEFAULT_INVOICE_TERMS",
  `let currentInvoiceDraft; ${source.slice(start, end)}
   return { buildInvoiceNumber, getNextInvoiceNumber, saveInvoiceDraft, setDraft(value) { currentInvoiceDraft = value; } };`
)(supabase, () => true, () => {}, (message) => alerts.push(message), async () => {},
  () => {}, () => {}, { MANUAL: "manual", FOUL_WEATHER: "foul_weather", HEAVY_DEBRIS: "heavy_debris" }, "Upon Receipt");
function setDraft() {
  draft = { propertyId: "property", status: "draft", isManualInvoice: true, items: [{ description: "Service", amount: 75 }] };
  api.setDraft(draft);
}
async function main() {
  const year = new Date().getFullYear();
  const prefix = `GR-${year}-`;
  assert(api.buildInvoiceNumber([`${prefix}0001`, `${prefix}10000`, `${prefix}broken`, `${prefix}5-extra`], year) === `${prefix}10001`, "Numeric allocation must handle five digits and ignore malformed numbers");
  for (let i = 1; i <= 1200; i++) numbers.push(`${prefix}${String(i).padStart(4, "0")}`);
  assert(await api.getNextInvoiceNumber() === `${prefix}1201`, "Allocation must read beyond the first database page");
  setDraft();
  const originalInsert = supabase.from;
  let race = true;
  supabase.from = (table) => {
    const query = originalInsert(table);
    if (table === "invoices") {
      const insert = query.insert;
      query.insert = (payload) => {
        if (race) { numbers.push(payload[0].invoice_number); race = false; }
        return insert(payload);
      };
    }
    return query;
  };
  assert(await api.saveInvoiceDraft(), "Collision should retry and save");
  assert(draft.invoiceNumber === `${prefix}1202` && insertAttempts === 2 && itemInserts === 1, "Retry must allocate a fresh number and insert items once");
  supabase.from = originalInsert;
  setDraft();
  queryError = "Permission denied";
  assert(!(await api.saveInvoiceDraft()) && alerts.at(-1).includes("Permission denied"), "Read error must stop saving and be visible");
  queryError = null;
  failInsert = { code: "23505", message: 'duplicate key violates unique constraint "some_other_constraint"' };
  const priorAttempts = insertAttempts;
  assert(!(await api.saveInvoiceDraft()) && insertAttempts === priorAttempts + 1 && alerts.at(-1).includes("some_other_constraint"), "Other uniqueness errors must not be retried");
  failInsert = { code: "23505", message: 'duplicate key violates unique constraint "invoices_invoice_number_key"' };
  const collisionAttempts = insertAttempts;
  assert(!(await api.saveInvoiceDraft()) && insertAttempts === collisionAttempts + 5 && alerts.at(-1).includes("invoices_invoice_number_key"), "Repeated collisions must stop and show the database error");
  failInsert = null;
  let resolveQuery;
  pauseQuery = new Promise((resolve) => { resolveQuery = resolve; });
  const pending = api.saveInvoiceDraft();
  assert(!(await api.saveInvoiceDraft()) && alerts.at(-1).includes("already in progress"), "Repeated clicks must not create another invoice");
  resolveQuery();
  assert(await pending, "Original save should complete");
  setDraft();
  const originalDraft = draft;
  pauseQuery = new Promise((resolve) => { resolveQuery = resolve; });
  const switching = api.saveInvoiceDraft();
  setDraft();
  const otherDraft = draft;
  resolveQuery();
  assert(await switching && originalDraft.id && !otherDraft.id, "Switching drafts during save must not attach the invoice to the wrong draft");
  print("PASS: invoice allocation, pagination, collision retry and save guard");
}
main().catch((error) => { print(`FAIL: ${error.message}`); quit(1); });
