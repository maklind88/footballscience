const openFacetSelector = "[data-clip-facet][open]";
const optionSelector = "[data-clip-facet-value]";

export function preserveClipLibraryFacet(root) {
  const open = root.querySelector(openFacetSelector);
  if (!open) return () => {};
  const focus = root.ownerDocument.activeElement;
  const keepFocus = open.contains(focus);
  const value = focus?.matches(optionSelector) ? focus.value : null;
  const scroll = open.querySelector("[data-clip-facet-options]")?.scrollTop || 0;
  return () => {
    const current = [...root.querySelectorAll("[data-clip-facet]")].find(element => element.dataset.clipFacet === open.dataset.clipFacet);
    if (!current) return;
    current.open = true;
    const options = current.querySelector("[data-clip-facet-options]");
    if (options) options.scrollTop = scroll;
    if (keepFocus) {
      const option = [...current.querySelectorAll(optionSelector)].find(element => element.value === value);
      (option || current.querySelector("summary"))?.focus({ preventScroll: true });
    }
  };
}

export function closeClipLibraryFacet(root, target, restoreFocus = false) {
  const open = root?.querySelector(openFacetSelector);
  if (!open || (!restoreFocus && open.contains(target))) return false;
  open.open = false;
  if (restoreFocus) open.querySelector("summary")?.focus({ preventScroll: true });
  return true;
}

export function clipLibraryFacetPatch(target) {
  const facet = target.closest("[data-clip-facet]");
  const clear = target.closest("[data-clip-facet-clear]");
  if (!facet || (!clear && !target.matches(optionSelector))) return null;
  return { [facet.dataset.clipFacet]: clear ? [] : [...facet.querySelectorAll(`${optionSelector}:checked`)].map(input => input.value) };
}
