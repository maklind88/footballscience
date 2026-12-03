export function renderEmptyDevelopmentSlot({ label, buttonLabel, action = "", defaultValue = "" }) {
  return `<article class="idp-development-slot-empty">
    <h3>${label}</h3>
    ${action
      ? `<button type="button" data-idp-action="${action}" data-idp-action-default="${defaultValue}" aria-label="${buttonLabel} (${label})"><span aria-hidden="true">+</span> ${buttonLabel}</button>`
      : '<span>Not set</span>'}
  </article>`;
}
