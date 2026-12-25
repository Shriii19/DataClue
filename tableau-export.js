(() => {
  "use strict";

  const encode = new TextEncoder();
  const { decimal } = typeof module !== "undefined" && module.exports ? require("./downloads.js") : globalThis.TallyDownloads;
  const dataSource = "textscan.dataclue";
  const fields = [
    ["SourceRow", "integer"], ["SaleDate", "date"], ["SalesGroup", "string"],
    ["OrderID", "string"], ["NetSales", "real"],
  ];

  function xmlAttr(value) {
    // XML 1.0 excludes some characters that a CSV may legitimately contain.
    return String(value).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "\uFFFD")
      .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;").replaceAll("'", "&apos;")
      // Literal whitespace in XML attributes is normalized to spaces by readers.
      .replaceAll("\t", "&#9;").replaceAll("\n", "&#10;").replaceAll("\r", "&#13;");
  }

  function csvText(value) {
    return value == null ? "" : '"' + String(value).replaceAll('"', '""') + '"';
  }

  function dataCsv(rows) {
    const lines = [fields.map(([name]) => name).join(",")];
    for (const { index, date, group, orderId, net } of rows) {
      lines.push([index + 1, date || "", csvText(group), csvText(orderId), decimal(net)].join(","));
    }
    return lines.join("\r\n") + "\r\n";
  }

  function workbook(filename, currency, groupLabel) {
    const sourceCaption = xmlAttr(filename || "Sales");
    const groupCaption = xmlAttr(groupLabel ? "Group by " + groupLabel : "Group");
    const netCaption = xmlAttr(currency ? "Net sales (" + currency + ")" : "Net sales");
    const groupColumn = `<column caption="${groupCaption}" name="[SalesGroup]" datatype="string" role="dimension" type="nominal"/>`;
    const netColumn = `<column caption="${netCaption}" name="[NetSales]" datatype="real" role="measure" type="quantitative" default-format="n2"/>`;
    const sourceRef = `<datasources><datasource caption="${sourceCaption}" name="${dataSource}"/></datasources>`;
    const physicalFields = fields.map(([name, type], i) => `<column name="${name}" datatype="${type}" ordinal="${i}"/>`).join("\n");
    const relation = `<relation connection="textscan.sales" name="sales.csv" table="[sales#csv]" type="table">
      <columns character-set="UTF-8" header="yes" locale="en_US" separator="," text-qualifier="&quot;">${physicalFields}</columns>
    </relation>`;
    const remoteTypes = { integer: 20, date: 7, string: 129, real: 5 };
    const metadata = fields.map(([name, type], i) => `<metadata-record class="column">
      <remote-name>${name}</remote-name><remote-type>${remoteTypes[type]}</remote-type>
      <local-name>[${name}]</local-name><parent-name>[sales.csv]</parent-name>
      <ordinal>${i}</ordinal><local-type>${type}</local-type><object-id>[SalesRows]</object-id>
    </metadata-record>`).join("\n");
    const amount = `[${dataSource}].[sum:NetSales:qk]`;
    const group = `[${dataSource}].[none:SalesGroup:nk]`;
    function worksheet(byGroup) {
      const groupInstance = '<column-instance column="[SalesGroup]" derivation="None" name="[none:SalesGroup:nk]" pivot="key" type="nominal"/>';
      return `<worksheet name="${byGroup ? "Sales by group" : "Total net sales"}">
        <table>
          <view>
            ${sourceRef}
            <datasource-dependencies datasource="${dataSource}">
              ${byGroup ? groupColumn : ""}
              ${netColumn}
              ${byGroup ? groupInstance : ""}
              <column-instance column="[NetSales]" derivation="Sum" name="[sum:NetSales:qk]" pivot="key" type="quantitative"/>
            </datasource-dependencies>
            ${byGroup ? '<computed-sort column="' + group + '" direction="DESC" using="' + amount + '"/>' : ""}
            <aggregation value="true"/>
          </view>
          <style/>
          <panes><pane>
            <view><breakdown value="auto"/></view>
            <mark class="${byGroup ? "Bar" : "Text"}"/>
            <encodings><text column="${amount}"/></encodings>
          </pane></panes>
          <rows>${byGroup ? group : ""}</rows>
          <cols>${byGroup ? amount : ""}</cols>
        </table>
        <simple-id uuid="{6fd5ed43-3f68-43c8-9a0b-60000000000${byGroup ? 2 : 1}}"/>
      </worksheet>`;
    }
    return `<?xml version="1.0" encoding="utf-8"?>
<workbook original-version="26.2" version="26.2" source-build="0.0.0 (0000.0.0.0)" source-platform="win" xmlns:user="http://www.tableausoftware.com/xml/user">
  <document-format-change-manifest><ManifestByVersion/></document-format-change-manifest>
  <datasources><datasource caption="${sourceCaption}" inline="true" name="${dataSource}" version="26.2">
    <connection class="federated">
      <named-connections><named-connection caption="Filtered sales" name="textscan.sales">
        <connection class="textscan" directory="Data" filename="sales.csv"/>
      </named-connection></named-connections>
      <relation type="collection">${relation}</relation>
      <metadata-records>${metadata}</metadata-records>
    </connection>
    <column caption="Source row" name="[SourceRow]" datatype="integer" role="dimension" type="ordinal"/>
    <column caption="Sale date" name="[SaleDate]" datatype="date" role="dimension" type="ordinal"/>
    ${groupColumn}
    <column caption="Order ID" name="[OrderID]" datatype="string" role="dimension" type="nominal"/>
    ${netColumn}
    <column caption="Filtered sales" datatype="table" name="[__tableau_internal_object_id__].[SalesRows]" role="measure" type="quantitative"/>
    <object-graph><objects><object caption="Filtered sales" id="SalesRows">
      <properties context="">${relation}</properties>
    </object></objects></object-graph>
  </datasource></datasources>
  <worksheets>${worksheet(false)}${worksheet(true)}</worksheets>
  <dashboards><dashboard name="Sales dashboard">
    <size minwidth="900" maxwidth="900" minheight="600" maxheight="600"/>
    <zones>
      <zone id="1" name="Total net sales" show-title="true" x="0" y="0" w="100000" h="21000"/>
      <zone id="2" name="Sales by group" show-title="true" x="0" y="21000" w="100000" h="79000"/>
    </zones>
    <simple-id uuid="{6fd5ed43-3f68-43c8-9a0b-600000000003}"/>
  </dashboard></dashboards>
  <windows>
    <window class="dashboard" name="Sales dashboard" maximized="true"><viewpoints><viewpoint name="Total net sales"/><viewpoint name="Sales by group"/></viewpoints><active id="-1"/></window>
    <window class="worksheet" name="Total net sales"><cards/></window>
    <window class="worksheet" name="Sales by group"><cards/></window>
  </windows>
  <explain-data enabled-for-viewer="false" extreme-values-enabled-for-all="false"><explanation-types/></explain-data>
</workbook>`;
  }

  const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
    let crc = byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    return crc;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    return (crc ^ 0xffffffff) >>> 0;
  }

  // Stored ZIP members, with standard PKZIP local headers, central directory and end record.
  // The imported CSV size limit keeps each member well below the 32-bit archive limits.
  function zip(contents) {
    const files = contents.map(([path, text]) => {
      const name = encode.encode(path);
      const bytes = encode.encode(text);
      return { name, bytes, crc: crc32(bytes) };
    });
    const directoryStart = files.reduce((n, f) => n + 30 + f.name.length + f.bytes.length, 0);
    const directorySize = files.reduce((n, f) => n + 46 + f.name.length, 0);
    const output = new Uint8Array(directoryStart + directorySize + 22);
    const view = new DataView(output.buffer);
    const u16 = (offset, n) => view.setUint16(offset, n, true);
    const u32 = (offset, n) => view.setUint32(offset, n, true);
    let local = 0;
    let central = directoryStart;
    for (const { name, bytes, crc } of files) {
      u32(local, 0x04034b50);
      u16(local + 4, 20);
      u16(local + 12, 33); // DOS date, 1980-01-01
      u32(local + 14, crc);
      u32(local + 18, bytes.length);
      u32(local + 22, bytes.length);
      u16(local + 26, name.length);
      output.set(name, local + 30);
      output.set(bytes, local + 30 + name.length);

      u32(central, 0x02014b50);
      u16(central + 4, 20);
      u16(central + 6, 20);
      u16(central + 14, 33);
      u32(central + 16, crc);
      u32(central + 20, bytes.length);
      u32(central + 24, bytes.length);
      u16(central + 28, name.length);
      u32(central + 42, local);
      output.set(name, central + 46);
      local += 30 + name.length + bytes.length;
      central += 46 + name.length;
    }
    u32(central, 0x06054b50);
    u16(central + 8, files.length);
    u16(central + 10, files.length);
    u32(central + 12, directorySize);
    u32(central + 16, directoryStart);
    return output;
  }

  function build({ filename, rows, currency, groupLabel }) {
    return zip([
      ["Sales.twb", workbook(filename, currency, groupLabel)],
      ["Data/sales.csv", dataCsv(rows)],
    ]);
  }

  const api = { build };
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.TallyTableau = api;
})();
