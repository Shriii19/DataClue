(function salesCharts() {
  "use strict";

  const colors = ["#145d50", "#cc7943", "#427a98", "#a0b269", "#8d7297", "#c7a34a"];
  const tablePageSize = 12;
  const maxDates = 62;
  const number = new Intl.NumberFormat();

  // Convert only the pixel ratio to a Number. Totals and labels retain all cents.
  function fraction(part, whole) {
    return whole === 0n ? 0 : Number(part * 1_000_000n / whole) / 1_000_000;
  }

  function domain(series) {
    let low = 0n;
    let high = 0n;
    for (const { net } of series) {
      if (net < low) low = net;
      if (net > high) high = net;
    }
    return { low, high };
  }

  function draw(container, series, { type, label, metricLabel, formatMoney, onSelect }) {
    const doc = container.ownerDocument;
    const node = (tag, className, value) => {
      const el = doc.createElement(tag);
      if (className) el.className = className;
      if (value !== undefined) el.textContent = value;
      return el;
    };
    function action(text, className, fn) {
      const el = node("button", className, text);
      el.type = "button";
      el.addEventListener("click", fn);
      return el;
    }
    function labelFor(item) {
      return onSelect
        ? action(item.label, "sc-link", () => onSelect(item.key))
        : node("span", "sc-key", item.label);
    }
    const root = node("div", "sales-chart");
    container.replaceChildren(root);
    if (!series.length) {
      root.append(node("p", "sc-note", "No values to display for this selection."));
      return;
    }

    function table() {
      const region = node("div", "sc-table");
      const grid = node("table");
      grid.append(node("caption", "visually-hidden", label + " by " + metricLabel));
      const head = node("thead");
      const header = node("tr");
      for (const name of [label, metricLabel]) {
        const th = node("th", "", name);
        th.scope = "col";
        header.append(th);
      }
      head.append(header);
      const body = node("tbody");
      grid.append(head, body);
      region.append(grid);
      let page = 0;
      const pageCount = Math.ceil(series.length / tablePageSize);
      const range = node("span", "sc-note");
      range.setAttribute("aria-live", "polite");
      const back = action("Previous", "btn btn-secondary", () => { page--; renderPage(); });
      const next = action("Next", "btn btn-secondary", () => { page++; renderPage(); });
      back.setAttribute("aria-label", "Previous chart values");
      next.setAttribute("aria-label", "Next chart values");
      if (pageCount > 1) {
        const navigation = node("div", "sc-pager");
        navigation.append(range, back, next);
        region.append(navigation);
      }
      function renderPage() {
        const start = page * tablePageSize;
        const end = Math.min(start + tablePageSize, series.length);
        body.replaceChildren();
        for (const item of series.slice(start, end)) {
          const row = node("tr");
          const dimension = node("th");
          dimension.scope = "row";
          dimension.append(labelFor(item));
          row.append(dimension, node("td", "", formatMoney(item.net)));
          body.append(row);
        }
        range.textContent = number.format(start + 1) + "–" + number.format(end) + " of " + number.format(series.length);
        back.disabled = page === 0;
        next.disabled = page === pageCount - 1;
      }
      renderPage();
      return region;
    }

    function tableInstead(reason) {
      if (reason) root.append(node("p", "sc-note", reason));
      root.append(table());
    }

    function bars() {
      const sorted = [...series].sort((a, b) => a.net === b.net ? 0 : a.net > b.net ? -1 : 1);
      const shown = sorted.slice(0, 10);
      if (shown.length < series.length) {
        root.append(node("p", "sc-note", "Showing the 10 highest of " + number.format(series.length) + " by " + metricLabel.toLowerCase() + "."));
      }
      const { low, high } = domain(shown);
      const span = high - low;
      const zero = fraction(-low, span) * 100;
      for (const item of shown) {
        const row = node("div", "sc-bar-row");
        const caption = node("div", "sc-bar-caption");
        caption.append(labelFor(item), node("strong", "sc-amount", formatMoney(item.net)));
        const track = node("div", "sc-track");
        track.setAttribute("aria-hidden", "true");
        const position = fraction(item.net - low, span) * 100;
        const bar = node("span", item.net < 0n ? "sc-bar sc-negative" : "sc-bar");
        bar.style.left = Math.min(position, zero) + "%";
        bar.style.width = Math.abs(position - zero) + "%";
        const baseline = node("span", "sc-baseline");
        baseline.style.left = zero + "%";
        track.append(bar, baseline);
        row.append(caption, track);
        root.append(row);
      }
    }

    function line() {
      if (series.length > maxDates) {
        tableInstead("Showing exact daily totals for all " + number.format(series.length) + " dates in a table.");
        return false;
      }
      const { low, high } = domain(series);
      const span = high - low;
      const y = value => span ? fraction(high - value, span) * 100 : 50;
      const dates = series.map(item => Date.parse(item.label + "T00:00:00Z") / 86_400_000);
      const byDate = dates.every((day, i) => Number.isFinite(day) && (i === 0 || day > dates[i - 1]));
      const x = i => {
        if (series.length === 1) return 50;
        if (byDate) return 100 * (dates[i] - dates[0]) / (dates[dates.length - 1] - dates[0]);
        return 100 * i / (series.length - 1);
      };
      const chart = node("div", "sc-line");
      const axis = node("div", "sc-y-axis");
      const plot = node("div", "sc-plot");
      const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 100 100");
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      const ticks = [0n, high, low];
      if (low === 0n || high === 0n) ticks.push((low + high) / 2n);
      const drawn = [];
      for (const tick of ticks) {
        const position = y(tick);
        if (drawn.some(other => Math.abs(other - position) < 13)) continue;
        drawn.push(position);
        const text = node("span", "", formatMoney(tick));
        text.style.top = position + "%";
        text.title = text.textContent;
        const gridline = node("span", tick === 0n ? "sc-grid sc-zero" : "sc-grid");
        gridline.style.top = position + "%";
        axis.append(text);
        plot.append(gridline);
      }
      const commands = [];
      let hasGap = false;
      plot.append(svg);
      for (let i = 0; i < series.length; i++) {
        const item = series[i];
        const gap = i > 0 && byDate && dates[i] - dates[i - 1] > 1;
        hasGap ||= gap;
        const left = x(i);
        const top = y(item.net);
        commands.push((i === 0 || gap ? "M" : "L") + left + " " + top);
        const point = onSelect ? action("", "sc-point", () => onSelect(item.key)) : node("span", "sc-point");
        point.style.left = left + "%";
        point.style.top = top + "%";
        point.title = item.label + " · " + formatMoney(item.net);
        if (onSelect) point.setAttribute("aria-label", point.title);
        plot.append(point);
      }
      const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", commands.join(" "));
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "#076657");
      path.setAttribute("stroke-width", "2.5");
      path.setAttribute("vector-effect", "non-scaling-stroke");
      svg.append(path);
      const xLabels = node("div", "sc-x-axis");
      xLabels.append(node("span", "", series[0].label));
      if (series.length > 1) xLabels.append(node("span", "", series[series.length - 1].label));
      chart.append(axis, plot, xLabels);
      root.append(chart);
      if (hasGap) root.append(node("p", "sc-note", "Gaps mark dates with no included rows."));
      return true;
    }

    function pie() {
      if (series.length > 6 || series.some(item => item.net < 0n)) {
        tableInstead("Pie charts show up to six nonnegative totals. All values are shown below.");
        return false;
      }
      const total = series.reduce((sum, item) => sum + item.net, 0n);
      if (total === 0n) {
        tableInstead("The total is zero, so percentage shares are unavailable.");
        return false;
      }
      const chart = node("div", "sc-pie");
      const disk = node("div", "sc-disk");
      disk.setAttribute("aria-hidden", "true");
      const legend = node("ul", "sc-legend");
      let sum = 0n;
      const stops = series.map((item, i) => {
        const start = 100 * fraction(sum, total);
        sum += item.net;
        const end = 100 * fraction(sum, total);
        const row = node("li");
        const dot = node("span", "sc-dot");
        dot.style.backgroundColor = colors[i];
        const decimal = Number((item.net * 1000n + total / 2n) / total) / 10;
        let share = decimal.toLocaleString() + "%";
        if (decimal === 0 && item.net > 0n) share = "<0.1%";
        if (decimal === 100 && item.net < total) share = ">99.9%";
        row.append(dot, labelFor(item), node("span", "sc-legend-value", share + " · " + formatMoney(item.net)));
        legend.append(row);
        return colors[i] + " " + start + "% " + end + "%";
      });
      // CSS gradients require two stops, even when one group owns the whole pie.
      disk.style.background = series.length === 1 ? colors[0] : "conic-gradient(" + stops.join(",") + ")";
      chart.append(disk, legend);
      root.append(chart);
      return true;
    }

    if (type === "table") return tableInstead();
    if (type === "line" && !line()) return;
    if (type === "pie" && !pie()) return;
    if (type === "bar") bars();
    const details = node("details", "sc-details");
    details.append(node("summary", "", "View all " + number.format(series.length) + (series.length === 1 ? " value" : " values")), table());
    root.append(details);
  }

  // Embed this same renderer in a downloaded HTML report that opens from disk.
  const api = { draw, standaloneSource: () => "(" + salesCharts.toString() + ")();" };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.TallySalesCharts = api;
})();
