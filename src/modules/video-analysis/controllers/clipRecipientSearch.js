export function bindClipRecipientSearch(container) {
  const search = container?.querySelector('input[type="search"]');
  if (!search) return;
  const list = container.querySelector(".video-analysis-player-clip-share__players");
  const rows = [...list.querySelectorAll("label")];
  const normalize = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  function filter() {
    const query = normalize(search.value).replace(/^#/, "");
    for (const row of rows) {
      row.hidden = !normalize(row.title).includes(query) && row.querySelector("small")?.textContent !== query;
    }
    list.querySelector("[data-no-players]").hidden = rows.some(row => !row.hidden);
    list.scrollTop = 0;
  }
  search.oninput = filter;
  search.onkeydown = event => { if (event.key === "Enter") event.preventDefault(); };
  function reset() {
    search.value = "";
    filter();
  }
  container.addEventListener("click", event => { if (event.target.closest("[data-select-players]")) reset(); });
  container.addEventListener("change", event => { if (event.target.name === "unitGroup") reset(); });
}
