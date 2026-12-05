const test = require("node:test");
const assert = require("node:assert/strict");
const { csv, filteredCSV, fileStem } = require("../downloads.js");
const { parse } = require("../csv.js");
const { create } = require("../dashboard-data.js");

test("preview CSV restores every column and row, including empty records and multiline Unicode text", () => {
  const headings = ["Order ID", "Comments", "Net, EUR"];
  const rows = [["001", 'said "café"\r\nअगला', "-1.50"], ["", " north;east ", ""], ["003", "unusable", "oops"]];
  const result = csv(headings, rows);
  assert.ok(result.startsWith("\uFEFF"));
  assert.ok(result.endsWith("\r\n"));
  assert.deepEqual(parse(result, { delimiter: "," }).rows, rows);
  assert.deepEqual(parse(result).headers, headings);
  assert.deepEqual(parse(csv(["One column"], [[""], [""], ["A"]])).rows, [[""], [""], ["A"]]);
});

test("spreadsheet-like expressions export as text while signed numeric values stay numeric", () => {
  const values = ["=2+2", " \t+SUM(1)", "-SUM(1)", "@name", "＝2+2", "-25.00", "+.5", "0", "already 'safe'"];
  const result = parse(csv(["=name"], values.map(value => [value])), { delimiter: "," });
  assert.deepEqual(result.headers, ["'=name"]);
  assert.deepEqual(result.rows.flat(), values.map((value, index) => index < 5 ? "'" + value : value));
});

test("a filtered CSV contains all matching original rows, reconciles refunds and never rounds through Number", () => {
  const headers = ["Order ID", "Date", "Category", "Amount", "Refund", "Source row", "Calculated net sales (INR)"];
  const rows = Array.from({ length: 18 }, (_, n) => [String(n).padStart(3, "0"), "2026-08-01", n === 1 ? "Kitchen" : "Home", "15.20", "-1.50", "", ""]);
  rows[0][3] = "9,000";
  rows[17][3] = "-9007199254740992.09";
  const filtered = create(rows, { orderId: 0, date: 1, amount: 3, refund: 4 }, { groupCol: 2, refundMode: "subtract" }).filter({ category: "Home" });
  const restored = parse(filteredCSV({ headers, rows }, filtered.entries, "INR"), { delimiter: "," });
  assert.deepEqual(restored.headers, ["Source row (2)", ...headers, "Calculated net sales (INR) (2)"]);
  assert.equal(restored.rows.length, 16);
  assert.deepEqual(restored.rows[0], ["3", ...rows[2], "13.70"]);
  assert.deepEqual(restored.rows.at(-1), ["18", ...rows[17], "-9007199254740993.59"]);
  const total = restored.rows.reduce((sum, row) => sum + BigInt(row.at(-1).replace(".", "")), 0n);
  assert.equal(total, filtered.current.net);
  assert.deepEqual(parse(filteredCSV({ headers, rows }, [], "")).rows, []);
});

test("project filenames are safe on Windows and keep descriptive Unicode names", () => {
  assert.equal(fileStem("  日 sales: Q4?  "), "日 sales_ Q4_");
  assert.equal(fileStem("CON"), "_CON");
  assert.equal(fileStem("..."), "dashboard");
  assert.equal(fileStem("report.csv"), "report.csv");
  assert.ok(fileStem("x".repeat(400)).length <= 120);
});
