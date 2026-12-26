const labels = {
  unique: "Only unique module contents",
  partial: "Mix of unique and shared contents",
  repeated: "All module contents also found elsewhere",
};

export function showHistoryComparison(doc, note, comparison, total) {
  const { blocks = 0, verified = 0 } = comparison || {};
  const versions = total - blocks;
  if (!comparison || !Number.isSafeInteger(blocks) || blocks < 0 || !Number.isSafeInteger(verified) ||
      verified < 0 || verified > versions || comparison.rows.length + comparison.counts.uncompared !== versions) {
    note.append(" Comparison unavailable. All copies were kept.");
    return;
  }
  if (!doc.querySelector("link[data-history-comparison]")) {
    const style = doc.createElement("link");
    style.rel = "stylesheet";
    style.dataset.historyComparison = "";
    style.href = new URL("./history-comparison.css", import.meta.url).href;
    doc.head.append(style);
  }
  const element = (tag, text) => {
    const node = doc.createElement(tag);
    if (text) node.textContent = text;
    return node;
  };
  const { rows, counts } = comparison;
  const panel = element("section");
  panel.dataset.historyComparison = "";
  panel.setAttribute("aria-label", "Saved content comparison");
  panel.append(element("h3", "Saved content comparison"),
    element("p", `${rows.length} of ${versions} ${blocks ? "versions" : "rows"} compared for this account and team. ` +
      `${counts.uncompared} outside this review or in an unsupported format.`));
  if (blocks || verified) panel.append(element("p",
    `Archived versions verified for this account and team · ${verified}. Archive blocks counted separately · ${blocks}.`));
  if (rows.length) {
    const subsets = rows.filter(row => row.subset).length;
    if (subsets) panel.append(element("p", `Verified modules only in ${subsets} copies. Other modules in those copies were excluded.`));
    panel.append(element("p", "Each module is compared with the same module in other copies. Home tasks are limited to those visible to you."));
    for (const [category, label] of Object.entries(labels)) {
      const matches = rows.filter(row => row.category === category);
      const group = element(matches.length ? "details" : "div");
      const title = subsets && category === "repeated" ? "All compared module contents also found elsewhere" : label;
      group.append(element(matches.length ? "summary" : "p", title + " · " + counts[category]));
      if (matches.length) {
        const list = element("ul"), more = element("button", "Show more copies");
        more.type = "button";
        group.append(list, more);
        let offset = 0;
        const next = () => {
          for (const row of matches.slice(offset, offset + 20)) {
            const date = new Date(row.at).toISOString().replace("T", " ").replace("Z", " UTC");
            const item = element("li");
            item.append(element("time", date), element("span",
              `${row.unique} unique · ${row.shared} shared` + (row.group ? " · Set " + row.group : "") +
              (row.subset ? " · Verified modules only" : "")));
            list.append(item);
          }
          offset += 20;
          if (offset >= matches.length) more.remove();
        };
        more.onclick = next;
        group.ontoggle = () => { if (group.open && !offset) next(); };
      }
      panel.append(group);
    }
    panel.append(element("p", "The same set number means the compared modules match. Save and recovery details can still differ. Keep every copy."));
  }
  note.after(panel);
}
