const assert = require("node:assert/strict");
const test = require("node:test");
const { inspect, apply } = require("../cleaning.js");

test("changes only mapped cells and preserves IDs, unmapped notes, and source rows", () => {
  const rows = Object.freeze([Object.freeze([" 0007 ", " 2026/3/9 ", " 3.00 ", "  tea  kettle ", " leave me ", ""])]);
  const mapping = { orderId: 0, date: 1, amount: 2, product: 3, refund: 5 };
  const { changes, findings } = inspect(rows, mapping);
  assert.deepEqual(findings, []);
  assert.deepEqual(changes.map(({ before, after }) => [before, after]), [
    [" 0007 ", "0007"], [" 2026/3/9 ", "2026-03-09"], [" 3.00 ", "3.00"], ["  tea  kettle ", "tea  kettle"],
  ]);
  assert.deepEqual(apply(rows, [changes[1]]), [[" 0007 ", "2026-03-09", " 3.00 ", "  tea  kettle ", " leave me ", ""]]);
  const cleaned = apply(rows, changes);
  assert.deepEqual(inspect(cleaned, mapping), { changes: [], findings: [] });
  assert.equal(rows[0][1], " 2026/3/9 ");
  assert.throws(() => apply(cleaned, changes), /source value changed/);
});

test("auto date format converts calendar-valid, unambiguous dates and flags the rest", () => {
  const dates = ["2024/2/29", "13/3/2026", "3/13/2026", "03/03/2026", "03/04/2026", "2025/2/29", "31/04/2024", "00/1/2026", "2026-03/04", "2026-03-04", "2000/02/29", "1900/02/29"];
  const rows = dates.map(date => [date]);
  const review = inspect(rows, { date: 0 });
  assert.deepEqual(review.changes.map(change => change.after), ["2024-02-29", "2026-03-13", "2026-03-13", "2026-03-03", "2000-02-29"]);
  assert.deepEqual(review.findings.map(finding => finding.row), [4, 5, 6, 7, 8, 11]);
  assert.match(review.findings[0].message, /day\/month/);
});

test("user-selected date order resolves ambiguity and still validates dates", () => {
  const rows = [["03/04/2026"], ["13/3/2026"], ["2/29/2025"]];
  const dmy = inspect(rows, { date: 0 }, { dateOrder: "dmy" });
  const mdy = inspect(rows, { date: 0 }, { dateOrder: "mdy" });
  assert.deepEqual(dmy.changes.map(change => change.after), ["2026-04-03", "2026-03-13"]);
  assert.deepEqual(mdy.changes.map(change => change.after), ["2026-03-04"]);
  assert.deepEqual(mdy.findings.map(finding => finding.row), [1, 2]);
});

test("money keeps signs, precision, and currency context; grouped decimals get a reversible suggestion", () => {
  const amounts = ["-1,234,567.5000", "+0,001.00", "900719925474099312345678.1234500", "-0.00", ".50", "1,234", "55,25", "₹1,234.50", "1,23.00", "1.234,50", "15 boxes", "1e3"];
  const rows = amounts.map(amount => [amount, ""]);
  const review = inspect(rows, { amount: 0, refund: 1 });
  assert.deepEqual(review.changes.map(change => change.after), ["-1234567.5000", "+0001.00"]);
  assert.deepEqual(review.findings.map(finding => finding.row), [5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual(apply(rows, review.changes).slice(2), rows.slice(2));
  assert.equal(inspect([[" -1,234.500 "]], { refund: 0 }).changes[0].after, "-1234.500");
});

test("detects exact full-row repeats while retaining separate line items for the same order", () => {
  const rows = [
    ["007", "A", "2", "1"], ["007", "B", "2", "1"], ["007", "A", "2", "1"],
    ["007", "A", "2", "2"], ["007", "A", "2", "1"],
  ];
  const { changes, findings } = inspect(rows, { orderId: 0, product: 1, amount: 2 });
  assert.deepEqual(findings.map(({ row, col, relatedRow }) => [row, col, relatedRow]), [[2, null, 0], [4, null, 0]]);
  assert.deepEqual(apply(rows, changes), rows);
});

test("separates missing required values from optional refunds and unmapped cells", () => {
  const rows = [["", " ", "", "  ", "", "leave this space "]];
  const result = inspect(rows, { orderId: 0, date: 1, amount: 2, product: 3, refund: 4 });
  assert.deepEqual(result.findings.map(finding => finding.col), [0, 1, 2, 3]);
  assert.deepEqual(result.changes.map(change => change.col), [1, 3]);
  assert.deepEqual(inspect(rows, { refund: 4, orderId: null }), { changes: [], findings: [] });
  assert.deepEqual(inspect([], {}), { changes: [], findings: [] });
  assert.deepEqual(apply([], []), []);
});
