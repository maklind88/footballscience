// Preferences belong to the signed-in account. Never send the staff directory,
// role, shared workspace settings or a client-selected target user in a save.
export function createSidebarAccount(win) {
  let connection;

  async function getConnection() {
    if (connection) return connection;
    const response = await win.fetch("/api/client-config", {
      cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(8000),
    });
    const config = response.ok && await response.json();
    if (!config?.ok || !config.anonKey || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(config.url)) {
      throw new Error("Account settings unavailable");
    }
    connection = { endpoint: new URL("/auth/v1/user", config.url).href, apikey: config.anonKey };
    return connection;
  }

  return async function readAccount({ userId, teamId }) {
    const store = win.platformAuthStore;
    const auth = store?.getSupabaseClient?.()?.auth;
    if (!auth || store.isDevMode?.()) return null;
    const token = await store.getAccessToken();
    const isOwner = () => store.getCurrentUser()?.id === userId;
    if (!token || !isOwner()) throw new Error("Account unavailable");
    const { data, error } = await auth.getUser(token);
    if (error || data?.user?.id !== userId || !isOwner()) throw new Error("Account changed");
    const field = "fs_sidebar_v1_" + teamId;
    const pins = data.user.user_metadata?.[field];
    if (pins !== undefined && !Array.isArray(pins)) throw new Error("Invalid sidebar preference");

    return {
      pins,
      async save(next, isCurrent) {
        // Use the same verified bearer for the partial PUT. An SDK updateUser
        // would use the latest session and rehydrate every open workspace.
        const { endpoint, apikey } = await getConnection();
        if (!isCurrent() || !isOwner()) throw new Error("Account changed");
        const response = await win.fetch(endpoint, {
          method: "PUT", redirect: "error", credentials: "omit", cache: "no-store",
          headers: { apikey, Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ data: { [field]: next } }), signal: AbortSignal.timeout(10000),
        });
        const saved = response.ok && await response.json();
        if (saved?.id !== userId || JSON.stringify(saved.user_metadata?.[field]) !== JSON.stringify(next)) {
          throw new Error("Sidebar preference not confirmed");
        }
      },
    };
  };
}
