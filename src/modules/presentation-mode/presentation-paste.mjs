import { maxTextBoxesPerSlide, maxTextOverrideLength } from "./presentation-deck-defaults.mjs";

function pasteError(doc, message) {
  const dialog = doc.createElement("dialog");
  dialog.className = "presentation-media-import";
  dialog.setAttribute("aria-label", "Paste");
  dialog.innerHTML = '<h2>Paste</h2><p role="alert"></p><footer><button type="button">Close</button></footer>';
  dialog.querySelector("p").textContent = message;
  dialog.querySelector("button").onclick = () => dialog.close();
  dialog.addEventListener("keydown", event => event.stopPropagation());
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  doc.body.append(dialog);
  dialog.showModal();
}

// Clipboard data is only available during paste. FileList and items are usually
// two views of the same image. Do not also insert its filename or HTML preview.
function clipboardFiles(data) {
  if (data.files?.length) return Array.from(data.files);
  return Array.from(data.items || []).filter(item => item.kind === "file")
    .map(item => item.getAsFile()).filter(Boolean);
}

function htmlContent(doc, html) {
  // Keep the fragment inert. Never mount pasted markup or load remote images.
  const template = doc.createElement("template");
  template.innerHTML = html;
  const fragment = template.content;
  fragment.querySelectorAll("script,style,noscript,iframe,object,head").forEach(node => node.remove());
  fragment.querySelectorAll("br").forEach(node => node.replaceWith("\n"));
  fragment.querySelectorAll("p,div,li,tr,h1,h2,h3,h4,h5,h6").forEach(node => node.append("\n"));
  const text = fragment.textContent.trim();
  const image = fragment.querySelector("img")?.getAttribute("src") || "";
  return { text, image };
}

function embeddedImage(win, source) {
  const match = /^data:(image\/(?:png|jpe?g|gif|webp|avif|bmp));base64,/i.exec(source);
  if (!match) return null;
  const encoded = source.slice(match[0].length);
  const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) : decodeBase64(win, encoded);
  const type = match[1].toLowerCase();
  return new win.File([bytes], "Pasted image." + type.slice(6), { type });
}

function decodeBase64(win, encoded) {
  const data = win.atob(encoded);
  const bytes = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
  return bytes;
}

function clipboardContent(data, doc, win, files) {
  if (files.length) return { files };
  let text = data.getData("text/plain");
  const html = data.getData("text/html");
  if (html && (!text.trim() || /^https?:\/\/\S+$/.test(text.trim()))) {
    const fragment = htmlContent(doc, html);
    if (!fragment.text) {
      const image = embeddedImage(win, fragment.image);
      if (image) return { files: [image] };
    }
    if (!text.trim()) text = fragment.text;
  }
  if (!text.trim()) text = data.getData("text/uri-list").split(/\r?\n/).filter(line => !line.startsWith("#")).join("\n");
  return { files, text: text.replace(/\r\n?/g, "\n") };
}

export function createPresentationPaste(editor) {
  const { documentRef: doc, win, state, view } = editor;
  return async function handlePaste(event) {
    const data = event.clipboardData;
    if (!state.isOpen || state.presenting || !data || event.defaultPrevented || editor.access?.viewing()) return;
    const target = event.target;
    if (!view.root || view.root.hidden || doc.querySelector("dialog[open]")) return;
    if (target !== doc && target !== doc.body && target !== doc.documentElement && !view.root.contains(target)) return;
    if (target.closest?.("input, textarea, select, [data-coach-notes], .presentation-session-check")) return;
    const files = clipboardFiles(data);
    // Native text paste belongs at the caret. Binary media in a slide text
    // field must become an independent object, not an unsaved inline <img>.
    if (target.isContentEditable && !(files.length && target.closest("[data-presentation-text-field]"))) return;
    const model = view.renderedModel;
    const displayed = model?.slides[model.slideIndex];
    if (!displayed || displayed.readOnly || editor.access?.canRender() === false) return;
    event.preventDefault();
    try {
      const slide = editor.model.buildModel().slides[state.slideIndex];
      if (slide?.id !== displayed.id || slide.readOnly) {
        return pasteError(doc, "The slide changed. Select your slide and paste again.");
      }
      const content = clipboardContent(data, doc, win, files);
      if (content.files.some(file => !/^(image|video)\//.test(file.type)) ||
          (!content.files.length && !content.text.trim())) {
        return pasteError(doc, "Copy an image, video file or text. For a web image, use Copy Image or take a screenshot.");
      }
      if (slide.textBoxes.length + (content.files.length || 1) > maxTextBoxesPerSlide) {
        return pasteError(doc, `This slide can hold ${maxTextBoxesPerSlide} objects. Remove an object or paste on another slide.`);
      }
      if (content.files.length) {
        await editor.media.pasteFiles(content.files);
        return;
      }
      const { text } = content;
      if (text.length > maxTextOverrideLength) {
        return pasteError(doc, `Paste up to ${maxTextOverrideLength} characters at a time. No text was added.`);
      }
      const lines = text.split("\n").reduce((count, line) => count + Math.max(1, Math.ceil(line.length / 48)), 0);
      const height = Math.min(78, Math.max(12, lines * 6 + 4));
      editor.boxes.addTextBox({ text, textColor: slide.style.textColor, width: 60, height, x: 20, y: (100 - height) / 2, pasted: true });
    } catch {
      pasteError(doc, "Could not paste on this slide. Check the clipboard format and available storage, then try again.");
    }
  };
}
