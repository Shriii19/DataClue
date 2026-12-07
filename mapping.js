(function () {
  "use strict";

  const commonJS = typeof module !== "undefined" && module.exports;
  const { headerCurrency } = commonJS ? require("./analytics.js") : globalThis.TallyAnalytics;
  const fields = [
    { key: "orderId", label: "Order ID", aliases: ["order id", "order number", "order no", "invoice id", "invoice number"] },
    { key: "date", label: "Sale date", aliases: ["date", "sale date", "sales date", "order date", "transaction date", "invoice date"] },
    { key: "amount", label: "Sales amount", aliases: ["sales", "amount", "sales amount", "sale amount", "net sales", "net amount", "line total", "order total", "total sales", "sales revenue", "revenue"] },
    { key: "product", label: "Product", aliases: ["product", "product name", "item", "item name", "item description"] },
    { key: "refund", label: "Refund amount", aliases: ["refund", "refunds", "refund amount", "refunded amount", "refund total"] },
  ];
  const aliases = new Map(fields.flatMap(field => field.aliases.map(alias => [alias, field.key])));

  function suggest(headers) {
    const mapping = Object.fromEntries(fields.map(field => [field.key, null]));
    const counts = new Map();
    headers.forEach((header, index) => {
      const name = header.replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
        .toLowerCase().replace(/#/g, " number ").replace(/[^a-z0-9]+/g, " ").trim();
      let key = aliases.get(name);
      if (!key) {
        const currency = headerCurrency(header).toLowerCase();
        const words = name.split(" ");
        const at = words.indexOf(currency);
        if (currency && at !== -1) {
          words.splice(at, 1);
          const field = aliases.get(words.join(" "));
          if (field === "amount" || field === "refund") key = field;
        }
      }
      if (!key) return;
      counts.set(key, (counts.get(key) || 0) + 1);
      mapping[key] = counts.get(key) === 1 ? index : null;
    });
    return mapping;
  }

  function excerpt(text) {
    return text.length > 80 ? text.slice(0, 79) + "…" : text;
  }

  function mount(container, headers, rows, onChange, initialMapping) {
    const doc = container.ownerDocument;
    const mapping = initialMapping ? { ...initialMapping } : suggest(headers);
    const wide = headers.length > 250;
    const controls = [];
    const samples = new Map();
    const group = doc.createDocumentFragment();
    let locked = false;

    function describe(index) {
      if (index === null) return wide ? "Enter a column number from 1 to " + headers.length + ", or leave blank." : "";
      if (!samples.has(index)) {
        const first = rows.find(row => row[index]?.trim());
        samples.set(index, first ? "Sample: " + excerpt(first[index]) : "No nonblank values");
      }
      return "Column " + (index + 1) + (wide ? " · " + excerpt(headers[index]) : "") + " · " + samples.get(index);
    }

    function refresh() {
      const assigned = new Set(Object.values(mapping));
      for (const { key, input, example } of controls) {
        const index = mapping[key];
        input.disabled = locked;
        input.value = index === null ? "" : String(wide ? index + 1 : index);
        if (!wide) {
          for (let i = 0; i < headers.length; i++) {
            input.options[i + 1].disabled = i !== index && assigned.has(i);
          }
        }
        example.textContent = describe(index);
      }
    }

    for (const { key, label } of fields) {
      const wrapper = doc.createElement("div");
      wrapper.className = "map-field";
      const caption = doc.createElement("label");
      caption.className = "input-label";
      caption.textContent = label;
      const input = doc.createElement(wide ? "input" : "select");
      input.id = "map-" + key;
      input.className = "select";
      caption.htmlFor = input.id;
      const example = doc.createElement("p");
      example.className = "map-example";
      example.id = input.id + "-example";
      input.setAttribute("aria-describedby", example.id);

      if (wide) {
        input.type = "text";
        input.inputMode = "numeric";
        input.placeholder = "Column number";
        example.setAttribute("aria-live", "polite");
      } else {
        const skip = doc.createElement("option");
        skip.value = "";
        skip.textContent = "Leave unmapped";
        input.append(skip);
        headers.forEach((header, i) => {
          const option = doc.createElement("option");
          option.value = String(i);
          option.textContent = (i + 1) + " · " + excerpt(header);
          input.append(option);
        });
      }

      input.addEventListener("change", () => {
        if (locked) return;
        const value = input.value.trim();
        const index = value === "" ? null : Number(value) - (wide ? 1 : 0);
        const conflict = fields.find(field => field.key !== key && mapping[field.key] === index);
        if (index !== null && (!/^\d+$/.test(value) || !Number.isSafeInteger(index) || index < 0 || index >= headers.length || conflict)) {
          refresh();
          const reason = conflict ? "That column is already assigned to " + conflict.label + "." : "Choose a column from 1 to " + headers.length + ".";
          example.textContent = reason + " " + describe(mapping[key]);
          return;
        }
        if (index === mapping[key]) return;
        mapping[key] = index;
        refresh();
        onChange?.({ ...mapping });
      });
      wrapper.append(caption, input, example);
      group.append(wrapper);
      controls.push({ key, input, example });
    }
    container.replaceChildren(group);
    refresh();
    return {
      read: () => ({ ...mapping }),
      setLocked(value) { locked = Boolean(value); refresh(); },
    };
  }

  const api = { suggest, mount };
  if (commonJS) module.exports = api;
  else globalThis.TallyMapping = api;
})();
