const clipBankView = "clip-bank";
const attentionActions = new Map([
  ["Needs Evidence", "evidence"],
  ["Review Due", "review"],
  ["No Active Focus", "new-focus"],
]);

export function getIdpAttentionLink(playerId, status) {
  const params = new URLSearchParams({ workspace: "idp", idpPlayer: playerId });
  if (status === "New Clips To Review") {
    params.set("idpView", clipBankView);
    return { href: `?${params}`, label: "Open Clip Bank" };
  }
  if (!attentionActions.has(status)) return null;
  params.set("idpAttention", status);
  return { href: `?${params}`, label: "Open Player Development" };
}

export function getIdpPlayerRoute(search) {
  const params = new URLSearchParams(search);
  const playerId = params.get("idpPlayer")?.trim();
  if (params.get("workspace") !== "idp" || !playerId || playerId.length > 160) return null;
  if (params.get("idpView") === clipBankView) return { playerId, profileView: clipBankView };
  const status = params.get("idpAttention");
  return { playerId, profileView: "development", status, actionMode: attentionActions.get(status) };
}
