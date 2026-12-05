(() => {
  "use strict";

  const commonJS = typeof module !== "undefined" && module.exports;
  const analytics = commonJS ? require("./analytics.js") : globalThis.TallyAnalytics;

  function create(rows, mapping, { groupCol, dateOrder, refundMode } = {}) {
    const options = { period: "all", groupCol, dateOrder, refundMode };
    const source = analytics.build(rows, mapping, options);
    const dimensions = { hasOrderId: Number.isInteger(mapping.orderId), hasGroup: Number.isInteger(groupCol) };
    const categoryKeys = new Set();
    if (dimensions.hasGroup) {
      for (const entry of source.entries) categoryKeys.add(entry.group);
    }

    // An actual category named "(Blank)" must remain distinguishable from a missing cell.
    let blankLabel = "(Blank)";
    while (categoryKeys.has(blankLabel)) blankLabel += " (missing)";
    const categories = Array.from(categoryKeys, key => ({ key, label: key ?? blankLabel }));
    categories.sort((a, b) => a.label.localeCompare(b.label));

    function filter({ start, end, category, requireDate = false } = {}) {
      const entries = [];
      let excludedCount = 0;
      let undatedCount = 0;
      const datedOnly = Boolean(start || end || requireDate);
      for (const entry of source.entries) {
        if (category !== undefined && entry.group !== category) continue;
        if (datedOnly && !entry.date) continue;
        if ((start && analytics.compareDates(entry.date, start) < 0) || (end && analytics.compareDates(entry.date, end) > 0)) continue;
        if (entry.period === "excluded") {
          excludedCount++;
          continue;
        }
        if (!entry.date) undatedCount++;
        entries.push(entry);
      }

      const report = entries.length === source.current.rowCount ? source : analytics.summarizeEntries(entries, dimensions);
      const groups = report.groups.map(({ key, net, count }) => ({ key, label: key ?? blankLabel, net, count }));
      const timeline = report.timeline.map(({ date, net }) => ({ key: date, label: date, net }));

      function drill(kind, key) {
        if (kind === "date") return entries.filter(entry => entry.date === key);
        if (kind === "group") return entries.filter(entry => entry.group === key);
        return entries;
      }

      return {
        current: report.current, groups, timeline, entries, excludedCount, undatedCount, drill,
      };
    }

    return { start: source.range.start, end: source.range.end, categories, filter };
  }

  const api = { create };
  if (commonJS) module.exports = api;
  else globalThis.TallyDashboardData = api;
})();
