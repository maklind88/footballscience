const equipmentIcons = new Map([
  ["cone", {
    viewBox: "0 0 24 24",
    drawing: `
      <path fill="currentColor" stroke="none" d="M10.8 3h2.4l2 6H8.8l2-6Zm-2.7 8h7.8l2.1 6.5H6L8.1 11Z" />
      <path stroke-width="2.5" d="M4.5 20.5h15" />`,
  }],
  ["mini-goal", {
    viewBox: "0 0 32 23",
    drawing: `
      <path fill="currentColor" fill-opacity=".12" stroke="none" d="M4 19v-6a8 8 0 0 1 8-8h8a8 8 0 0 1 8 8v6Z" />
      <path stroke-width="1.15" stroke-opacity=".5" d="M8 12h16M7 16h18M12 7v12m8-12v12" />
      <path stroke-width="2.2" d="M4 19v-6a8 8 0 0 1 8-8h8a8 8 0 0 1 8 8v6M4 19h24" />`,
  }],
  ["big-goal", {
    viewBox: "0 0 48 25",
    drawing: `
      <path fill="currentColor" fill-opacity=".12" stroke="none" d="M3 22V7h38v15Zm0-15 6-4h35v16l-3 3V7Z" />
      <path stroke-width="1.15" stroke-opacity=".52" d="M8 12h29M8 17h29M12 8v13m7-13v13m7-13v13m7-13v13" />
      <path stroke-width="1.65" stroke-opacity=".76" d="m3 7 6-4h35v16l-3 3M3 22h38m0-15 3-4" />
      <path stroke-width="2.7" d="M3 22V7h38v15" />`,
  }],
  ["mannequin", {
    viewBox: "0 0 19 31",
    drawing: `
      <circle cx="9.5" cy="5.5" r="3.15" fill="currentColor" stroke="none" />
      <path fill="currentColor" fill-opacity=".18" stroke-width="1.9" d="M7 11H12l3.5 3L14 23H5l-1.5-9L7 11Z" />
      <path stroke-width="1.45" d="M7 15h5m-5 3h5" />
      <path stroke-width="1.9" d="M9.5 23v4.5m-5 0h10" />`,
  }],
  ["pole", {
    viewBox: "0 0 13 31",
    drawing: `
      <path stroke-width="2.6" d="M6.5 3v24M2.5 27.5h8" />
      <path stroke-width="1.35" d="M4.5 7h4m-4 7h4" />`,
  }],
  ["gate", {
    viewBox: "0 0 32 23",
    drawing: `
      <path fill="currentColor" fill-opacity=".9" stroke="none" d="M4.4 7h2.2l3 10h-8Zm21 0h2.2l3 10h-8Z" />
      <path stroke-width="2" d="M1.5 19h8m13 0h8" />
      <path stroke-width="1.4" stroke-dasharray="2 2" d="M11 15h10" />`,
  }],
]);

export function renderIdpBoardEquipmentIcon(type) {
  const icon = equipmentIcons.get(type);
  return icon ? `<svg class="idp-board-equipment-icon" data-idp-equipment-icon="${type}" viewBox="${icon.viewBox}" aria-hidden="true" focusable="false"
    fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${icon.drawing}</svg>` : "";
}
