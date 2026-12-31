import { labels } from "./nutrition-state.mjs";
import { clean } from "./nutrition-renderer.mjs";

const columns = ["Service", "Meal", "Supplier", "Location", "Portions", "Order by", "Status"];
const status = ["To order", "Ordered", "Review"];
const service = r => `${r.date} ${r.time}`;
const orderBy = r => `${r.deadlineDate} ${r.deadline}`;
const values = r => [service(r), `${labels[r.slot]} · ${r.title}`, r.supplier, r.place, r.count || "", orderBy(r), status[r.order]];

export function excelPreview(rows) {
  const headings = columns.map(label => `<th scope="col">${label}</th>`).join("");
  const body = rows.map(row => `<tr>${values(row).map((value, i) =>
    `<td><small>${columns[i]}</small><span>${clean(value || "—")}</span></td>`).join("")}</tr>`).join("");
  return `<table class="ca-grid"><thead><tr>${headings}</tr></thead><tbody>${body}</tbody></table>`;
}

export function portions(rows) {
  const total = rows.reduce((n, r) => n + (r.count || 0), 0);
  const missing = rows.filter(r => !r.count).length;
  if (missing === rows.length) return "Portions unset";
  return `${total} portion${total === 1 ? "" : "s"}${missing ? ` · ${missing} unset` : ""}`;
}

export function cateringPaper(rows) {
  const groups = [...new Set(rows.map(r => r.supplier))].map(name => {
    const meals = rows.filter(r => r.supplier === name);
    return `<h3>${clean(name || "Supplier unset")}<small>${portions(meals)}</small></h3>` +
      meals.map(r => `<div class="ca-print-row">
        <div><b>${clean(r.date)}</b> <small>${clean(r.time)}</small></div>
        <div>${clean(r.title)}<small>${labels[r.slot]} · ${clean(r.place)}</small>
          <small>Order by ${clean(orderBy(r))} · ${status[r.order]}</small></div>
        <b>${r.count ? "× " + r.count : "Unset"}</b></div>`).join("");
  });
  return `<article class="ca-paper"><header><div><small>FOOTBALL SCIENCE</small>
    <h2>Club catering</h2></div><b>${portions(rows)}</b></header>${groups.join("")}</article>`;
}

// Only the selected club rows enter this document. Never print the workspace or adjacent panels.
export function printCatering(rows) {
  const frame = document.createElement("iframe");
  frame.title = "Club catering print";
  frame.style.cssText = "position:fixed;left:-200vw;top:0;width:800px;height:1px;border:0";
  document.body.append(frame);
  try {
    const doc = frame.contentDocument;
    doc.title = "Club catering " + rows[0].date;
    const style = doc.createElement("style");
    style.textContent = `
      @page { margin: 16mm; }
      body { color:#182539; font:11pt/1.4 Arial,sans-serif; overflow-wrap:anywhere; }
      header,h3 { display:flex; justify-content:space-between; align-items:center; gap:16px; break-after:avoid; }
      header { border-bottom:2px solid currentColor; padding-bottom:12px; }
      h2 { margin:0; } h3 { margin:16px 0 3px; }
      small { display:block; color:#405574; font-weight:400; }
      .ca-print-row { display:grid; grid-template-columns:110px 1fr auto; gap:12px;
        padding:8px 0; border-bottom:1px solid #d7dce4; break-inside:avoid; }`;
    doc.head.append(style);
    doc.body.innerHTML = cateringPaper(rows);
    const win = frame.contentWindow;
    win.addEventListener("afterprint", () => frame.remove(), { once: true });
    win.print();
    setTimeout(() => frame.remove(), 120000);
  } catch (error) {
    frame.remove();
    throw error;
  }
}

// Small, uncompressed ZIP for one sheet of at most 28 meals. All member paths are constants.
function storedZip(files) {
  const encoder = new TextEncoder();
  const content = [], index = [];
  let offset = 0;
  for (const [path, xml] of Object.entries(files)) {
    const name = encoder.encode(path), data = encoder.encode(xml);
    let crc = -1;
    for (const byte of data) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    const entry = new DataView(new ArrayBuffer(30));
    entry.setUint32(0, 0x04034b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(12, 33, true); // minimum DOS date
    entry.setUint32(14, ~crc, true);
    entry.setUint32(18, data.length, true);
    entry.setUint32(22, data.length, true);
    entry.setUint16(26, name.length, true);
    const listing = new DataView(new ArrayBuffer(46));
    listing.setUint32(0, 0x02014b50, true);
    listing.setUint16(4, 20, true);
    new Uint8Array(listing.buffer, 6).set(new Uint8Array(entry.buffer, 4));
    listing.setUint32(42, offset, true);
    content.push(entry, name, data);
    index.push(listing, name);
    offset += 30 + name.length + data.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, index.length / 2, true);
  end.setUint16(10, index.length / 2, true);
  end.setUint32(12, index.reduce((n, part) => n + part.byteLength, 0), true);
  end.setUint32(16, offset, true);
  return new Blob([...content, ...index, end], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

function cell(value, header) {
  if (Number.isSafeInteger(value)) return `<c t="n"><v>${value}</v></c>`;
  // Inline strings cannot contain workbook formulas, links or external references.
  const text = clean(value).replace(/[\x00-\x1f\ufffe\uffff]/g, " ").replace(/_x([\da-f]{4})_/gi, "_x005F_x$1_");
  return `<c t="inlineStr" s="${header ? 1 : 0}"><is><t xml:space="preserve">${text}</t></is></c>`;
}

export function cateringWorkbook(rows) {
  const body = [columns, ...rows.map(values)].map((row, i) =>
    `<row r="${i + 1}">${row.map(value => cell(value, !i)).join("")}</row>`).join("");
  const widths = [21, 42, 29, 27, 13, 21, 16].map((width, i) =>
    `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join("");
  const ns = "http://schemas.openxmlformats.org";
  const sheet = ns + "/spreadsheetml/2006/main";
  const rel = ns + "/officeDocument/2006/relationships";
  const types = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const relationships = pairs => `<Relationships xmlns="${ns}/package/2006/relationships">` +
    pairs.map(([type, path], i) => `<Relationship Id="rId${i + 1}" Type="${rel}/${type}" Target="${path}"/>`).join("") +
    "</Relationships>";
  return storedZip({
    "[Content_Types].xml": `<Types xmlns="${ns}/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${types}.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}.worksheet+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="${types}.styles+xml"/></Types>`,
    "_rels/.rels": relationships([["officeDocument", "xl/workbook.xml"]]),
    "xl/workbook.xml": `<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets>
      <sheet name="Club catering" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": relationships([["worksheet", "worksheets/sheet1.xml"], ["styles", "styles.xml"]]),
    "xl/styles.xml": `<styleSheet xmlns="${sheet}">
      <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
      <fill><patternFill patternType="solid"><fgColor rgb="FF204E52"/></patternFill></fill></fills>
      <borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>
      <cellXfs count="2"><xf xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
      <xf xfId="0" fontId="1" fillId="2" applyFill="1" applyFont="1"/></cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    "xl/worksheets/sheet1.xml": `<worksheet xmlns="${sheet}">
      <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
      <cols>${widths}</cols><sheetData>${body}</sheetData><autoFilter ref="A1:G${rows.length + 1}"/></worksheet>`,
  });
}

export function downloadCatering(rows) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(cateringWorkbook(rows));
  link.download = `club-catering-${rows[0].date}.xlsx`;
  document.body.append(link);
  try { link.click(); }
  finally { link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 30000); }
}
