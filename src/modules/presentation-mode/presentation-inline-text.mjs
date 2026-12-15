import { presentationTextSizes, presentationTextColors } from "./presentation-style-panel.mjs";

const selector = "[data-presentation-inline-text]";
const swatches = presentationTextColors.slice(0, 5);
const alignments = ["left", "center", "right"];

function icon(path) {
  return '<svg viewBox="0 0 20 20" aria-hidden="true" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="' + path + '"/></svg>';
}

function button(action, label, child) {
  return '<button type="button" data-inline-action="' + action + '" title="' + label + '" aria-label="' + label + '">' + child + '</button>';
}

function markup() {
  const options = presentationTextSizes.map(n => '<option value="' + n + '">' + n + ' pt</option>').join("");
  return [
    button("smaller", "Smaller text", icon("M4 10h12")),
    '<select data-inline-size aria-label="Font size"><option value="">Auto</option>' + options + '</select>',
    button("larger", "Larger text", icon("M4 10h12M10 4v12")),
    '<span class="inline-divider"></span>',
    button("bold", "Bold", icon("M6 3h5a3.5 3.5 0 0 1 0 7H6zm0 7h6a3.5 3.5 0 0 1 0 7H6Z")),
    button("align", "Alignment", ""),
    '<span class="inline-divider"></span>',
    ...swatches.map(([name, color]) => button(color, name + " text",
      '<span class="inline-swatch" style="background:' + color + ';color:' + (color === "#ffffff" ? "#101c32" : "#ffffff") + '">' + icon("M4 10l4 4 8-9") + '</span>')),
    button("done", "Finish editing", icon("M4 10l4 4 8-9")),
    '<span data-inline-overflow role="status" hidden>Text exceeds box</span>',
    '<span data-inline-error role="alert" hidden>Style not saved</span>',
  ].join("");
}

function placement(bar, field) {
  if (!bar?.isConnected || !field?.isConnected) return;
  const box = field.getBoundingClientRect();
  const stage = field.closest(".presentation-stage")?.getBoundingClientRect();
  const { width, height } = bar.getBoundingClientRect();
  const { clientWidth, clientHeight } = bar.ownerDocument.documentElement;
  const above = box.top - height - 5;
  const below = box.bottom + 8;
  const min = stage?.top ?? 6;
  const max = Math.min(stage?.bottom ?? clientHeight, clientHeight - 6);
  // Prefer open space above or below. Never cover a neighbouring title with the bar.
  const sheet = field.closest(".presentation-info-sheet");
  const title = sheet?.querySelector(".presentation-info-title")?.getBoundingClientRect();
  const slide = field.closest(".presentation-slide")?.getBoundingClientRect();
  const clearAbove = title && field.matches(".presentation-info-body") ? title.bottom : min;
  let top = above;
  if (sheet && slide && slide.top - height - 8 >= min) top = slide.top - height - 8;
  else if (above < clearAbove) {
    if (title && title.top - height - 5 >= min) top = title.top - height - 5;
    else if (below + height <= max) top = below;
    else if (above < min) top = min;
  }
  bar.style.left = Math.max(6, Math.min(box.left, clientWidth - width - 6)) + "px";
  bar.style.top = Math.max(6, Math.min(top, clientHeight - height - 6)) + "px";
}

export function createInlineTextTools({ win, getRoot, getField, getStyle, apply, done }) {
  let current;
  let observer;
  function reposition() {
    if (!current) return;
    const { field, bar } = current;
    bar.querySelector("[data-inline-overflow]").hidden =
      field.scrollHeight <= field.clientHeight + 3 && field.scrollWidth <= field.clientWidth + 3;
    placement(bar, field);
  }
  function clear() {
    observer?.disconnect();
    current?.field.removeEventListener("input", reposition);
    win?.removeEventListener?.("resize", reposition);
    current?.bar.remove();
    current = null;
  }
  function sync() {
    const root = getRoot();
    const field = getField();
    if (!field?.matches?.("[data-presentation-info-field], .is-text .presentation-free-text-box")
      || field.readOnly || field.closest(".is-presenting, .presentation-slide-overview")
      || field.getAttribute("contenteditable") === "false") {
      clear();
      return;
    }
    if (current?.field !== field || !current.bar.isConnected) {
      clear();
      const bar = field.ownerDocument.createElement("div");
      bar.className = "presentation-inline-text";
      bar.setAttribute("data-presentation-inline-text", "");
      bar.setAttribute("role", "group");
      bar.setAttribute("aria-label", "Quick text formatting");
      bar.innerHTML = markup();
      root.append(bar);
      current = { bar, field };
      field.addEventListener("input", reposition);
      win.addEventListener?.("resize", reposition);
      if (win.ResizeObserver) {
        observer = new win.ResizeObserver(reposition);
        observer.observe(field);
        observer.observe(bar);
      }
    }
    const { bar } = current;
    const style = getStyle();
    const computed = win.getComputedStyle(field);
    const rootSize = parseFloat(win.getComputedStyle(field.ownerDocument.documentElement).fontSize) || 16;
    const size = Number(style.fontSize) || Math.round(parseFloat(computed.fontSize) * 16 / rootSize);
    const select = bar.querySelector("select");
    if (style.fontSize && !presentationTextSizes.includes(size) && !select.querySelector('option[value="' + size + '"]')) {
      select.add(new win.Option(size + " pt", size));
    }
    select.value = style.fontSize || "";
    select.options[0].textContent = style.fontSize ? "Auto" : "Auto · " + size;
    current.smaller = [...presentationTextSizes].reverse().find(n => n < size);
    current.larger = presentationTextSizes.find(n => n > size);
    current.bold = Number(computed.fontWeight) >= 600;
    current.align = alignments.includes(computed.textAlign) ? computed.textAlign : "left";
    const control = key => bar.querySelector('[data-inline-action="' + key + '"]');
    control("smaller").disabled = !current.smaller;
    control("larger").disabled = !current.larger;
    control("bold").setAttribute("aria-pressed", String(current.bold));
    const x = { left: 3, center: 6, right: 9 }[current.align];
    control("align").innerHTML = icon("M3 4h14M" + x + " 8h8M3 12h14M" + x + " 16h8");
    control("align").setAttribute("aria-label", "Alignment " + current.align + ". Change alignment");
    for (const [, color] of swatches) {
      control(color).setAttribute("aria-pressed", String(style.textColor === color && style.textColorExplicit));
    }
    reposition();
  }
  function handle(event) {
    const bar = event.target.closest?.(selector);
    if (!bar) return false;
    if (event.type === "pointerdown" && event.target.closest("button")) event.preventDefault();
    if (current?.bar !== bar || current.field !== getField()) return true;
    if (event.type === "keydown") {
      if (event.key === "Escape") { event.preventDefault(); current.field.focus({ preventScroll: true }); }
      return true;
    }
    const button = event.target.closest("button");
    const action = button?.dataset.inlineAction;
    const select = event.target.matches("[data-inline-size]");
    if (!(event.type === "click" && action) && !(event.type === "change" && select)) return true;
    if (action === "done") { done(); return true; }
    const { field } = current;
    // Focusing the field syncs the picker to the previously saved size.
    const selectedSize = select ? event.target.value : "";
    const refocus = bar.contains(field.ownerDocument.activeElement) && button;
    try {
      // The native size picker takes focus. Return to the same editable node
      // before rendering so its selection and scroll position can be retained.
      if (select && bar.contains(field.ownerDocument.activeElement)) {
        field.focus({ preventScroll: true });
        current?.restoreSelection?.();
      }
      if (select) apply("fontSize", selectedSize);
      else if (action === "bold") apply("fontWeight", current.bold ? "400" : "700");
      else if (action === "align") apply("textAlign", alignments[(alignments.indexOf(current.align) + 1) % 3]);
      else if (action.startsWith("#")) apply("textColor", action);
      else if (current[action]) apply("fontSize", current[action]);
      if (refocus) current?.bar.querySelector('[data-inline-action="' + action + '"]')?.focus({ preventScroll: true });
    } catch {
      sync();
      const error = current?.bar.querySelector("[data-inline-error]");
      if (error) error.hidden = false;
    }
    return true;
  }
  function rememberSelection(field) {
    if (!current || current.field !== field) return;
    const selection = field.ownerDocument.getSelection();
    if (!field.contains(selection?.anchorNode) || !field.contains(selection?.focusNode)) return;
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
    current.restoreSelection = () => {
      if (field.contains(anchorNode) && field.contains(focusNode)) {
        selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
      }
    };
  }
  return { sync, handle, clear, rememberSelection };
}
