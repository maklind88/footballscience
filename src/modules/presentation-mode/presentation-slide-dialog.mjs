// An in-product dialog works in embedded browsers that do not implement prompt().
// Keep it outside the rendered slide tree so background refreshes preserve the input.
export function openPresentationSlideDialog({ documentRef, title, onSubmit, onDone }) {
  const dialog = documentRef.createElement('dialog');
  dialog.className = 'presentation-slide-dialog';
  dialog.setAttribute('aria-labelledby', 'presentation-create-title');
  dialog.innerHTML = `<form>
    <header><p>New slide</p><h2 id="presentation-create-title">Name your slide</h2><button type="button" data-cancel aria-label="Cancel new slide">×</button></header>
    <label>Slide name<input name="title" aria-label="Slide name" maxlength="90" required autocomplete="off"></label>
    <p class="presentation-slide-dialog-hint">You can edit the title on the slide at any time.</p>
    <p role="alert" data-error></p>
    <footer><button type="button" data-cancel>Cancel</button><button type="submit">Create slide</button></footer>
  </form>`;
  const input = dialog.querySelector('input');
  input.value = title;
  const previousFocus = documentRef.activeElement;
  let closed = false;
  const close = (created = false) => {
    if (closed) return;
    closed = true;
    dialog.close();
    dialog.remove();
    if (created) onDone?.();
    else if (previousFocus?.isConnected) previousFocus.focus();
  };
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.querySelectorAll('[data-cancel]').forEach(button => button.addEventListener('click', () => close()));
  dialog.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) { input.setCustomValidity('Enter a slide name.'); input.reportValidity(); return; }
    try {
      onSubmit(value);
      close(true);
    } catch {
      dialog.querySelector('[data-error]').textContent = 'The slide could not be saved. Your name is still here. Try again.';
    }
  });
  input.addEventListener('input', () => input.setCustomValidity(''));
  documentRef.body.appendChild(dialog);
  dialog.showModal();
  input.focus();
  input.select();
  return close;
}
