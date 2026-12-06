// Run from the project folder with node bench/bench-sales.cjs.
const assert = require("node:assert/strict");
const { cpus } = require("node:os");
const { performance } = require("node:perf_hooks");
const csv = require("../csv.js");
const { suggest } = require("../mapping.js");
const cleaning = require("../cleaning.js");
const analytics = require("../analytics.js");
const dashboard = require("../dashboard-data.js");

function salesCSV(ordersPerDay) {
  const lines = ["Order ID,Date,Sales (INR),Refund (INR),Product"];
  for (let day = 1; day <= 14; day++) {
    const date = `2026-06-${String(day).padStart(2, "0")}`;
    let lampPrice = day <= 7 ? "1100.00" : "1200.00";
    if (day === 1) lampPrice = '"1,100.00"';
    if (day === 8) lampPrice = '"1,200.00"';
    for (let order = 1; order <= ordersPerDay; order++) {
      const id = String((day - 1) * ordersPerDay + order).padStart(7, "0");
      lines.push(`${id},${date},${lampPrice},,Lamp`);
      lines.push(`${id},${day === 8 ? "08/06/2026" : date},50.00,-5.00,Bulb`);
    }
  }
  return lines.join("\r\n");
}

function run(source, ordersPerDay) {
  const started = performance.now();
  const parsed = csv.parse(source);
  const mapping = suggest(parsed.headers);
  const imported = performance.now();
  const options = { groupCol: mapping.product, dateOrder: "dmy", refundMode: "subtract", period: "7" };
  const review = cleaning.inspect(parsed.rows, mapping, options);
  const rows = cleaning.apply(parsed.rows, review.changes);
  const cleaned = performance.now();
  const report = analytics.build(rows, mapping, options);
  const analyzed = performance.now();
  const model = dashboard.create(rows, mapping, options);
  const dashboardReady = performance.now();
  const filtered = model.filter({ start: "2026-06-08", end: "2026-06-14", category: "Lamp" });
  const finished = performance.now();

  // Each order has one lamp and one bulb. The bulb contributes 50 less a 5 refund.
  const weeklyOrders = 7 * ordersPerDay;
  function expectedWeek(centsPerOrder, linesPerOrder) {
    return { orders: weeklyOrders, rowCount: linesPerOrder * weeklyOrders,
      net: BigInt(weeklyOrders) * centsPerOrder, aov: centsPerOrder };
  }
  assert.deepEqual(parsed.issues, []);
  assert.equal(rows.length, 28 * ordersPerDay);
  assert.deepEqual(review.findings, []);
  assert.equal(review.changes.length, 3 * ordersPerDay);
  assert.deepEqual(report.previous, expectedWeek(114500n, 2));
  assert.deepEqual(report.current, expectedWeek(124500n, 2));
  assert.deepEqual(filtered.current, expectedWeek(120000n, 1));
  assert.equal(filtered.entries.length, weeklyOrders);
  assert.equal(filtered.timeline.length, 7);
  assert.equal(filtered.excludedCount, 0);

  return { importMap: imported - started, clean: cleaned - imported, analysis: analyzed - cleaned,
    dashboard: dashboardReady - analyzed, filter: finished - dashboardReady, total: finished - started };
}

console.log(`${process.version} | ${process.platform} ${process.arch} | ${cpus()[0].model.trim()}`);
console.log("Synthetic CSV pipeline. Median milliseconds from 3 runs after a small warm-up; source generation and assertions are untimed.");
run(salesCSV(10), 10);
const results = [];
for (const ordersPerDay of [50, 500, 2500]) {
  const source = salesCSV(ordersPerDay);
  const samples = Array.from({ length: 3 }, () => run(source, ordersPerDay));
  const result = { rows: 28 * ordersPerDay, bytes: Buffer.byteLength(source) };
  for (const key of Object.keys(samples[0])) {
    const sorted = samples.map(sample => sample[key]).sort((a, b) => a - b);
    result[key] = Number(sorted[1].toFixed(1));
  }
  results.push(result);
}
console.table(results);
