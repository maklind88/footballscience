export async function chooseVideoLibraryDate(page, isoDate) {
  const [year, month] = isoDate.split("-");
  await page.getByRole("button", { name: "Go to date", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Choose a date" });
  const yearInput = picker.getByRole("spinbutton", { name: "Year" });
  if (await yearInput.inputValue() !== year) {
    await yearInput.fill(year);
    await yearInput.press("Tab");
  }
  await picker.getByRole("combobox", { name: "Month" }).selectOption(month);
  await picker.locator(`[data-video-library-picker-day="${isoDate}"]`).click();
}
