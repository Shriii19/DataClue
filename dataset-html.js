(() => {
  "use strict";

  const commonJS = typeof module !== "undefined" && module.exports;
  const charts = commonJS ? require("./sales-charts.js") : globalThis.TallySalesCharts;
  const offline = commonJS ? require("./offline-report.js") : globalThis.TallyOfflineReport;

  function openSummary() {
    const get = id => document.getElementById(id);
    const data = JSON.parse(get("report-data").textContent);
    document.title = data.name + " · DataClue";
    get("source").textContent = data.name;
    get("metric").textContent = data.title;
    const quantity = (count, noun) => count + " " + noun + (count === 1 ? "" : "s");
    const coverage = [quantity(data.includedCount, "included row")];
    if (data.missingCount) coverage.push(quantity(data.missingCount, "missing value"));
    if (data.invalidCount) coverage.push(quantity(data.invalidCount, "nonnumeric value"));
    get("coverage").textContent = coverage.join(" · ");

    const labels = new Map([[null, "—"]]);
    const all = data.rows.map(([label, scaled, formatted]) => {
      const net = scaled === null ? null : BigInt(scaled);
      if (net !== null) labels.set(net, formatted);
      return { label, net };
    });
    const plotted = all.filter(item => item.net !== null);
    const select = get("display");
    select.value = data.type;
    get("pie-choice").disabled = !data.pieAllowed;
    function draw() {
      const table = select.value === "table";
      get("omitted").hidden = table || all.length === plotted.length;
      TallySalesCharts.draw(get("chart"), table ? all : plotted, {
        type: select.value, label: data.groupLabel, metricLabel: data.metricLabel,
        formatMoney: value => labels.get(value),
      });
    }
    select.addEventListener("change", draw);
    draw();
  }

  function build({ name, groupLabel, metricLabel, title = metricLabel + " by " + groupLabel, type, summary, pieAllowed = true }) {
    const { includedCount, missingCount, invalidCount } = summary;
    const data = { name, groupLabel, metricLabel, title, type, pieAllowed, includedCount, missingCount, invalidCount,
      rows: summary.series.map(({ label, net }) => [label, net === null ? null : String(net), summary.format(net)]),
    };
    const json = JSON.stringify(data).replace(/</g, "\\u003c");
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>DataClue dataset summary</title><style>${offline.styles}</style></head>
<body><main><header><p class="brand">DataClue</p><h1 id="source"></h1><p id="coverage"></p></header>
<noscript>Enable JavaScript to view this offline summary.</noscript>
<section><h2 id="metric"></h2><label>Display <select id="display"><option value="bar">Bar chart</option><option id="pie-choice" value="pie">Pie chart</option><option value="table">Table</option></select></label>
<p id="omitted" hidden>Some groups have no numeric result. Select Table to see all groups.</p>
<div id="chart"></div></section></main>
<script type="application/json" id="report-data">${json}</script><script>${charts.standaloneSource()}
(${openSummary.toString()})();</script></body></html>`;
  }
  if (commonJS) module.exports = { build };
  else globalThis.TallyDatasetHTML = { build };
})();
