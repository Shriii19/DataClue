const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../csv.js");
const cleaning = require("../cleaning.js");
const analytics = require("../analytics.js");
const projects = require("../projects.js");
const { columnMatches, settings, cleaningRules, coverage, review, create } = require("../refresh.js");

function saved() {
  const source = { name: "first.csv", text: "Date,Product,Sales USD,Refund USD\n2026/2/08,Tea,40,4\n2026-02-12,Mug,20,2" };
  const dataset = { ...parse(source.text), source, name: source.name };
  const mapping = { date: 0, product: 1, amount: 2, refund: 3, orderId: null };
  const changes = cleaning.inspect(dataset.rows, mapping).changes;
  dataset.rows = cleaning.apply(dataset.rows, changes);
  return {
    name: "Weekly sales", changes,
    context: { dataset, mapping, groupCol: 1, dateOrder: "auto", refundMode: "subtract", period: "7",
      range: { start: "2026-02-06", end: "2026-02-12" } },
    dashboard: { start: "2026-02-06", end: "2026-02-12", requireDate: false, category: "Tea",
      panels: { kpis: true, trend: false, breakdown: true, records: true }, trendType: "table", breakdownType: "pie" },
  };
}

const source = { name: "next.tsv", text: "Sales USD\tProduct\tRefund USD\tDate\n15\tTea\t2\t2026-02-10\n13\tPen\t1\t2026/2/15" };

function setup(snapshot, replacement = source) {
  const parsed = parse(replacement.text);
  const columns = columnMatches(snapshot.context, parsed.headers);
  const config = settings(snapshot.context, columns, parsed.headers);
  const prior = coverage(snapshot.context.dataset.rows, snapshot.context.mapping.date, snapshot.context.dateOrder);
  return { parsed, columns, config, prior };
}

test("repeat import follows unique reordered headers and keeps only replacement records, original units, and chart choices", () => {
  const old = saved();
  const { parsed, columns, config, prior } = setup(old);
  assert.deepEqual(config.mapping, { date: 3, product: 1, amount: 0, refund: 2, orderId: null });
  assert.equal(config.groupCol, 1);
  assert.equal(columns.find(x => x.index === 1).roles.length, 2);
  const rules = cleaningRules(old, parsed, config);
  assert.equal(rules.length, 1);
  assert.deepEqual(rules[0].edits, [{ row: 1, col: 3, before: "2026/2/15", after: "2026-02-15", reason: "Use YYYY-MM-DD" }]);
  const result = review(old, parsed, source, config, rules[0].edits, prior);
  assert.equal(result.missingCategory, false);
  assert.match(result.notes.join(" "), /overlap from 2026-02-10 through 2026-02-12/);
  const next = projects.decode(projects.encode(result.project));
  assert.equal(next.name, old.name);
  assert.deepEqual(next.dashboard, { ...old.dashboard, start: "2026-02-09", end: "2026-02-15" });
  assert.equal(next.source.text, source.text);
  const raw = parse(next.source.text).rows;
  assert.equal(raw[1][3], "2026/2/15");
  const report = analytics.build(cleaning.apply(raw, next.changes), next.mapping, next);
  assert.equal(report.current.net, 2500n);
  assert.equal(report.current.rowCount, 2);
  assert.equal(old.context.dataset.name, "first.csv");
  assert.deepEqual(review(old, parsed, source, config, [], prior).project.changes, []);
});

test("renamed, duplicate and generated headers require explicit, distinct remaps", () => {
  const { context } = saved();
  for (const headers of [["Date", "Product", "Revenue USD", "Refund USD"], ["Date", "Product", "Sales USD", "Sales USD", "Refund USD"]]) {
    const columns = columnMatches(context, headers);
    const amount = columns.find(col => col.roles.includes("amount"));
    assert.equal(amount.next, null);
    assert.throws(() => settings(context, columns, headers), /Choose a replacement/);
    amount.next = 1;
    assert.throws(() => settings(context, columns, headers), /different new column/);
    amount.next = 2;
    assert.equal(settings(context, columns, headers).mapping.amount, 2);
  }
  context.dataset.headers[1] = "Column 2";
  assert.equal(columnMatches(context, context.dataset.headers).find(c => c.index === 1).next, null);
  context.dataset.headers[1] = "Date";
  assert.equal(columnMatches(context, ["Date", "Sales USD", "Refund USD"]).find(c => c.index === 0).next, null);
  const alternate = saved().context;
  alternate.groupCol = alternate.dataset.headers.push("Category") - 1;
  const headers = alternate.dataset.headers.slice(0, -1);
  const remapped = columnMatches(alternate, headers);
  remapped.find(c => c.index === alternate.groupCol).next = 1;
  assert.equal(settings(alternate, remapped, headers).groupCol, 1);
});

test("incompatible currencies block refund subtraction and changes to the original measure", () => {
  const { context } = saved();
  const headers = ["Date", "Product", "Sales EUR", "Refund USD"];
  const columns = columnMatches(context, headers);
  columns.find(col => col.roles.includes("amount")).next = 2;
  assert.throws(() => settings(context, columns, headers), /same currency/);
  context.dataset.headers[2] = "Sales";
  assert.throws(() => settings(context, columns, headers), /different currencies/);
  context.dataset.headers[2] = "Sales USD";
  context.dataset.headers[3] = "Refund";
  assert.throws(() => settings(context, columns, ["Date", "Product", "Sales", "Refund EUR"]), /different currencies/);
});

test("confirmed units survive unlabeled weekly exports, reopening, and a later remap", () => {
  const first = saved();
  const second = { name: "week2.csv", text: "Returned,Date,Revenue,Product\n-2,2026-02-15,10,Tea" };
  const parsed = parse(second.text);
  const columns = columnMatches(first.context, parsed.headers);
  columns.find(col => col.roles.includes("amount")).next = 2;
  columns.find(col => col.roles.includes("refund")).next = 0;
  const config = settings(first.context, columns, parsed.headers);
  const reviewed = review(first, parsed, second, config, [], coverage(first.context.dataset.rows, 0, "auto"));
  assert.equal(reviewed.notes.filter(note => note.includes("Confirm the values are in USD")).length, 2);
  const next = projects.decode(projects.encode(reviewed.project));
  const dataset = { ...parse(next.source.text), currencyByColumn: next.currencyByColumn };
  const context = { ...next, dataset };
  assert.equal(analytics.columnCurrency(dataset, next.mapping.amount), "USD");
  assert.equal(analytics.columnCurrency(dataset, next.mapping.refund), "USD");
  assert.equal(analytics.columnCurrency(dataset, next.mapping.product), "");
  const result = analytics.build(dataset.rows, next.mapping, next);
  assert.equal(result.current.net, 800n);

  const third = ["Date", "Revenue", "Product", "Returned"];
  const matches = columnMatches(context, third);
  assert.deepEqual(settings(context, matches, third).currencyByColumn, { 1: "USD", 3: "USD" });
  assert.throws(() => settings(context, matches, ["Date", "Revenue EUR", "Product", "Returned"]), /Sales amount was in USD/);
  assert.throws(() => settings(context, matches, ["Date", "Revenue", "Product", "Returned EUR"]), /Refund was in USD/);
  assert.equal(settings(context, matches, ["Date", "Revenue USD", "Product", "Returned USD"]).currencyByColumn, undefined);

  const corrupted = JSON.parse(projects.encode(reviewed.project));
  corrupted.project.currencyByColumn[0] = "EUR";
  assert.throws(() => projects.decode(JSON.stringify(corrupted)), /different currencies/);
  corrupted.project.currencyByColumn[0] = "???";
  assert.throws(() => projects.decode(JSON.stringify(corrupted)), /currency code/);
});

test("custom, cleared, rolling and undated filters retain their intent and flag absent categories", () => {
  const old = saved();
  const { parsed, config, prior } = setup(old);
  old.dashboard.start = "2026-02-13";
  old.dashboard.end = "";
  const custom = review(old, parsed, source, config, [], prior);
  assert.deepEqual(custom.project.dashboard, old.dashboard);
  assert.match(custom.notes.join(" "), /date filter stays/);
  old.dashboard.start = "";
  assert.deepEqual(review(old, parsed, source, config, [], prior).project.dashboard, old.dashboard);
  old.dashboard.category = null;
  const undated = { name: "undated.csv", text: "Date,Product,Sales USD,Refund USD\n,Desk,15,0" };
  const alt = setup(old, undated);
  const next = review(old, alt.parsed, undated, alt.config, [], prior, true);
  assert.equal(next.missingCategory, true);
  assert.equal(Object.hasOwn(next.project.dashboard, "category"), false);
  assert.equal(next.project.dashboard.requireDate, true);
  assert.equal(next.notes.some(note => note.includes("overlap")), false);
});

test("a rule kept through a clean file survives a project round-trip and matches a later file by role", () => {
  const first = saved();
  const cleanFile = { ...source, text: source.text.replace("2026/2/15", "2026-02-15") };
  const clean = setup(first, cleanFile);
  const groups = cleaningRules(first, clean.parsed, clean.config);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].edits, []);
  const next = review(first, clean.parsed, cleanFile, clean.config, [], clean.prior).project;
  next.cleaningRules = groups.map(group => group.rule);
  const project = projects.decode(projects.encode(next));
  assert.deepEqual(project.cleaningRules, [{ role: "date", reason: "Use YYYY-MM-DD" }]);
  const second = { name: project.name, changes: [], dashboard: project.dashboard,
    context: { ...project, dataset: { ...clean.parsed, cleaningRules: project.cleaningRules, ruleMapping: project.mapping } } };
  const later = setup(second);
  const rules = cleaningRules(second, later.parsed, later.config);
  assert.equal(rules[0].edits[0].before, "2026/2/15");
  second.context.dataset.cleaningRules = [];
  assert.deepEqual(cleaningRules(second, later.parsed, later.config), []);
  for (const rule of [{ role: "orderId", reason: "Trim surrounding whitespace" }, { role: "amount", reason: "Use YYYY-MM-DD" }]) {
    assert.throws(() => projects.encode({ ...next, cleaningRules: [rule] }), /does not match/);
  }
  assert.throws(() => projects.encode({ ...next, cleaningRules: [groups[0].rule, groups[0].rule] }), /duplicate/);
});

test("pending reads, rejected files, duplicate confirms and cancellation cannot apply a stale import", async t => {
  // Exercise the actual file-change and button listeners, with only their DOM methods stubbed.
  function control() {
    const events = new Map();
    return { hidden: false, disabled: false, checked: false, children: [], value: "",
      addEventListener(event, handler) { events.set(event, handler); },
      fire(event, target = this) { return events.get(event)?.({ target }); },
      append(...nodes) { this.children.push(...nodes); }, add(node) { this.append(node); },
      replaceChildren(...nodes) { this.children = nodes; }, focus() {}, querySelector() { return null; },
      contains() { return false; }, closest() { return null; } };
  }
  const elements = new Map();
  const el = id => { if (!elements.has(id)) elements.set(id, control()); return elements.get(id); };
  const originalDocument = globalThis.document, originalOption = globalThis.Option;
  t.after(() => {
    if (originalDocument) globalThis.document = originalDocument; else delete globalThis.document;
    if (originalOption) globalThis.Option = originalOption; else delete globalThis.Option;
  });
  globalThis.document = { getElementById: el, createElement: control };
  globalThis.Option = class { constructor(text, value) { this.text = text; this.value = value; } };
  const old = saved(), applied = [];
  let read, failCommit = false;
  create({ snapshot: () => ({ ...old, dashboard: structuredClone(old.dashboard) }), readFile: () => new Promise(resolve => { read = resolve; }),
    apply: project => { if (failCommit) throw Error("Unable to restore report"); applied.push(project); } });
  const nextFile = () => {
    el("refresh-file").files = [{ name: source.name }];
    return el("refresh-file").fire("change");
  };
  const open = async replacement => { const loading = nextFile(); read(replacement); await loading; };
  const loading = nextFile();
  const early = read;
  await open(source);
  early({ name: "older.csv", text: "bad" });
  await loading;
  assert.equal(el("refresh-review").hidden, false);
  el("cancel-refresh").fire("click");
  el("confirm-refresh").fire("click");
  assert.equal(applied.length, 0);
  await open({ name: "bad.csv", text: '"unclosed' });
  assert.match(el("refresh-message").textContent, /current dashboard is still open/);
  const interrupted = nextFile();
  el("dashboard-view").fire("input");
  read(source);
  await interrupted;
  assert.equal(el("refresh-review").hidden, true);
  await open(source);
  old.name += " edited";
  el("confirm-refresh").fire("click");
  assert.equal(applied.length, 0);
  old.dashboard.category = "Absent";
  await open(source);
  assert.equal(el("confirm-refresh").disabled, true);
  const consent = el("refresh-cleaning").children.at(-1).children[0];
  consent.checked = true;
  consent.fire("change");
  failCommit = true;
  el("confirm-refresh").fire("click");
  assert.match(el("refresh-message").textContent, /Unable to restore/);
  assert.equal(el("refresh-review").hidden, false);
  failCommit = false;
  el("confirm-refresh").fire("click");
  el("confirm-refresh").fire("click");
  assert.equal(applied.length, 1);
  assert.deepEqual(applied[0].changes, []);
  assert.deepEqual(applied[0].cleaningRules, []);
});
