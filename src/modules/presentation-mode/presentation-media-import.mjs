import { canPickPresentationMediaHandle, pickPresentationMediaHandle } from './presentation-local-media-store.mjs';

// Decode before saving: a filename or MIME type alone does not prove the browser can display it.
export function inspectPresentationMedia(file, kind, win, documentRef) {
  if (!file?.size || (file.type && !file.type.startsWith(`${kind}/`))) {
    return Promise.reject(new Error(`Choose a valid ${kind} file.`));
  }
  return new Promise((resolve, reject) => {
    const element = documentRef.createElement(kind === 'video' ? 'video' : 'img');
    const url = win.URL.createObjectURL(file);
    const finish = (error) => {
      win.clearTimeout(timer);
      const dimensions = { width: element.videoWidth || element.naturalWidth, height: element.videoHeight || element.naturalHeight };
      element.onload = element.onloadedmetadata = element.onerror = null;
      element.removeAttribute('src');
      if (kind === 'video') element.load();
      win.URL.revokeObjectURL(url);
      if (error) reject(error); else resolve(dimensions);
    };
    const timer = win.setTimeout(() => finish(new Error('The file could not be opened. Try a smaller file or another format.')), 15000);
    element.onerror = () => finish(new Error(kind === 'video' ? 'This video cannot play in this browser. Try MP4 (H.264) or WebM.' : 'This image cannot be opened. Try PNG, JPEG or WebP.'));
    element.onload = element.onloadedmetadata = () => finish();
    if (kind === 'video') element.preload = 'metadata';
    element.src = url;
  });
}

export function createPresentationMediaImport({ win, documentRef, getContext, isCurrent, apply, sharing = () => false, onDone = () => {} }) {
  let busy = false;
  function pickInput(kind) {
    return new Promise(resolve => {
      const input = documentRef.createElement('input');
      input.type = 'file'; input.accept = `${kind}/*`; input.hidden = true;
      const finish = selection => { input.remove(); resolve(selection); };
      input.addEventListener('change', () => finish(input.files?.[0] ? { file: input.files[0] } : null), { once: true });
      input.addEventListener('cancel', () => finish(null), { once: true });
      documentRef.body.append(input); input.click();
    });
  }
  async function open(kind, options = {}) {
    if (busy) return;
    const context = getContext(options);
    if (!context) return;
    busy = true;
    let selection;
    try {
      if (canPickPresentationMediaHandle(kind, win)) {
        try { selection = await pickPresentationMediaHandle(kind, win); }
        catch (error) { if (error.name !== 'AbortError') selection = await pickInput(kind); }
      } else selection = await pickInput(kind);
    } finally { if (!selection) busy = false; }
    if (!selection) return;
    return insert(context, [{ ...selection, kind }], options);
  }

  function paste(files) {
    if (busy) throw new Error('Finish the current import before pasting again.');
    const context = getContext({});
    if (!context) throw new Error('The slide changed. Return to the original slide and try again.');
    busy = true;
    return insert(context, files.map(file => ({ file, kind: file.type.startsWith('video/') ? 'video' : 'image' })), { pasted: true });
  }

  async function insert(context, selections, options) {
    const kind = selections.length > 1 ? 'files' : selections[0].kind;
    const dialog = documentRef.createElement('dialog');
    dialog.className = 'presentation-media-import';
    dialog.setAttribute('aria-label', `Insert ${kind}`);
    dialog.innerHTML = `<h2>Insert ${kind}</h2><p data-file></p><p role="status"></p><p role="alert"></p><footer><button type="button" data-cancel>Cancel</button><button type="button" data-retry hidden>Try again</button></footer>`;
    let index = 0;
    dialog.addEventListener('keydown', event => event.stopPropagation());
    let cancelled = false;
    let running = false;
    const controller = new AbortController();
    const close = () => { cancelled = true; controller.abort(); dialog.close(); dialog.remove(); busy = false; };
    dialog.querySelector('[data-cancel]').onclick = close;
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    const run = async () => {
      if (running) return;
      running = true;
      dialog.querySelector('[data-retry]').hidden = true;
      dialog.querySelector('[role="alert"]').textContent = '';
      const ensureCurrent = () => {
        if (cancelled) throw new Error('Import cancelled.');
        if (!isCurrent(context, selections[index]?.attached)) throw new Error('The slide changed. Return to the original slide and try again.');
      };
      try {
        // Retry only the failed file and keep the original slide for the entire paste.
        for (; index < selections.length; index++) {
          const selection = selections[index];
          dialog.querySelector('[data-file]').textContent = selection.file.name;
          dialog.querySelector('[role="status"]').textContent = 'Checking file…';
          ensureCurrent();
          const dimensions = await inspectPresentationMedia(selection.file, selection.kind, win, documentRef);
          ensureCurrent();
          const status = dialog.querySelector('[role="status"]');
          status.textContent = sharing() ? 'Uploading to this presentation…' : 'Saving on this device…';
          const offset = (index % 2 ? 1 : -1) * Math.ceil(index / 2) * 2.5;
          await apply(selection.kind, selection, { ...options, dimensions, offset, signal: controller.signal, status }, ensureCurrent);
          if (cancelled) return;
        }
        close();
        onDone();
      } catch (error) {
        if (!cancelled) {
          dialog.querySelector('[role="status"]').textContent = selections[index]?.attached
            ? 'Added to this slide. Sharing has not been confirmed.' : index
            ? `${index} of ${selections.length} files added.` : 'Nothing has been added or replaced.';
          dialog.querySelector('[role="alert"]').textContent = error?.message || 'The file could not be saved. Try again.';
          dialog.querySelector('[data-retry]').hidden = false;
        }
      } finally { running = false; }
    };
    dialog.querySelector('[data-retry]').onclick = run;
    documentRef.body.append(dialog); dialog.showModal();
    await run();
  }
  return { open, paste };
}
