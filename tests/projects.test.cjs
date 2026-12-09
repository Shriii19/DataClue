const { test } = require("node:test");
const assert = require("node:assert/strict");
const { encode, decode, loadLocal, saveLocal } = require("../projects.js");

function project() {
  return {
    name: "August sales — ₹",
    source: {
      name: "summer.tsv", delimiter: "\t",
      text: 'Order ID\tDate\tSales\tCategory\r\n001\t05/08/2026\t1,250.00\t  Home  \r\n001\t2026-08-05\t10\t \r\n002\t\t-3\t(Blank)',
    },
    mapping: { orderId: 0, date: 1, amount: 2, product: 3, refund: null },
    changes: [
      { row: 0, col: 3, before: "  Home  ", after: "Home" },
      { row: 0, col: 1, before: "05/08/2026", after: "2026-08-05" },
    ],
    dateOrder: "dmy", refundMode: "net", groupCol: 3, period: "7",
    dashboard: {
      start: "2026-08-01", end: "2026-08-15", requireDate: false, category: "Home",
      panels: { kpis: false, trend: true, breakdown: true, records: false },
      trendType: "table", breakdownType: "pie",
    },
  };
}

test("a portable project reopens the original source, selected cleaning changes and dashboard", () => {
  const saved = project();
  const content = encode(saved);
  assert.deepEqual(decode(content), saved);
  assert.equal(content.includes('"before"'), false);
  assert.equal(content.includes('"rows"'), false);
  assert.equal(saved.changes[0].before, "  Home  ");
});

test("a blank category, a category literally named (Blank), and all categories round-trip distinctly", () => {
  for (const category of [null, "(Blank)", undefined]) {
    const saved = project();
    if (category === undefined) delete saved.dashboard.category;
    else saved.dashboard.category = category;
    assert.deepEqual(decode(encode(saved)), saved);
  }
});

test("projects preserve refund treatment and reject incompatible sales and refund currencies", () => {
  const saved = project();
  saved.source.text = "Sales (INR)\tRefund (INR)\n100\t-12";
  saved.changes = [];
  saved.mapping = { amount: 0, refund: 1, orderId: null, date: null, product: null };
  saved.refundMode = "subtract";
  saved.period = "all";
  saved.groupCol = null;
  delete saved.dashboard.category;
  saved.dashboard.start = saved.dashboard.end = "";
  assert.deepEqual(decode(encode(saved)), saved);
  const file = JSON.parse(encode(saved));
  file.project.source.text = file.project.source.text.replace("Refund (INR)", "Refund (USD)");
  assert.throws(() => decode(JSON.stringify(file)), /different currencies/);

  file.project.source.text = "Sales (INR) before fees\tRefund [USD] issued\n100\t-12";
  assert.throws(() => decode(JSON.stringify(file)), /different currencies/);
  // Older refreshes could store a confirmed unit for what appeared to be an unlabeled column.
  file.project.source.text = file.project.source.text.replace("USD", "INR");
  file.project.currencyByColumn = { 0: "INR" };
  assert.deepEqual(decode(JSON.stringify(file)).currencyByColumn, { 0: "INR" });
  file.project.currencyByColumn[0] = "EUR";
  assert.throws(() => decode(JSON.stringify(file)), /consistent with the source column/);
});

test("invalid or duplicate addresses and edits outside the saved mapping are rejected", () => {
  const saved = project();
  function corrupt(change) {
    const file = JSON.parse(encode(saved));
    change(file.project);
    return () => decode(JSON.stringify(file));
  }
  assert.throws(corrupt(p => p.changes.push(p.changes[0])), /duplicate cleaning/);
  assert.throws(corrupt(p => { p.changes[0][0] = -1; }), /invalid address/);
  assert.throws(corrupt(p => { p.changes[0][1] = "A different product"; }), /does not match/);
  assert.throws(corrupt(p => { p.mapping.product = null; }), /does not match/);
  assert.throws(corrupt(p => { p.dateOrder = "mdy"; }), /does not match/);
  assert.throws(corrupt(p => { p.dashboard.categoryRow = 9; }), /category is invalid/);
  saved.changes[0].before = "Home";
  assert.throws(() => encode(saved), /does not match/);
});

test("unsupported versions, malformed sources, invalid configurations and oversized imports are rejected", () => {
  assert.throws(() => decode("{"), /JSON/);
  assert.throws(() => decode('{"format":"DataClue","version":2}'), /version/);
  function invalid(mutate) { const saved = project(); mutate(saved); return () => encode(saved); }
  assert.throws(invalid(p => { p.source.delimiter = "auto"; }), /separator/);
  assert.throws(invalid(p => { p.source.text = '"unclosed'; }), /could not be read/);
  assert.throws(invalid(p => { p.mapping.amount = 0; }), /mapping is invalid/);
  assert.throws(invalid(p => { p.refundMode = "subtract"; }), /requires a refund column/);
  assert.throws(invalid(p => { p.dashboard.category = "No such group"; }), /absent/);
  assert.throws(invalid(p => { p.dashboard.start = "2025-02-29"; }), /date filters/);
  assert.throws(invalid(p => { p.dashboard.start = "2026-08-16"; }), /end date/);
  assert.throws(invalid(p => { p.dashboard.panels.trend = "yes"; }), /panel choices/);
  assert.throws(invalid(p => { p.source.text = "x".repeat(8 * 1024 * 1024 + 1); }), /8 MiB/);
  assert.throws(invalid(p => { p.source.text = "🌱".repeat(2 * 1024 * 1024 + 1); }), /8 MiB/);
});

test("the browser storage API fails explicitly when storage is unavailable", async () => {
  if (globalThis.indexedDB) return;
  await assert.rejects(loadLocal(), /storage is unavailable/);
  await assert.rejects(saveLocal(project()), /storage is unavailable/);
});

test("a local save resolves on commit and an aborted replacement preserves the last save", async t => {
  let committed;
  let abortNext = false;
  const connections = [];
  const storage = {
    open() {
      const database = {
        closed: false,
        close() { this.closed = true; },
        transaction() {
          const transaction = {
            objectStore() {
              return {
                get() {
                  const request = { result: committed };
                  setImmediate(() => transaction.oncomplete());
                  return request;
                },
                put(text) {
                  const request = { result: "latest" };
                  setImmediate(() => {
                    if (abortNext) {
                      abortNext = false;
                      transaction.error = new Error("Storage quota exceeded");
                      transaction.onabort();
                    } else {
                      committed = text;
                      transaction.oncomplete();
                    }
                  });
                  return request;
                },
              };
            },
          };
          return transaction;
        },
      };
      connections.push(database);
      const request = { result: database };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  Object.defineProperty(globalThis, "indexedDB", { value: storage, configurable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "indexedDB", previous);
    else delete globalThis.indexedDB;
  });
  assert.equal(await loadLocal(), null);
  const original = project();
  await saveLocal(original);
  assert.deepEqual(await loadLocal(), original);
  abortNext = true;
  await assert.rejects(saveLocal({ ...original, name: "Revised" }), /quota/);
  assert.deepEqual(await loadLocal(), original);
  assert.ok(connections.every(database => database.closed));
});
