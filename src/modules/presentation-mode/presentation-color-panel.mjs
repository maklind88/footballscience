import { escapeLineupHtml as esc } from './presentation-lineup-board.mjs';
const channels = [
  ['text', 'Text', 'Text color', 'data-presentation-active-text-color'],
  ['fill', 'Fill', 'Shape fill color', 'data-presentation-active-shape-fill'],
  ['line', 'Outline', 'Shape line color', 'data-presentation-active-shape-stroke'],
  ['background', 'Slide', 'Slide background color', 'data-presentation-style-field="backgroundColor"'],
];
const palette = [
  ['White','#ffffff'],['Mist','#f1f5f9'],['Silver','#cbd5e1'],['Slate','#94a3b8'],['Grey','#64748b'],['Charcoal','#334155'],['Navy','#0f172a'],['Black','#000000'],
  ['Rose light','#fecdd3'],['Orange light','#fed7aa'],['Yellow light','#fef08a'],['Green light','#bbf7d0'],['Teal light','#99f6e4'],['Blue light','#bfdbfe'],['Violet light','#ddd6fe'],['Pink light','#fbcfe8'],
  ['Red','#ef4444'],['Orange','#f97316'],['Yellow','#eab308'],['Green','#22c55e'],['Teal','#14b8a6'],['Blue','#3b82f6'],['Violet','#8b5cf6'],['Pink','#ec4899'],
  ['Red dark','#991b1b'],['Orange dark','#9a3412'],['Gold','#854d0e'],['Green dark','#166534'],['Teal dark','#115e59'],['Blue dark','#1e40af'],['Violet dark','#5b21b6'],['Pink dark','#9d174d'],
];
const chip = (label, value) => `<button type="button" data-color-choice="${value}" aria-label="${esc(label)} ${value}" aria-pressed="false" title="${esc(label)} · ${value}" style="--color-chip:${value}"></button>`;
export function renderColorPanel(background = '#f1f5f9') {
  return `<div class="presentation-color-library" role="group" aria-label="Color controls">
    <div class="presentation-color-channels" role="group" aria-label="Color target">${channels.map(([id,label])=>`<button type="button" data-color-channel="${id}" aria-pressed="false"><i aria-hidden="true"></i>${label}</button>`).join('')}</div>
    <div class="presentation-color-current">${channels.map(([id,,label,attr])=>`<label data-color-native="${id}" ${id === 'background' ? '' : 'hidden'}><input type="color" ${attr} aria-label="${label}" value="${id === 'background' ? esc(background) : '#f8fafc'}" ${id === 'background' ? '' : 'disabled'}></label>`).join('')}<label class="presentation-color-hex-label"><span data-color-current-label>Slide background</span><input type="text" data-color-hex aria-label="HEX color" value="${esc(background)}" maxlength="7" spellcheck="false" autocomplete="off"></label><button type="button" data-color-apply aria-label="Apply HEX color">Apply</button></div>
    <section class="presentation-color-palette-section"><h3>Theme colors</h3><div class="presentation-color-swatches is-theme" data-color-theme></div></section>
    <section class="presentation-color-palette-section"><h3>Palette</h3><div class="presentation-color-swatches">${palette.map(([name,value])=>chip(name,value)).join('')}</div></section>
    <p class="presentation-color-status" data-color-status role="status"></p>
  </div>`;
}
export function createColorPanel({ getRoot, getContext, applyColor }) {
  let channel = 'background', targetKey = '';
  const panel = () => getRoot()?.querySelector('.presentation-color-library');
  const inputFor = (node, id) => node?.querySelector(`[data-color-native="${id}"] input`);
  function sync() {
    const node = panel(); if (!node) return;
    const context = getContext();
    if (targetKey !== context.key || inputFor(node,channel)?.disabled) {
      targetKey = context.key;
      channel = channels.find(([id]) => !inputFor(node,id)?.disabled)?.[0] || 'background';
    }
    channels.forEach(([id]) => {
      const input = inputFor(node,id), button = node.querySelector(`[data-color-channel="${id}"]`);
      button.hidden = input.disabled;
      button.setAttribute('aria-pressed', String(id === channel));
      button.style.setProperty('--channel-color', input.value);
      node.querySelector(`[data-color-native="${id}"]`).hidden = id !== channel;
    });
    const current = inputFor(node,channel);
    node.querySelector('[data-color-current-label]').textContent = channels.find(([id]) => id === channel)[2];
    node.querySelector('[data-color-hex]').value = current.value.toUpperCase();
    node.querySelector('[data-color-theme]').innerHTML = ['accentColor','textColor','backgroundColor','glowColor'].map((key,i) => chip(['Accent','Text','Background','Glow'][i], context.style[key])).join('');
    node.querySelectorAll('[data-color-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.colorChoice === current.value)));
  }
  function apply(value, focus = '[data-color-hex]') {
    let hex = String(value).trim().toLowerCase();
    if (/^#?[a-f0-9]{3}$/.test(hex)) hex = '#' + hex.replace('#','').split('').map(c=>c+c).join('');
    if (/^[a-f0-9]{6}$/.test(hex)) hex = '#' + hex;
    const node = panel();
    if (!/^#[a-f0-9]{6}$/.test(hex)) {
      node.querySelector('[data-color-status]').textContent = 'Enter a HEX color, for example #2563EB.';
      node.querySelector('[data-color-hex]').setAttribute('aria-invalid','true'); return;
    }
    try { applyColor(channel, hex); }
    catch { panel().querySelector('[data-color-status]').textContent = 'Color could not be saved. Try again.'; return; }
    const menu = getRoot().querySelector('[data-presentation-color-menu]'); menu.open = true;
    sync();
    const next = panel(), current = inputFor(next,channel);
    const saved = (channel === 'text' ? current?.dataset.savedColor : current?.value) === hex;
    next.querySelector('[data-color-hex]').removeAttribute('aria-invalid');
    next.querySelector('[data-color-status]').textContent = !saved ? 'Color could not be saved. Try again.'
      : current.value !== hex ? 'Text color adjusted for contrast.' : '';
    next.querySelector(focus)?.focus({preventScroll:true});
  }
  return {
    sync,
    handle(event) {
      const node = event.target.closest('.presentation-color-library'); if (!node) return false;
      if (event.type === 'click') {
        const target = event.target.closest('[data-color-channel],[data-color-choice],[data-color-apply]');
        if (target?.hasAttribute('data-color-channel')) { channel = target.dataset.colorChannel; sync(); }
        else if (target?.hasAttribute('data-color-choice')) apply(target.dataset.colorChoice, `[data-color-choice="${target.dataset.colorChoice}"]`);
        else if (target?.hasAttribute('data-color-apply')) apply(node.querySelector('[data-color-hex]').value);
      }
      if (event.type === 'input' && event.target.type === 'color') {
        channel = event.target.closest('[data-color-native]').dataset.colorNative;
        apply(event.target.value, `[data-color-native="${channel}"] input`);
      }
      if (event.type === 'keydown') {
        if (event.key === 'Enter' && event.target.matches('[data-color-hex]')) { event.preventDefault(); apply(event.target.value); return true; }
        return false;
      }
      return true;
    },
  };
}
