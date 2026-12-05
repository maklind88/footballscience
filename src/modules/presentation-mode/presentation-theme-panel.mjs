import { escapeLineupHtml as esc } from './presentation-lineup-board.mjs';
import { presentationThemeOptions, getPresentationThemeTint, getPresentationThemeFamily, getMatchingPresentationTheme, normalizePresentationSlideStyle } from './presentation-mode-themes.mjs';
const themeOrder = ['whiteboard','clean','recovery','medical','classic','matchday','blueprint','stadium','tactical','filmroom'];
const fields = [['backgroundColor','Background'],['textColor','Text'],['accentColor','Accent'],['glowColor','Tint']];
function palette(style) {
  return `<span class="presentation-theme-palette" aria-hidden="true">${['backgroundColor','textColor','accentColor','glowColor'].map(key=>`<i style="background:${style[key]}"></i>`).join('')}</span>`;
}
function preview(style) {
  return `<span class="presentation-theme-sample" style="--sample-bg:${style.backgroundColor};--sample-tint:${getPresentationThemeTint(style)};--sample-text:${style.textColor};--sample-accent:${style.accentColor}" aria-hidden="true"><b>Team meeting</b><i></i><i></i><em></em></span>`;
}
export function renderThemePanel(style) {
  const match = getMatchingPresentationTheme(style);
  const family = getPresentationThemeFamily(style);
  return `<div class="presentation-theme-popover presentation-menu-panel presentation-theme-library" role="group" aria-label="Slide theme">
    <header class="presentation-menu-header"><div><strong>Theme</strong></div><button type="button" data-presentation-close-menu aria-label="Close Theme menu">×</button></header>
    <div class="presentation-theme-current"><div><span>Current slide</span><strong>${esc(match?.label || 'Custom colors')}</strong></div>${palette(style)}</div>
    <div class="presentation-theme-families" role="group" aria-label="Theme appearance">${['light','dark'].map(id=>`<button type="button" data-theme-family="${id}" aria-pressed="${id === family}">${id === 'light' ? 'Light' : 'Dark'}</button>`).join('')}</div>
    <div class="presentation-theme-gallery">${[...presentationThemeOptions].filter(t=>t.value !== 'custom').sort((a,b)=>themeOrder.indexOf(a.value)-themeOrder.indexOf(b.value)).map(theme=>`<button type="button" data-presentation-theme-preset="${theme.value}" data-theme-group="${getPresentationThemeFamily(theme)}" aria-label="Use ${theme.label} theme" aria-pressed="${match?.value === theme.value}" ${getPresentationThemeFamily(theme) === family ? '' : 'hidden'}>
      ${preview(theme)}<span class="presentation-theme-check" aria-hidden="true">✓</span><span class="presentation-theme-caption"><strong>${theme.label}</strong>${palette(theme)}</span>
    </button>`).join('')}</div>
    <details class="presentation-theme-custom"><summary>Customize colors</summary>
      <div class="presentation-theme-custom-preview">${preview(style)}</div>
      <div class="presentation-theme-fields">${fields.map(([id,label])=>`<label><span>${label}</span><span class="presentation-theme-color-field"><input type="color" data-presentation-style-field="${id}" value="${style[id]}" aria-label="Slide ${label.toLowerCase()} color"><input type="text" data-theme-hex="${id}" aria-label="${label} HEX" value="${style[id].toUpperCase()}" maxlength="7" autocomplete="off" spellcheck="false"></span></label>`).join('')}</div>
      <button type="button" class="presentation-theme-apply" data-theme-apply>Apply colors</button>
    </details>
    <p class="presentation-theme-feedback" role="status" data-theme-status></p>
  </div>`;
}

export function createThemePanel({getRoot, getStyle, applyTheme}) {
  const panel = () => getRoot()?.querySelector('.presentation-theme-library');
  function filter(family) {
    const node = panel();
    node.querySelectorAll('[data-theme-family]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.themeFamily === family)));
    node.querySelectorAll('[data-theme-group]').forEach(button=>{button.hidden=button.dataset.themeGroup !== family;});
  }
  function apply(value, focus) {
    const node = panel(), family = node.querySelector('[data-theme-family][aria-pressed="true"]').dataset.themeFamily;
    const customOpen = node.querySelector('.presentation-theme-custom').open;
    const scroll = node.scrollTop;
    try { applyTheme(value); }
    catch { panel().querySelector('[data-theme-status]').textContent='Theme could not be saved. Try again.'; return; }
    getRoot().querySelector('[data-presentation-theme-menu]').open=true;
    filter(family);
    panel().querySelector('.presentation-theme-custom').open=customOpen;
    panel().scrollTop=scroll;
    panel().querySelector(focus)?.focus({preventScroll:true});
    if (typeof value !== 'string' && getStyle().textColor.toLowerCase() !== value.textColor.toLowerCase()) {
      panel().querySelector('[data-theme-status]').textContent='Text color adjusted to stay readable against the background.';
    }
  }
  function previewColors() {
    const node = panel(), draft = { ...getStyle(), theme: 'custom' };
    for (const [id] of fields) {
      const input = node.querySelector(`[data-theme-hex="${id}"]`);
      let hex = input.value.trim().replace(/^#/, '');
      if (/^[a-f\d]{3}$/i.test(hex)) hex = hex.split('').map(c => c + c).join('');
      if (!/^[a-f\d]{6}$/i.test(hex)) return;
      draft[id] = '#' + hex.toLowerCase();
      input.removeAttribute('aria-invalid');
      node.querySelector(`[data-presentation-style-field="${id}"]`).value = draft[id];
    }
    node.querySelector('.presentation-theme-custom-preview').innerHTML = preview(normalizePresentationSlideStyle(draft));
  }
  function applyColors(focus = '[data-theme-apply]') {
    const node = panel(), value = {theme:'custom'};
    for(const [id] of fields) {
      const input=node.querySelector(`[data-theme-hex="${id}"]`);
      let hex=input.value.trim().replace(/^#/,'');
      if (/^[a-f\d]{3}$/i.test(hex)) hex=hex.split('').map(c=>c+c).join('');
      if (!/^[a-f\d]{6}$/i.test(hex)) {
        input.setAttribute('aria-invalid','true'); input.focus();
        node.querySelector('[data-theme-status]').textContent='Enter a HEX color, for example #2563EB.'; return;
      }
      input.removeAttribute('aria-invalid'); value[id]='#'+hex.toLowerCase();
    }
    apply(value,focus);
  }
  return {handle(event) {
    const node=event.target.closest('.presentation-theme-library'); if(!node) return false;
    if(event.type === 'click') {
      const button=event.target.closest('button');
      if(button?.hasAttribute('data-theme-family')) filter(button.dataset.themeFamily);
      else if(button?.hasAttribute('data-presentation-theme-preset')) apply(button.dataset.presentationThemePreset,`[data-presentation-theme-preset="${button.dataset.presentationThemePreset}"]`);
      else if(button?.hasAttribute('data-theme-apply')) applyColors();
      else if(button?.hasAttribute('data-presentation-close-menu')) return false;
    }
    if(event.type === 'input' && event.target.type === 'color') {
      node.querySelector(`[data-theme-hex="${event.target.dataset.presentationStyleField}"]`).value=event.target.value.toUpperCase();
    }
    if(event.type === 'input' && event.target.matches('[data-theme-hex],input[type="color"]')) previewColors();
    if(event.type === 'change' && event.target.type === 'color') applyColors(`[data-presentation-style-field="${event.target.dataset.presentationStyleField}"]`);
    if(event.type === 'keydown') {
      if(event.key === 'Enter' && event.target.matches('[data-theme-hex]')) {event.preventDefault();applyColors(`[data-theme-hex="${event.target.dataset.themeHex}"]`);return true;}
      return false;
    }
    return true;
  }};
}
