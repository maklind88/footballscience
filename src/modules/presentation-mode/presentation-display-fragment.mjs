// Parse the read-only slide in an inert template. The viewer never needs executable
// elements, forms, frame navigation or external links, even within an SVG.
export function displayFragment(documentRef, html) {
  const template = documentRef.createElement("template");
  template.innerHTML = html;
  const fragment = template.content;
  fragment.querySelectorAll("script, style, link, meta, base, iframe, object, embed, audio, template, animate, set, animateTransform, [data-coach-notes], [data-display-desk], .presentation-set-piece-dock, .session-readonly-controls").forEach(node => node.remove());
  for (const node of fragment.querySelectorAll("*")) {
    for (const attr of [...node.attributes]) {
      const name = attr.localName.toLowerCase();
      const imageLink = name === "href" && node.localName === "image";
      if (/^on|^(srcdoc|srcset|formaction|action|autoplay|autofocus|ping|target|contenteditable)$/.test(name)
        || (name === "href" && !imageLink && !attr.value.startsWith("#"))) {
        node.removeAttributeNode(attr);
      }
      if (name === "src" || name === "poster" || imageLink) {
        try {
          const url = new URL(attr.value, documentRef.location.origin + "/");
          if (["http:", "https:", "blob:", "data:"].includes(url.protocol)) attr.value = url.href;
          else node.removeAttributeNode(attr);
        } catch { node.removeAttributeNode(attr); }
      }
    }
    if (node.localName === "video") {
      node.removeAttribute("controls");
      node.setAttribute("muted", "");
    }
  }
  return fragment;
}
