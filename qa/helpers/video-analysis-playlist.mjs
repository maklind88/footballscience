export async function confirmNewPlaylist(page) {
  const chooser = page.getByRole("dialog", { name: "Add to playlist", exact: true });
  await chooser.getByRole("button", { name: "New playlist", exact: true }).click();
  await chooser.getByRole("button", { name: /^Create & add/ }).click();
}
