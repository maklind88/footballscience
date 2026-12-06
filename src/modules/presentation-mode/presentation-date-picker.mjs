const monthNames = Array.from({ length: 12 }, (_, month) => new Date(2026, month, 1).toLocaleDateString('en-GB', { month: 'long' }));
const dateKey = date => `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const parseDate = value => new Date(`${value}T12:00:00`);
const longDate = date => date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

// This picker only chooses a date. The existing input change handler owns
// leaving the current edit session and loading the next meeting.
export function openPresentationDatePicker({ documentRef, input, trigger, today }) {
  if (!input || documentRef.querySelector('.presentation-calendar')) return;
  const selected = parseDate(input.value);
  if (!Number.isFinite(selected.getTime())) return;
  let focused = new Date(selected);
  let month = new Date(selected.getFullYear(), selected.getMonth(), 1, 12);
  const dialog = documentRef.createElement('dialog');
  dialog.className = 'presentation-calendar';
  dialog.setAttribute('aria-label', 'Choose presentation date');
  const rect = trigger.closest('.presentation-date-control').getBoundingClientRect();
  const win = documentRef.defaultView;
  const close = () => { dialog.close(); dialog.remove(); if (trigger.isConnected) trigger.focus(); };
  const select = value => {
    close();
    if (!input.isConnected) return;
    input.value = value;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
    documentRef.querySelector('[data-presentation-date-picker]')?.focus();
  };
  function render(focusDay = false) {
    const first = new Date(month);
    first.setDate(1 - (first.getDay() + 6) % 7);
    const days = Array.from({ length: 42 }, (_, offset) => {
      const date = new Date(first); date.setDate(first.getDate() + offset);
      const key = dateKey(date);
      return `<button type="button" data-calendar-day="${key}" tabindex="${key === dateKey(focused) ? 0 : -1}" class="${date.getMonth() !== month.getMonth() ? 'is-outside' : ''} ${key === input.value ? 'is-selected' : ''} ${key === today ? 'is-today' : ''}" aria-label="${longDate(date)}" aria-pressed="${key === input.value}" ${key === today ? 'aria-current="date"' : ''}>${date.getDate()}</button>`;
    }).join('');
    dialog.innerHTML = `<header><div><span>MEETING DATE</span><strong>${longDate(selected)}</strong></div><button type="button" data-calendar-close aria-label="Close calendar">×</button></header>
      <div class="presentation-calendar-month"><button type="button" data-calendar-month="-1" aria-label="Previous month">‹</button><div><select aria-label="Month">${monthNames.map((name, index) => `<option value="${index}" ${month.getMonth() === index ? 'selected' : ''}>${name}</option>`).join('')}</select><input aria-label="Year" type="number" required min="100" max="9999" value="${month.getFullYear()}" /></div><button type="button" data-calendar-month="1" aria-label="Next month">›</button></div>
      <div class="presentation-calendar-weekdays" aria-hidden="true">${['M','T','W','T','F','S','S'].map(day => `<span>${day}</span>`).join('')}</div>
      <div class="presentation-calendar-days" role="group" aria-label="${monthNames[month.getMonth()]} ${month.getFullYear()}">${days}</div>
      <footer><button type="button" data-calendar-today>Today</button><span>${parseDate(today).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span></footer>`;
    if (focusDay) dialog.querySelector('[tabindex="0"]')?.focus();
  }
  function moveMonth(delta, focusDay = false) {
    const target = new Date(month); target.setMonth(target.getMonth() + delta);
    if (target.getFullYear() < 100 || target.getFullYear() > 9999) return;
    month = target;
    focused = new Date(month);
    render(focusDay);
  }
  dialog.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button?.hasAttribute('data-calendar-close')) close();
    else if (button?.hasAttribute('data-calendar-today')) select(today);
    else if (button?.dataset.calendarDay) select(button.dataset.calendarDay);
    else if (button?.dataset.calendarMonth) {
      const delta = button.dataset.calendarMonth;
      moveMonth(Number(delta));
      dialog.querySelector(`[data-calendar-month="${delta}"]`)?.focus();
    } else if (event.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    }
  });
  dialog.addEventListener('change', event => {
    if (!event.target.matches('select,input')) return;
    const year = Number(dialog.querySelector('input').value);
    if (!Number.isInteger(year) || year < 100 || year > 9999) { event.target.reportValidity(); return; }
    month = new Date(year, Number(dialog.querySelector('select').value), 1, 12);
    focused = new Date(month);
    render(true);
  });
  dialog.addEventListener('keydown', event => {
    event.stopPropagation(); // Calendar keys must never navigate/delete slides.
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    const day = event.target.closest('[data-calendar-day]');
    if (!day) return;
    if (['PageUp', 'PageDown'].includes(event.key)) {
      event.preventDefault(); moveMonth((event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1), true); return;
    }
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -(focused.getDay() + 6) % 7, End: 6 - (focused.getDay() + 6) % 7 };
    if (!(event.key in offsets)) return;
    event.preventDefault();
    focused = parseDate(day.dataset.calendarDay); focused.setDate(focused.getDate() + offsets[event.key]);
    month = new Date(focused.getFullYear(), focused.getMonth(), 1, 12);
    render(true);
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  documentRef.body.append(dialog);
  render();
  dialog.showModal();
  dialog.style.left = `${Math.max(12, Math.min(rect.right - dialog.offsetWidth, win.innerWidth - dialog.offsetWidth - 12))}px`;
  dialog.style.top = `${Math.max(12, Math.min(rect.bottom + 12, win.innerHeight - dialog.offsetHeight - 12))}px`;
  dialog.querySelector('[tabindex="0"]')?.focus();
}
