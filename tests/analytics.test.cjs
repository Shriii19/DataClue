const assert = require("node:assert/strict");
const test = require("node:test");
const { build, formatMoney } = require("../analytics.js");

const mapped = { orderId: 0, date: 1, amount: 2, refund: 3, product: 4 };
const all = { period: "all", groupCol: mapped.product };

test("sales, distinct IDs and average reconcile to eligible source lines", () => {
  const rows = [
    ["0007", "2026-08-03", "19.18", "", "Mugs"],
    ["0007", "2026-08-03", ".32", "2", "Mugs"],
    ["7", "2026-08-04", "1.00", "", "Tea"],
    [" 7", "2026-08-04", "-.49", "", "Tea"],
  ];
  const result = build(rows, mapped, all);
  assert.deepEqual(result.current, { net: 2001n, orders: 3, aov: 667n, rowCount: 4 });
  assert.equal(result.entries.reduce((sum, line) => sum + line.net, 0n), result.current.net);
  assert.deepEqual(result.groups.map(g => [g.key, g.net, g.previousNet, g.count]), [["Mugs", 1950n, null, 2], ["Tea", 51n, null, 2]]);
  assert.deepEqual(result.timeline, [{ date: "2026-08-03", net: 1950n }, { date: "2026-08-04", net: 51n }]);
  assert.deepEqual(result.entries.map(line => line.index), [0, 1, 2, 3]);
});

test("refunds remain separate unless subtraction is selected; both refund signs reduce sales", () => {
  const rows = [
    ["1", "", "10", "2.50", "Tea"], ["2", "", "6", "-1.25", "Tea"],
    ["3", "", "-1", "  ", "Tea"], ["4", "", "4", "unknown", "Tea"],
    ["5", "", "", "3", "Tea"],
  ];
  assert.equal(build(rows, mapped, all).current.net, 1900n);
  const result = build(rows, mapped, { ...all, refundMode: "subtract" });
  assert.equal(result.current.net, 1125n);
  assert.deepEqual(result.entries.map(line => line.net), [750n, 475n, -100n, null, null]);
  assert.match(result.entries[3].reason, /Refund amount/);
  assert.match(result.entries[4].reason, /Sales amount is missing/);
  assert.match(build(rows, { ...mapped, refund: null }, { refundMode: "subtract" }).entries[0].reason, /refund column/);
});

test("preserves exact cents and rounds positive and negative half cents away from zero", () => {
  assert.equal(formatMoney(build([["1", "9007199254740993.12000"]], { orderId: 0, amount: 1 }).current.net), "9,007,199,254,740,993.12");
  assert.equal(formatMoney(-1n), "-0.01");
  assert.equal(formatMoney(0n), "0.00");
  assert.equal(formatMoney(null), "—");
  for (const sign of [1n, -1n]) {
    const amount = sign > 0n ? ".01" : "-.01";
    const summary = build([["1", amount], ["2", "0"]], { orderId: 0, amount: 1 }).current;
    assert.equal(summary.aov, sign);
  }
});

test("explains invalid inputs, retains real zero, unavailable metrics and distinct blank groups", () => {
  const rows = [["0", "", "2026-06-02"], ["2.500", "(Blank)", "2026-06-02"], ["1.005", "Y"], ["1,450.00", "X"], ["9".repeat(102), "Z"]];
  const report = build(rows, { amount: 0, date: 2 }, { groupCol: 1 });
  assert.deepEqual(report.current, { net: 250n, aov: null, orders: null, rowCount: 2 });
  assert.deepEqual(report.groups.map(group => group.key), ["(Blank)", null]);
  assert.match(report.entries[2].reason, /decimal places/);
  assert.match(report.entries[3].reason, /plain decimal/);
  assert.match(report.entries[4].reason, /limit/);
  assert.equal(build([[" ", "0"]], { amount: 1, orderId: 0 }).current.net, null);
  assert.equal(build([["", "0"]], { amount: 1 }).current.net, 0n);
  assert.equal(build([["1"]], {}).current.net, null);
  assert.deepEqual(build([], mapped, all).current, { net: null, orders: null, aov: null, rowCount: 0 });
});

test("seven-day windows use UTC calendar dates and compare the immediately preceding seven days", () => {
  const rows = [
    ["A", "2024-02-19", "75", "", "Old"],
    ["B", "2024-02-20", "100", "", "Old"],
    ["C", "2024-02-26", "50", "", "Tea"],
    ["D", "2024-02-27", "60", "", "Tea"],
    ["D", "2024-02-29", "15", "", "Tea"],
    ["E", "2024-03-04", "20", "", "New"],
    ["F", "2024-02-24", "unknown", "", "Tea"],
    ["G", "ambiguous", "1", "", "Tea"],
  ];
  const result = build(rows, mapped, { ...all, period: "7" });
  assert.deepEqual(result.range, { start: "2024-02-27", end: "2024-03-04", previousStart: "2024-02-20", previousEnd: "2024-02-26" });
  assert.deepEqual(result.current, { net: 9500n, orders: 2, aov: 4750n, rowCount: 3 });
  assert.deepEqual(result.previous, { net: 15000n, orders: 2, aov: 7500n, rowCount: 2 });
  assert.deepEqual(result.entries.map(line => line.period), ["outside", "previous", "previous", "current", "current", "current", "excluded", "excluded"]);
  assert.deepEqual(result.groups.map(g => [g.key, g.net, g.previousNet]), [["Tea", 7500n, 5000n], ["New", 2000n, 0n], ["Old", 0n, 10000n]]);
  assert.match(result.comparisonNote, /previous total omits 1 row/);
  assert.equal(result.undatedCount, 1);
});

test("partial, absent and invalid periods never fabricate zero comparison sales", () => {
  const schema = { date: 0, amount: 1 };
  const opts = { period: "30", groupCol: 0 };
  const partial = build([["2025-12-10", "10"], ["2026-01-01", "15"]], schema, opts);
  assert.equal(partial.range.start, "2025-12-03");
  assert.equal(partial.previous, null);
  assert.match(partial.comparisonNote, /part of the current period/);
  const gap = build([["2025-01-01", "10"], ["2026-01-01", "15"]], schema, opts);
  assert.equal(gap.previous, null);
  assert.match(gap.comparisonNote, /previous period has no eligible/);
  const emptyCurrent = build([["2025-11-03", "11"], ["2026-01-01", "bad"]], schema, opts);
  assert.equal(emptyCurrent.current.net, null);
  assert.equal(emptyCurrent.previous.net, 1100n);
  assert.deepEqual(emptyCurrent.groups, []);
  assert.match(emptyCurrent.comparisonNote, /current period has no eligible/);
  assert.equal(build([["missing", "1"]], schema, opts).range.end, null);
});

test("all-time totals include undated sales and dated views honor the selected date order", () => {
  const schema = { date: 0, amount: 1 };
  const rows = [["03/04/2026", "4"], ["", "3"], ["2026/4/3", "1"]];
  const auto = build(rows, schema, { period: "all" });
  assert.equal(auto.current.net, 800n);
  assert.equal(auto.undatedCount, 2);
  assert.deepEqual(auto.timeline, [{ date: "2026-04-03", net: 100n }]);
  const dated = build(rows, schema, { period: "7", dateOrder: "dmy" });
  assert.equal(dated.current.net, 500n);
  assert.equal(dated.undatedCount, 1);
  assert.deepEqual(dated.timeline, [{ date: "2026-04-03", net: 500n }]);
  assert.equal(build(rows, schema, { period: "7", dateOrder: "mdy" }).current.net, 100n);
});
