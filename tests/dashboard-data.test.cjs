const test = require("node:test");
const assert = require("node:assert/strict");
const { create } = require("../dashboard-data.js");

const mapping = { orderId: 0, date: 1, amount: 2, refund: 3 };
const options = { groupCol: 4, dateOrder: "dmy", refundMode: "subtract" };
const rows = [
  ["A", "2026-08-01", "500", "", "Home"],
  ["B", "03/08/2026", "12.03", "-2", "Home"],
  ["C", "2026-08-03", "1.00", "", "Kitchen"],
  ["B", "2026-08-03", "-.02", "", "Home"],
  ["D", "2026-08-04", "14.00", "4", "Home"],
  ["E", "2026-08-04", "1,450", "", "Home"],
  ["F", "", "0.10", "", "Home"],
  ["G", "2026-08-05", "100", "", "Home"],
];

test("inclusive date and category filters update every figure and preserve source indices", () => {
  const model = create(rows, mapping, options);
  assert.deepEqual([model.start, model.end], ["2026-08-01", "2026-08-05"]);
  assert.deepEqual(model.categories.map(item => item.key), ["Home", "Kitchen"]);
  const report = model.filter({ start: "2026-08-03", end: "2026-08-04", category: "Home" });
  assert.deepEqual(report.current, { net: 2001n, orders: 2, aov: 1001n, rowCount: 3 });
  assert.deepEqual(report.groups, [{ key: "Home", label: "Home", net: 2001n, count: 3 }]);
  assert.equal(report.excludedCount, 1);
  assert.equal(report.undatedCount, 0);
  assert.deepEqual(report.drill("all").map(row => row.index), [1, 3, 4]);
  assert.deepEqual(report.drill("date", "2026-08-03").map(row => row.index), [1, 3]);
  assert.deepEqual(report.timeline.map(point => [point.key, point.net]), [["2026-08-03", 1001n], ["2026-08-04", 1000n]]);
  for (const [kind, series] of [["date", report.timeline], ["group", report.groups]]) {
    for (const point of series) {
      const total = report.drill(kind, point.key).reduce((sum, entry) => sum + entry.net, 0n);
      assert.equal(total, point.net);
    }
  }
});

test("clearing filters restores undated rows while the trend contains only dated sales", () => {
  const model = create(rows, mapping, options);
  const dated = model.filter({ start: model.start });
  assert.equal(dated.undatedCount, 0);
  assert.equal(model.filter({ end: model.end }).current.net, dated.current.net);
  const all = model.filter({ start: "", end: "", category: undefined });
  assert.equal(all.current.net, dated.current.net + 10n);
  assert.equal(all.undatedCount, 1);
  assert.equal(all.timeline.reduce((sum, point) => sum + point.net, 0n), dated.current.net);
  assert.equal(all.excludedCount, 1);
  assert.deepEqual(all.drill("group", "Kitchen").map(row => row.index), [2]);
});

test("a blank category, literal placeholder text and no filter remain different", () => {
  const model = create([["", "1"], ["(Blank)", "2"], ["(Blank) (missing)", "3"], [" ", "-1"]], { amount: 1 }, { groupCol: 0 });
  assert.equal(new Set(model.categories.map(item => item.label)).size, 3);
  const all = model.filter();
  assert.equal(all.current.net, 500n);
  const empty = model.filter({ category: null });
  assert.deepEqual(empty.current, { net: 0n, orders: null, aov: null, rowCount: 2 });
  assert.deepEqual(all.drill("group", null).map(row => row.index), [0, 3]);
  assert.equal(model.filter({ category: "(Blank)" }).current.net, 200n);
  assert.equal(empty.groups[0].label, model.categories.find(item => item.key === null).label);
});

test("filter changes reuse parsed source entries", () => {
  let amountReads = 0;
  const trackedRows = rows.map(row => new Proxy(row, {
    get(target, property) {
      if (property === String(mapping.amount)) amountReads++;
      return target[property];
    },
  }));
  const model = create(trackedRows, mapping, options);
  assert.equal(amountReads, rows.length);
  const original = model.filter().entries;
  const selected = model.filter({ end: "2026-08-04", category: "Kitchen" }).entries;
  assert.equal(selected[0], original[2]);
  assert.equal(amountReads, rows.length);
});

test("empty intersections and missing dimensions leave unavailable metrics empty", () => {
  const model = create(rows, mapping, options);
  for (const filters of [{ category: "absent" }, { start: "2027-01-01" }, { start: "2026-08-04", end: "2026-08-02" }]) {
    const report = model.filter(filters);
    assert.deepEqual(report.current, { net: null, orders: null, aov: null, rowCount: 0 });
    assert.deepEqual([report.entries, report.groups, report.timeline], [[], [], []]);
  }
  const onlyAmounts = create([["9007199254740993.01"]], { amount: 0 });
  assert.deepEqual([onlyAmounts.start, onlyAmounts.end, onlyAmounts.categories], [null, null, []]);
  assert.deepEqual(onlyAmounts.filter().current, { net: 900719925474099301n, orders: null, aov: null, rowCount: 1 });
  assert.equal(onlyAmounts.filter({ requireDate: true }).current.rowCount, 0);
});
