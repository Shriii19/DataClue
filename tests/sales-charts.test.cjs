const test = require("node:test");
const assert = require("node:assert/strict");
const { draw } = require("../sales-charts.js");

// A small recording DOM lets these tests inspect the amounts and coordinates
// that the renderer actually writes, without a browser dependency.
function fixture() {
  const doc = {
    createElement(tag) {
      return {
        tag, ownerDocument: doc, children: [], style: {}, attributes: {}, events: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        append(...children) { this.children.push(...children); },
        replaceChildren(...children) { this.children = children; },
        addEventListener(name, handler) { this.events[name] = handler; },
      };
    },
    createElementNS(namespace, tag) { return this.createElement(tag); },
  };
  return doc.createElement("div");
}

function render(type, series, onSelect) {
  const container = fixture();
  draw(container, series, { type, label: "Group", metricLabel: "Net sales", formatMoney: cents => cents.toString(), onSelect });
  return container;
}

function find(root, predicate) {
  return [...(predicate(root) ? [root] : []), ...root.children.flatMap(child => find(child, predicate))];
}
const byClass = (root, name) => find(root, node => node.className?.split(" ").includes(name));
const data = (net, i) => ({ key: i, label: "Group " + i, net });

test("bars use a common signed zero baseline even beyond Number precision", () => {
  const unit = 10n ** 320n;
  const chart = render("bar", [data(-unit, 0), data(0n, 1), data(3n * unit, 2)]);
  assert.deepEqual(byClass(chart, "sc-bar").map(el => [el.style.left, el.style.width]), [
    ["25%", "75%"], ["25%", "0%"], ["0%", "25%"],
  ]);
  assert.deepEqual(byClass(chart, "sc-baseline").map(el => el.style.left), ["25%", "25%", "25%"]);
  assert.equal(byClass(chart, "sc-amount")[0].textContent, (3n * unit).toString());
});

test("a trend uses calendar spacing and breaks across unobserved dates", () => {
  const dates = ["2026-01-01", "2026-01-02", "2026-01-05"];
  const chart = render("line", dates.map((label, i) => ({ key: label, label, net: BigInt(i - 1) })));
  assert.equal(find(chart, el => el.tag === "path")[0].attributes.d, "M0 100 L25 50 M100 0");
  assert.ok(byClass(chart, "sc-note").some(el => el.textContent.includes("Gaps")));
  assert.equal(byClass(render("line", [data(0n, 1)]), "sc-point")[0].style.top, "50%");
});

test("pies retain zero and tiny positive slices in the legend and explain invalid shares", () => {
  const chart = render("pie", [data(0n, 0), data(1n, 1), data(100000000000n, 2)]);
  assert.deepEqual(byClass(chart, "sc-legend-value").map(el => el.textContent), [
    "0% · 0", "<0.1% · 1", ">99.9% · 100000000000",
  ]);
  for (const series of [[data(0n, 0)], [data(-1n, 0)], Array.from({ length: 7 }, (_, i) => data(BigInt(i), i))]) {
    const fallback = render("pie", series);
    assert.equal(byClass(fallback, "sc-disk").length, 0);
    assert.equal(byClass(fallback, "sc-table").length, 1);
  }
});

test("the full table paginates all values and sends original drill-down keys", () => {
  let selected;
  const series = Array.from({ length: 16 }, (_, i) => data(BigInt(i), i === 15 ? null : String(i)));
  const chart = render("bar", series, key => { selected = key; });
  assert.equal(byClass(chart, "sc-bar").length, 10);
  const table = byClass(chart, "sc-table")[0];
  const button = find(table, el => el.attributes["aria-label"] === "Next chart values")[0];
  assert.equal(byClass(table, "sc-link").length, 12);
  button.events.click();
  assert.equal(byClass(table, "sc-link").length, 4);
  byClass(table, "sc-link")[3].events.click();
  assert.equal(selected, null);
  assert.equal(button.disabled, true);
});
