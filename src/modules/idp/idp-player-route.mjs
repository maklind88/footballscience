const clipBankView = "clip-bank";

export function getIdpClipBankHref(playerId) {
  return `?${new URLSearchParams({ workspace: "idp", idpPlayer: playerId, idpView: clipBankView })}`;
}

export function getIdpPlayerRoute(search) {
  const params = new URLSearchParams(search);
  const playerId = params.get("idpPlayer")?.trim();
  if (params.get("workspace") !== "idp" || !playerId || playerId.length > 160) return null;
  return { playerId, profileView: params.get("idpView") === clipBankView ? clipBankView : "development" };
}
