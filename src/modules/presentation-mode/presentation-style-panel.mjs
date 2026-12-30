import { escapeLineupHtml as esc } from './presentation-lineup-board.mjs';
export const presentationTextColors = [['Black','#111827'],['White','#ffffff'],['Blue','#2563eb'],['Red','#dc2626'],['Green','#16a34a'],['Amber','#d97706']];
export const presentationTextSizes = [16,18,20,22,24,26,28,30,32,34,36,40,44,48,52,56,60,64,72,80,88,96,104,112,120,128];
export function renderStylePanel(style) {
  const weights = [["400", "Regular"], ["500", "Medium"], ["700", "Bold"], ["900", "Heavy"]];
  return `<div class="presentation-style-inspector" role="group" aria-label="Style controls">
    <div class="presentation-style-selection" data-style-selection hidden><span class="presentation-style-selection-icon" data-style-selection-icon aria-hidden="true">Aa</span><div><small data-style-selection-kind>Text</small><strong data-style-selection-name></strong></div></div>
    <section class="presentation-style-type" data-style-text hidden><header><h3>Text size</h3><button type="button" data-style-size="" aria-label="Use automatic text size">Auto</button></header>
      <div class="presentation-style-size-stepper"><button type="button" data-style-size-step="-1" aria-label="Decrease text size">−</button><select data-presentation-active-font-size aria-label="Text size"><option value="">Auto</option>${presentationTextSizes.map(n=>`<option value="${n}">${n} pt</option>`).join('')}</select><button type="button" data-style-size-step="1" aria-label="Increase text size">+</button></div>
      <div class="presentation-style-weights" role="group" aria-label="Font weight">
        ${weights.map(([weight, name]) => `<button type="button" data-style-weight="${weight}" style="font-weight:${weight}" aria-pressed="false">${name}</button>`).join("")}
      </div>
      <div class="presentation-style-text-color"><header><h3>Text color</h3><label class="presentation-style-custom-color"><input type="color" data-presentation-active-text-color aria-label="Text color" value="#111827"><span data-style-text-color-value>#111827</span></label></header>
        <div class="presentation-style-text-swatches" role="group" aria-label="Text color presets">${presentationTextColors.map(([name,color])=>`<button type="button" data-style-text-color="${color}" aria-label="${name} text" aria-pressed="false" style="--text-chip:${color}"></button>`).join('')}</div>
      </div>
      <div class="presentation-style-overflow" data-style-overflow hidden><span>Text exceeds its box.</span><button type="button" data-style-fit-box>Fit box to text</button></div>
    </section>
    <section class="presentation-style-opacity" data-style-shape hidden><header><h3>Opacity</h3><output data-presentation-active-shape-opacity-value>--</output></header><input type="range" min="0" max="100" step="5" value="90" data-presentation-active-shape-opacity aria-label="Shape opacity" disabled><div class="presentation-style-opacity-presets">${[25,50,75,100].map(value=>`<button type="button" data-style-opacity="${value}">${value}%</button>`).join('')}</div></section>
    <section class="presentation-style-slide" data-style-slide><button type="button" data-style-slide-toggle aria-expanded="false" aria-label="Slide appearance"><span>Slide appearance</span><span class="presentation-style-palette" aria-hidden="true"><i style="background:${esc(style.backgroundColor)}"></i><i style="background:${esc(style.accentColor)}"></i><i style="background:${esc(style.textColor)}"></i></span><span class="presentation-style-chevron" aria-hidden="true">⌄</span></button><div class="presentation-style-slide-content" data-style-slide-content hidden>
      <div class="presentation-style-slide-preview" aria-hidden="true" style="--preview-bg:${esc(style.backgroundColor)};--preview-accent:${esc(style.accentColor)};--preview-text:${esc(style.textColor)}"><span>Team meeting</span><i></i><b></b><b></b></div>
      <div class="presentation-style-slide-colors">${[['backgroundColor','Background'],['accentColor','Accent']].map(([field,label])=>`<label><input type="color" value="${esc(style[field])}" data-presentation-style-field="${field}" aria-label="Slide ${label.toLowerCase()} color"><span><strong>${label}</strong><small data-style-color-value="${field}">${esc(style[field].toUpperCase())}</small></span></label>`).join('')}</div>
    </div></section><p role="status" data-style-status></p>
  </div>`;
}
export function createStylePanel({getRoot, getContext, applyStyle}) {
  let selectionKey;
  let slideExpanded = true;
  const panel = () => getRoot()?.querySelector('.presentation-style-inspector');
  function sync() {
    const node = panel(); if (!node) return;
    const context = getContext(), size = node.querySelector('[data-presentation-active-font-size]');
    if (selectionKey !== context.key) {
      selectionKey = context.key;
      slideExpanded = !context.text && !context.shape;
    }
    node.dataset.styleHasObject = String(Boolean(context.text || context.shape));
    node.querySelector('[data-style-slide-toggle]').setAttribute('aria-expanded', String(slideExpanded));
    node.querySelector('[data-style-slide-content]').hidden = !slideExpanded;
    size.querySelector('option[value=""]').textContent = context.text && !context.fontSize ? `Auto · ${Math.round(context.renderedSize)} pt` : 'Auto';
    node.querySelector('[data-style-text]').hidden = !context.text;
    node.querySelector('[data-style-overflow]').hidden = !context.textOverflow;
    const color = node.querySelector('[data-presentation-active-text-color]').value;
    node.querySelector('[data-style-text-color-value]').textContent = color.toUpperCase();
    node.querySelectorAll('[data-style-text-color]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.styleTextColor === color)));
    node.querySelector('[data-style-shape]').hidden = !context.shape;
    node.querySelector('[data-style-selection]').hidden = !context.text && !context.shape;
    node.querySelector('[data-style-selection-name]').textContent = context.name;
    node.querySelector('[data-style-selection-kind]').textContent = context.shape ? 'Shape' : context.selected ? 'Selected text' : 'Text';
    node.querySelectorAll('[data-style-weight]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.styleWeight === context.weight)));
    node.querySelector('[data-style-selection-icon]').textContent = context.shape ? '◇' : 'Aa';
    if (size.value !== String(context.fontSize || '')) size.value = context.fontSize || '';
    size.disabled = !context.text;
    const current = Number(size.value) || context.renderedSize;
    node.querySelectorAll('[data-style-size-step]').forEach(button => { button.disabled = !context.text || (Number(button.dataset.styleSizeStep) < 0 ? current <= 16 : current >= 128); });
    node.querySelectorAll('[data-style-size]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.styleSize === size.value)));
    const opacity = node.querySelector('[data-presentation-active-shape-opacity]');
    node.querySelectorAll('[data-style-opacity]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.styleOpacity === opacity.value)));
  }
  function apply(kind,value,focusSelector) {
    try { applyStyle(kind,value); }
    catch { panel().querySelector('[data-style-status]').textContent = 'Style could not be saved. Try again.'; return; }
    getRoot().querySelector('[data-presentation-style-menu]').open = true;
    sync();
    const node = panel();
    node.querySelector('[data-style-status]').textContent = '';
    node.querySelector(focusSelector)?.focus({preventScroll:true});
  }
  return {
    sync,
    handle(event) {
      const node = event.target.closest('.presentation-style-inspector'); if (!node) return false;
      if (event.type === 'click') {
        if (event.target.closest('[data-style-slide-toggle]')) { slideExpanded = !slideExpanded; sync(); return true; }
        const button = event.target.closest('button');
        if (button?.hasAttribute('data-style-weight')) apply('fontWeight',button.dataset.styleWeight,`[data-style-weight="${button.dataset.styleWeight}"]`);
        if (button?.hasAttribute('data-style-text-color')) apply('textColor',button.dataset.styleTextColor,`[data-style-text-color="${button.dataset.styleTextColor}"]`);
        if (button?.hasAttribute('data-style-fit-box')) apply('fitBox','', '[data-presentation-active-font-size]');
        if (button?.hasAttribute('data-style-size')) apply('fontSize',button.dataset.styleSize,`[data-style-size="${button.dataset.styleSize}"]`);
        if (button?.hasAttribute('data-style-opacity')) apply('opacity',button.dataset.styleOpacity,`[data-style-opacity="${button.dataset.styleOpacity}"]`);
        if (button?.hasAttribute('data-style-size-step')) {
          const context = getContext(), current = Number(context.fontSize) || context.renderedSize, direction = Number(button.dataset.styleSizeStep);
          const next = direction > 0 ? presentationTextSizes.find(n=>n>current) : [...presentationTextSizes].reverse().find(n=>n<current);
          if (next) apply('fontSize',next,`[data-style-size-step="${direction}"]`);
        }
      }
      // Keep the native color picker attached while the user chooses a color.
      if (event.type === 'change' && event.target.matches('[data-presentation-active-text-color]')) apply('textColor',event.target.value,'[data-presentation-active-text-color]');
      if (event.type === 'input') {
        if (event.target.matches('[data-presentation-active-font-size]')) apply('fontSize',event.target.value,'[data-presentation-active-font-size]');
        if (event.target.matches('[data-presentation-active-shape-opacity]')) apply('opacity',event.target.value,'[data-presentation-active-shape-opacity]');
        if (event.target.matches('[data-presentation-style-field]')) apply(event.target.dataset.presentationStyleField,event.target.value,`[data-presentation-style-field="${event.target.dataset.presentationStyleField}"]`);
      }
      return true;
    },
  };
}
