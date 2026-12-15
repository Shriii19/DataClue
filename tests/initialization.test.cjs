const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

test("the browser entry point includes every script and required startup elements", () => {
  const html = readFileSync(join(__dirname, "..", "index.html"), "utf8");
  const scriptSources = [...html.matchAll(/<script\s+defer\s+src="([^"?]+)(?:\?[^"]*)?"><\/script>/g)]
    .map(match => match[1]);

  assert.deepEqual(scriptSources.at(-1), "app.js");
  for (const source of scriptSources) {
    assert.equal(existsSync(join(__dirname, "..", source)), true, `Missing browser script: ${source}`);
  }

  for (const id of ["status", "preview-head", "preview-body", "row-count", "column-count", "empty-count"]) {
    assert.match(html, new RegExp(`id="${id}"`), `Missing startup element: ${id}`);
  }
});
