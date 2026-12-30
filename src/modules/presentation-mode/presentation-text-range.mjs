// Selection objects point at DOM nodes. Keep offsets on the actual field so
// native pickers, toolbar focus and freshly rendered spans can't retarget them.
const remembered = new WeakMap();

// Walk the browser's editing DOM once for both the stored string and range
// offsets. A <div><br></div> is one empty line, not two line breaks.
export function readEditableContent(field, selection, onText) {
  let text = "", anchor, focus;
  function mark(node, offset) {
    if (node === selection?.anchorNode && offset === selection.anchorOffset) anchor = text.length;
    if (node === selection?.focusNode && offset === selection.focusOffset) focus = text.length;
  }
  function visit(node) {
    if (node.nodeType === 3) {
      onText?.(node, text.length);
      if (node === selection?.anchorNode) anchor = text.length + selection.anchorOffset;
      if (node === selection?.focusNode) focus = text.length + selection.focusOffset;
      text += node.data;
      return;
    }
    let previous;
    const block = child => child?.nodeName === "DIV" || child?.nodeName === "P";
    for (let i = 0; i < node.childNodes.length; i++) {
      const child = node.childNodes[i];
      mark(node, i);
      if (child.nodeType === 8 || child.matches?.('[aria-hidden="true"],script,style')) continue;
      if (previous && (block(previous) || block(child))) text += "\n";
      if (child.nodeName === "BR") {
        if (child.nextSibling && !child.nextSibling.matches?.('[aria-hidden="true"]')) text += "\n";
      } else visit(child);
      previous = child;
    }
    mark(node, node.childNodes.length);
  }
  visit(field);
  return { text, anchor, focus };
}

export function readTextSelection(field) {
  if (!field?.ownerDocument) return null;
  if (typeof field.selectionStart === "number") {
    return { start: field.selectionStart, end: field.selectionEnd, backward: field.selectionDirection === "backward" };
  }
  const selection = field.ownerDocument.getSelection?.();
  if (!selection?.rangeCount || !field.contains(selection.anchorNode) || !field.contains(selection.focusNode)) return null;
  const { anchor, focus } = readEditableContent(field, selection);
  if (anchor == null || focus == null || (anchor === focus && !selection.isCollapsed)) return { invalid: true };
  return { start: Math.min(anchor, focus), end: Math.max(anchor, focus), backward: anchor > focus,
    insideRun: Boolean(selection.anchorNode.parentElement?.closest("[data-presentation-run]")) };
}

export function rememberTextSelection(field) {
  const selection = readTextSelection(field);
  if (selection) remembered.set(field, selection);
  return selection;
}

export function currentTextSelection(field) {
  if (!field) return null;
  if (field === field.ownerDocument?.activeElement) return rememberTextSelection(field) || remembered.get(field);
  return remembered.get(field) || null;
}

export function restoreTextSelection(field, selection) {
  if (!field || !selection || selection.invalid) return;
  const { start, end, backward } = selection;
  if (typeof field.setSelectionRange === "function") {
    field.setSelectionRange(start, end, backward ? "backward" : "forward");
  } else {
    const doc = field.ownerDocument;
    const walker = doc.createTreeWalker(field, 4); // SHOW_TEXT
    const point = (offset, preferNext) => {
      walker.currentNode = field;
      let previous = field;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (offset < node.length || (offset === node.length && !preferNext)) return [node, offset];
        offset -= node.length;
        previous = node;
      }
      return [previous, previous.length || 0];
    };
    const from = point(start, start !== end), to = point(end, false);
    doc.getSelection().setBaseAndExtent(...(backward ? to : from), ...(backward ? from : to));
  }
  rememberTextSelection(field);
}
