function fitPrinciples({ widths, gap, available, counterWidth }) {
  const indices = [...widths.keys()];
  const total = widths.reduce((sum, width) => sum + width + gap, -gap);
  if (total <= available) return new Set(indices);

  function fit(order) {
    let space = available - counterWidth;
    const visible = new Set();
    for (const index of order) {
      if (widths[index] + gap > space) continue;
      visible.add(index);
      space -= widths[index] + gap;
    }
    return visible;
  }

  // Prioritize earlier tags unless shorter ones let us show more. Never
  // reorder the visible tags. If none fit, CSS ellipsizes the first one.
  const preferred = fit(indices);
  if (!preferred.size) return new Set([0]);
  const compact = fit(indices.sort((a, b) => widths[a] - widths[b]));
  return compact.size > preferred.size ? compact : preferred;
}

function layoutPrinciples(cells) {
  // Batch writes before measuring so the whole list shares one layout pass.
  const rows = cells.map(cell => {
    const labels = [...cell.children];
    const counter = labels.pop();
    cell.classList.add("is-measuring");
    for (const label of labels) label.hidden = false;
    counter.hidden = false;
    counter.textContent = "+1";
    return { cell, labels, counter };
  });
  for (const row of rows) {
    row.available = row.cell.getBoundingClientRect().width;
    row.gap = parseFloat(getComputedStyle(row.cell).columnGap) || 0;
    row.widths = row.labels.map(label => label.getBoundingClientRect().width);
    row.counterWidth = row.counter.getBoundingClientRect().width;
    row.visible = fitPrinciples(row);
  }
  // With tabular numerals only a change of digit count requires remeasuring.
  const doubleDigits = rows.filter(row => row.labels.length - row.visible.size >= 10);
  for (const row of doubleDigits) row.counter.textContent = "+10";
  for (const row of doubleDigits) {
    row.counterWidth = row.counter.getBoundingClientRect().width;
    row.visible = fitPrinciples(row);
  }
  for (const { cell, labels, counter, visible } of rows) {
    const hidden = [];
    labels.forEach((label, index) => {
      label.hidden = !visible.has(index);
      if (label.hidden) hidden.push(label.title);
    });
    counter.hidden = !hidden.length;
    counter.textContent = hidden.length ? `+${hidden.length}` : "";
    counter.title = hidden.join(" · ");
    cell.classList.remove("is-measuring");
  }
}

export function observeClipPrinciples(root) {
  const cells = Array.from(root.querySelectorAll?.(".idp-clip-bank-row__meta > .is-principle-count") || [],
    counter => counter.parentElement);
  if (!cells.length) return null;
  if (typeof ResizeObserver === "undefined") {
    layoutPrinciples(cells);
    return null;
  }
  // Receipts and share actions can resize the column without a window resize.
  const observer = new ResizeObserver(entries => {
    layoutPrinciples(entries.filter(entry => entry.contentRect.width > 0).map(entry => entry.target));
  });
  for (const cell of cells) observer.observe(cell);
  return observer;
}
