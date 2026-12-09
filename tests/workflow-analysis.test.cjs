const test = require("node:test");
const assert = require("node:assert/strict");
const { suggest } = require("../mapping.js");
const { build, headerCurrency, compareDates } = require("../analytics.js");
const { create } = require("../dashboard-data.js");

const mapping = { orderId: 0, date: 1, amount: 2, refund: 3 };
const categories = [null, "(Blank)", "Shop", "Web"];
const dateAt = age => new Date(Date.UTC(2024, 2, 4 - age)).toISOString().slice(0, 10);

// Generate source text from known cents, calendar ages and business IDs, so the
// expected answers never depend on the application's parsers or summaries.
function ledgerFixture() {
  let seed = 1234567;
  function next() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed;
  }
  const records = [];
  const rows = [];
  for (let index = 0; index < 180; index++) {
    const age = Math.floor(index / 2);
    const sale = next() % 25000 - 9000;
    const refund = index % 4 === 0 ? 0 : next() % 1000 - 500;
    const id = index % 23 === 7 ? null : String(next() % 24).padStart(4, "0");
    const group = categories[next() % categories.length];
    const date = index % 9 === 3 ? null : dateAt(age);
    const badSale = index % 19 === 4;
    const badRefund = index % 29 === 8;
    records.push({ index, age, id, group, date, sale, refund, badSale, badRefund });
    rows.push([id || "", date || "undated", badSale ? "?" : (sale / 100).toFixed(2),
      badRefund ? "?" : refund ? (refund / 100).toFixed(2) : "", group ?? " "]);
  }
  return { records, rows };
}

function total(lines) {
  return lines.reduce((sum, row) => sum + row.net, 0);
}

function expectedSummary(lines) {
  if (!lines.length) return { rowCount: 0, net: null, orders: null, aov: null };
  const net = total(lines);
  const orders = new Set(lines.map(row => row.id)).size;
  const rounded = Math.sign(net) * Math.round(Math.abs(net) / orders);
  return { rowCount: lines.length, net: BigInt(net), orders, aov: BigInt(rounded) };
}

for (const mode of ["net", "subtract"]) {
  test("analysis, dashboard series, and drill-down reconcile against the ledger with refund mode " + mode, () => {
    const { rows, records } = ledgerFixture();
    const options = { refundMode: mode, groupCol: 4 };
    const dashboard = create(rows, mapping, options);
    const valid = records.filter(row => row.id && !row.badSale && !(mode === "subtract" && row.badRefund))
      .map(row => ({ ...row, net: row.sale - (mode === "subtract" ? Math.abs(row.refund) : 0) }));

    for (const days of [0, 7, 30]) {
      const report = build(rows, mapping, { ...options, period: days ? String(days) : "all" });
      const current = valid.filter(row => !days || (row.date && row.age < days));
      assert.deepEqual(report.current, expectedSummary(current));
      const dates = days ? { start: dateAt(days - 1), end: dateAt(0) } : {};
      assert.deepEqual(dashboard.filter(dates).current, expectedSummary(current));
      if (days) {
        const previous = valid.filter(row => row.date && row.age >= days && row.age < 2 * days);
        assert.deepEqual(report.previous, expectedSummary(previous));
        assert.deepEqual([report.range.previousStart, report.range.previousEnd], [dateAt(2 * days - 1), dateAt(days)]);
        for (const group of report.groups) {
          assert.equal(group.previousNet, BigInt(total(previous.filter(row => row.group === group.key))));
        }
      }
    }

    for (const [newest, oldest] of [[0, 89], [0, 0], [4, 13], [32, 61], [90, 99]]) {
      for (const category of [undefined, ...categories]) {
        const scope = records.filter(row => row.date && row.age >= newest && row.age <= oldest &&
          (category === undefined || row.group === category));
        const included = valid.filter(row => row.date && row.age >= newest && row.age <= oldest &&
          (category === undefined || row.group === category));
        const filtered = dashboard.filter({ start: dateAt(oldest), end: dateAt(newest), category });
        assert.deepEqual(filtered.current, expectedSummary(included));
        assert.equal(filtered.excludedCount, scope.length - included.length);
        assert.deepEqual(filtered.entries.map(row => row.index), included.map(row => row.index));
        for (const [kind, field, series] of [["date", "date", filtered.timeline], ["group", "group", filtered.groups]]) {
          assert.deepEqual(new Set(series.map(point => point.key)), new Set(included.map(row => row[field])));
          for (const point of series) {
            const lines = included.filter(row => row[field] === point.key);
            assert.equal(point.net, BigInt(total(lines)));
            assert.deepEqual(filtered.drill(kind, point.key).map(row => row.index), lines.map(row => row.index));
          }
        }
      }
    }
  });
}

test("currency labels survive automatic camel-case sales and refund column mapping", () => {
  const headings = ["orderId", "totalSalesUSD", "refundAmountEUR"];
  const suggested = suggest(headings);
  assert.equal(headerCurrency(headings[suggested.amount]), "USD");
  assert.equal(headerCurrency(headings[suggested.refund]), "EUR");
  assert.equal(headerCurrency("INRSalesAmount"), "INR");
});

test("currency labels in qualified headings remain distinct from ordinary sales words", () => {
  assert.equal(headerCurrency("Sales (USD) before fees"), "USD");
  assert.equal(headerCurrency("Refunds [eur] issued"), "EUR");
  assert.equal(headerCurrency("All sales"), "");
  assert.equal(headerCurrency("Sales (all) before fees"), "ALL");
});

test("dashboard filter bounds compare calendar years numerically across different widths", () => {
  const dashboard = create([["9999-11-30", "6"], ["2000-01-01", "10"]], { date: 0, amount: 1 });
  assert.equal(compareDates("9999-01-01", "10000-01-01"), -1);
  assert.equal(compareDates("009999-01-01", "9999-01-01"), 0);
  assert.equal(dashboard.filter({ start: "9999-01-01", end: "10000-01-01" }).current.net, 600n);
  assert.equal(dashboard.filter({ start: "10000-01-01" }).current.rowCount, 0);
  assert.equal(dashboard.filter({ end: "10000-01-01" }).current.net, 1600n);
});
