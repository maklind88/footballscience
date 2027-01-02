(() => {
  const DEFAULT_ROLES = ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical", "guest"];
  const ROLE_ALIAS_MAP = Object.freeze({
    "super-admin": "admin",
    "superadmin": "admin",
    "administrator": "admin",
    "platform-admin": "admin",
    "platform owner": "admin",
    "owner": "admin",
    "admin-role": "admin",
  });
  const DEFAULT_CLUB_ID = "club-ncc";
  const DEFAULT_TEAM_ID = "team-ncc-first";
  const SUPABASE_CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js";
  const API_CLIENT_CONFIG = "/api/client-config";
  const API_ADMIN_USERS = "/api/admin-users";
  const API_AUTH_LOGIN = "/api/client-config";
  const PLAYER_PORTAL_SIGN_IN = "Sign in to Player Portal at player.footballscience.xyz.";
  const SESSION_SAVE_ERROR = "Could not save your sign-in on this browser. Try again.";
  const SESSION_RESTORE_ERROR = "Could not verify your saved sign-in. Reload to try again.";
  const ENDED_SESSION_ERRORS = new Set([
    "refresh_token_already_used", "refresh_token_not_found", "session_expired", "session_not_found", "user_banned", "user_not_found",
  ]);
  const API_PROFILE_IMAGE = "/api/profile-image";
  const API_USER_LOOKUP = "/api/user-lookup";
  const API_SEND_RESET = "/api/send-reset";
  const API_APP_STATE = "/api/app-state";
  const API_AUDIT_LOG = "/api/audit-log";
  const API_MEDICAL = "/api/medical";
  const API_SESSION_HISTORY = "/api/session-history";
  const API_PRESENCE = "/api/presence";
  const DATA_SAFETY_MANIFEST_KEY = "football-data-safety-v1";
  const ONLINE_APP_URL = "https://footballscience.xyz/";
  const DEV_AUTH_SESSION_KEY = "football-science-dev-auth-session-v1";
  const DEV_AUTH_PASSWORD = "courage";
  const WORKSPACE_HUB_STATE_KEY = "football-workspace-hub-v3";
  const PLATFORM_STRUCTURE_STATE_KEY = "football-platform-structure-v1";
  const SESSION_PLANNER_STATE_KEY = "football-session-planner-v3";
  const SET_PIECES_ROOM_STATE_KEY = "football-set-pieces-room-v1";
  const TRANSFER_ROOM_STATE_KEY = "football-transfer-room-v1";
  const EMPTY_SET_PIECES_STATE_VALUE = '{"schemaVersion":4,"activePlayId":"","plays":[],"updatedAt":""}';
  const PLAYER_PROFILES_STATE_KEY = "football-player-profiles-v1";
  const MEDICAL_TEAM_STATE_KEY = "football-medical-team-v1";
  const MEDICAL_RECOVERY_MARKER_KEY = `${DATA_SAFETY_MANIFEST_KEY}:medical-recovery`;
  const SCOUTING_STATE_KEY = "football-scouting-v1";
  const CLIENT_CONFIG_CACHE_KEY = "footballscience-client-config-v1";
  const CLIENT_CONFIG_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  const PERIODIZATION_STATE_KEY = "football-periodization-v2";
  const SCHEDULE_STATE_KEY = "football-schedule-v1";
  const HOME_TASKS_STATE_KEY = "football-dashboard-tasks-v1";
  const homeBases = new Map();
  const isHomeDocument = key => typeof key === "string" && key.startsWith("football-dashboard-") && key !== "football-dashboard-chat-v1";
  function rememberHomeBase(key, value, metadata) {
    if (![HOME_TASKS_STATE_KEY, "football-dashboard-news-seen-v1", "football-dashboard-tutorial-prefs-v1"].includes(key)) return;
    homeBases.delete(key);
    if (typeof value === "string" && value.length <= 256 * 1024 && Number.isSafeInteger(metadata?.revision) &&
        metadata.revision > 0 && !metadata.removed) {
      homeBases.set(key, { scope: getCentralReadScope(), value, revision: metadata.revision,
        organizationId: metadata.organizationId, moduleId: metadata.moduleId });
    }
  }
  const GAMEPLAN_STATE_KEY = "football-gameplan-v1";
  const CENTRAL_STATE_KEYS = new Set([
    WORKSPACE_HUB_STATE_KEY,
    PLATFORM_STRUCTURE_STATE_KEY,
    "football-platform-appearance-v1",
    PERIODIZATION_STATE_KEY,
    SCHEDULE_STATE_KEY,
    SESSION_PLANNER_STATE_KEY,
    SET_PIECES_ROOM_STATE_KEY,
    "football-session-exercise-library-v1",
    "football-session-exercise-library-backup-v1",
    "football-session-exercise-library-folders-v1",
    "football-session-exercise-library-folders-backup-v1",
    HOME_TASKS_STATE_KEY,
    "football-dashboard-notification-seen-v1",
    "football-dashboard-tutorial-prefs-v1",
    "football-dashboard-news-seen-v1",
    "football-dashboard-presentation-mode-v1",
    MEDICAL_TEAM_STATE_KEY,
    PLAYER_PROFILES_STATE_KEY,
    SCOUTING_STATE_KEY,
    GAMEPLAN_STATE_KEY,
    TRANSFER_ROOM_STATE_KEY,
    "football-simulator-sequence-v1",
    "football-simulator-sequence-library-v2",
  ]);
  const nativeLocalStorageGetItem = window.Storage?.prototype?.getItem;
  const nativeLocalStorageRemoveItem = window.Storage?.prototype?.removeItem;
  const centralStateValues = new Map();
  let librarySaveBridgePromise = null;
  let librarySaveBridge = null;
  let libraryMaintenance = null;
  function scheduleLibraryMaintenance(entries, metadata, isCurrent) {
    const key = "football-session-exercise-library-v1", backup = "football-session-exercise-library-backup-v1";
    const scope = getCentralReadScope(), client = librarySaveBridge?.client;
    const revision = metadata[key]?.revision;
    const canWrite = name => !isPerformanceSessionActor() && canCurrentUserAutomaticallyWriteCentralStateKey(name);
    if (!scope || authState.devMode || !client || !canWrite(key) || !entries[key] || !revision ||
        !nativeLocalStorageGetItem || !nativeLocalStorageRemoveItem || libraryMaintenance?.running) return;
    const readNative = name => nativeLocalStorageGetItem.call(window.localStorage, name);
    try {
      if (!readNative(backup) || !readNative(key)) return;
    } catch { return; }
    const record = libraryMaintenance = { scope, running: true };
    const options = {
      win: window, scope, client, revision, canWrite, readNative, serverValue: entries[key], serverBackup: entries[backup],
      removeNative: name => nativeLocalStorageRemoveItem.call(window.localStorage, name),
      isCurrent: () => {
        const view = librarySaveBridge.state(key);
        return record === libraryMaintenance && isCurrent() && !authState.devMode && !centralState.hydrating &&
          !centralState.lastError && centralState.metadata[key]?.revision === revision && view?.cached &&
          view.serverBacked && view.pending === false && !view.readDenied && !view.readError && !view.conflicts?.length;
      },
    };
    window.setTimeout(async () => {
      try {
        const { maintainLibraryStorage } = await import("./src/modules/exercise-library/library-storage-maintenance.mjs");
        record.result = await maintainLibraryStorage(options);
      } catch { record.result = { status: "unavailable" }; }
      finally { record.running = false; }
    }, 0);
  }
  function libraryConflictKeys() {
    const user = authState.currentUser;
    if (!librarySaveBridge?.client || !getCentralReadScope() || authState.devMode ||
        authState.isSigningOut || profileReverificationNeeded || user?.status !== "active" ||
        !user.teamId || user.playerOnly || user.id !== authState.session?.user?.id) return [];
    return ["football-session-exercise-library-v1", "football-session-exercise-library-folders-v1"].filter(key => {
      const state = librarySaveBridge.state(key);
      return librarySaveBridge.handles(key) && state?.pending && state.conflicts?.length &&
        !state.readDenied && !state.readError && !state.storageUnavailable &&
        (isPerformanceSessionActor() ? key === "football-session-exercise-library-v1" && canManageSessionWarmUp()
          : canCurrentUserAutomaticallyWriteCentralStateKey(key));
    });
  }
  async function reviewLibraryConflict() {
    const scope = getCentralReadScope(), session = authState.session, keys = libraryConflictKeys();
    const current = () => scope && scope === getCentralReadScope() && session === authState.session &&
      authState.currentUser?.status === "active" && !authState.isSigningOut && !profileReverificationNeeded;
    if (!keys.length) return;
    try {
      const { openLibraryConflictReview } = await import("./src/core/library-conflict-review.mjs");
      if (!current()) return;
      return await openLibraryConflictReview({ win: window, scope, current, keys, client: librarySaveBridge.client,
        // Hydration would schedule a replay of other edits. This review only reads.
        read: async key => {
          const allowed = () => current() && libraryConflictKeys().includes(key);
          if (!allowed()) return null;
          const { ok, payload } = await readCentralStateBatches({ keys: [key], fresh: true, isCurrent: allowed, verifyOnly: true });
          const metadata = payload.metadata[key], value = payload.entries[key];
          if (!allowed() || !ok || payload.deniedKeys.length || payload.absentKeys.length ||
              (isPerformanceSessionActor() && !payload.canManageSessionWarmUp) || metadata?.removed ||
              !Number.isSafeInteger(metadata?.revision) || metadata.revision < 1 || typeof value !== "string") return null;
          return { value, revision: metadata.revision };
        },
      });
    } catch {
      if (current()) return false;
    }
  }
  function getLibrarySaveBridge() {
    if (!librarySaveBridgePromise) librarySaveBridgePromise = import("./src/modules/exercise-library/library-save-bridge.mjs").then(({ createLibrarySaveBridge }) => {
      librarySaveBridge = createLibrarySaveBridge({ win: window, getScope: getCentralReadScope,
        isDevelopment: () => authState.devMode,
        canWrite: key => isPerformanceSessionActor()
          ? key === "football-session-exercise-library-v1" && canManageSessionWarmUp()
          : canCurrentUserAutomaticallyWriteCentralStateKey(key),
        getPending: key => readCentralSyncManifestEntries()[key], syncKey: syncCentralStateKey,
        setCached: setCentralCachedValue, readNative: key => nativeLocalStorageGetItem?.call(window.localStorage, key) });
      centralState.libraryStorageError = "";
      return librarySaveBridge;
    }).catch(() => {
      // A module asset outage must not prevent other modules from loading.
      // Library writes/exports fail explicitly; all original local copies stay.
      librarySaveBridgePromise = null;
      const reason = "Library saving could not initialize. Reconnect and reload before editing.";
      centralState.libraryStorageError = reason;
      const isLibraryKey = key => ["football-session-exercise-library-v1", "football-session-exercise-library-folders-v1",
        "football-session-exercise-library-backup-v1", "football-session-exercise-library-folders-backup-v1"].includes(key);
      librarySaveBridge = { isLibraryKey, prepare: async () => {}, apply: isLibraryKey,
        offline: async () => {}, replay: async () => {}, state: () => ({ storageUnavailable: true, reason }),
        save: async () => ({ saved: false, reason }),
        exportRecovery: async () => { throw new Error(reason); },
      };
      return librarySaveBridge;
    });
    return librarySaveBridgePromise;
  }
  let sessionSaveClientPromise = null;
  let sessionSaveClient = null;
  let sessionBaselineReadScope = "";
  let homeMedicalRead = null;
  const isReadDeferred = key => key === MEDICAL_TEAM_STATE_KEY && Boolean(homeMedicalRead) &&
    homeMedicalRead.scope === getCentralReadScope() && !authState.devMode;
  let sessionWarmUpReadScope = "";
  let reconcilePreparedSessionsOwner;
  let setPiecesSaveClientPromise = null;

  function isPerformanceSessionActor() {
    return normalizeRoleForAuth(authState.currentUser?.role, "guest") === "performance";
  }

  function canManageSessionWarmUp() {
    return Boolean(sessionWarmUpReadScope && sessionWarmUpReadScope === getCentralReadScope() && isPerformanceSessionActor());
  }

  function hasFullSessionJournalAccess() {
    return !isPerformanceSessionActor() && canCurrentUserAutomaticallyWriteCentralStateKey(SESSION_PLANNER_STATE_KEY);
  }

  function getSessionSaveScope() {
    const user = authState.currentUser;
    if (!user?.id || !authState.session?.access_token) return "";
    const unrestricted = hasFullSessionJournalAccess();
    if (!unrestricted && !canManageSessionWarmUp()) return "";
    // Keep a Performance queue separate from operations staged with coach permission.
    const kind = unrestricted ? "sessions-actor-team-v1" : "sessions-warm-up-actor-team-v1";
    return JSON.stringify([kind, user.id, user.clubId || "", user.teamId || ""]);
  }

  function getSessionsOfflineOwner() {
    return !authState.devMode && hasFullSessionJournalAccess() ? getCentralReadScope() : "";
  }
  async function prepareSessionsOffline(date, contextIsCurrent) {
    const owner = getSessionsOfflineOwner();
    const isCurrent = () => Boolean(owner && owner === getSessionsOfflineOwner() && contextIsCurrent?.());
    if (!isCurrent() || window.navigator.onLine === false) throw new Error("Connect to prepare the current session.");
    const [{ prepareSessionsOfflineCode }, access, { trustedSessionsOfflineKeys }] = await Promise.all([
      import("./src/core/sessions-offline-code-prep.mjs"),
      import("./src/core/sessions-offline-access/access.mjs"),
      import("./src/core/sessions-offline-access/trust.mjs"),
    ]);
    if (!Object.keys(trustedSessionsOfflineKeys).length) throw new Error("Offline preparation is unavailable.");
    reconcilePreparedSessionsOwner = access.reconcileSessionsOfflineOwner;
    await prepareSessionsOfflineCode();
    if (!isCurrent()) throw new Error("Account, team or date changed during preparation.");
    return access.prepareSessionsOfflineAccess({
      owner, date, isCurrent, requestGrant: async ({ owner: preparedOwner, date: preparedDate }) => {
        const query = new URLSearchParams({ sessionOfflineGrant: "1", owner: preparedOwner, date: preparedDate });
        const result = await apiRequest(API_APP_STATE + "?" + query, { method: "GET", isCurrent });
        if (!result.ok) throw new Error(result.payload?.reason || "Offline permission could not be verified.");
        return result.payload.grant;
      },
    });
  }

  async function getSessionSaveClient() {
    if (!sessionSaveClientPromise) {
      sessionSaveClientPromise = import("./src/modules/session-planner/session-save-client.mjs").then(({ createSessionSaveClient }) => createSessionSaveClient({
        getScope: getSessionSaveScope, getWorkingScope: getCentralReadScope,
        getLatest: async (expectedScope) => {
          const response = await apiRequest(buildCentralStateReadPath([SESSION_PLANNER_STATE_KEY], { fresh: true }), {
            method: "GET",
            timeoutMs: 10000,
            headers: { "x-footballscience-fresh-state": "1" },
            isCurrent: () => Boolean(expectedScope && expectedScope === getSessionSaveScope()),
          });
          if (!response.ok || expectedScope !== getSessionSaveScope()) return null;
          const transport = await import("./src/modules/session-planner/session-state-transport.mjs");
          await transport.decodeSessionResponse(response.payload);
          if (expectedScope !== getSessionSaveScope()) return null;
          return {
            value: response.payload?.entries?.[SESSION_PLANNER_STATE_KEY] || '{"sessions":{}}',
            metadata: response.payload?.metadata?.[SESSION_PLANNER_STATE_KEY] || {},
          };
        },
        send: async (change, baseRevision, expectedScope) => {
          const transport = await import("./src/modules/session-planner/session-state-transport.mjs");
          const body = JSON.stringify({ key: SESSION_PLANNER_STATE_KEY, baseRevision,
            sessionChange: await transport.encodeSessionTransport(SESSION_PLANNER_STATE_KEY, JSON.stringify(change)) });
          if (new Blob([body]).size > 4 * 1024 * 1024) throw new Error("This exercise exceeds the save limit. Local changes are retained.");
          const response = await apiRequest(`${API_APP_STATE}?sessionTransport=gzip-base64-v1`, {
            method: "POST", body, isCurrent: () => Boolean(expectedScope && expectedScope === getSessionSaveScope()),
          });
          if (response.ok && response.payload?.sessionChange) {
            response.payload.sessionChange = JSON.parse(await transport.decodeSessionTransport(SESSION_PLANNER_STATE_KEY, response.payload.sessionChange));
          }
          return response;
        },
      })).then((client) => { sessionSaveClient = client; return client; });
    }
    return sessionSaveClientPromise;
  }
  function getSetPiecesSaveScope() {
    const user = authState.currentUser;
    if (!user?.id || !authState.session?.access_token || !canCurrentUserAutomaticallyWriteCentralStateKey(SET_PIECES_ROOM_STATE_KEY)) return "";
    const claims = authState.session.user?.app_metadata || {};
    const organizationId = claims.organizationId || claims.organization_id || user.organizationId || "";
    return JSON.stringify(["set-pieces-actor-team-v1", user.id, organizationId, user.clubId || "", user.teamId || ""]);
  }
  async function getSetPiecesSaveClient() {
    if (!setPiecesSaveClientPromise) {
      setPiecesSaveClientPromise = import("./src/modules/set-pieces-room/set-pieces-save-client.mjs")
        .then(({ createSetPiecesSaveClient }) => createSetPiecesSaveClient({
          getScope: getSetPiecesSaveScope,
          getLatest: async (expectedScope) => {
            const response = await apiRequest(buildCentralStateReadPath([SET_PIECES_ROOM_STATE_KEY], { fresh: true }), {
              method: "GET", timeoutMs: 10000,
              headers: { "x-footballscience-fresh-state": "1" },
              isCurrent: () => Boolean(expectedScope && expectedScope === getSetPiecesSaveScope()),
            });
            if (!response.ok || expectedScope !== getSetPiecesSaveScope()) return null;
            return { value: response.payload?.entries?.[SET_PIECES_ROOM_STATE_KEY] || EMPTY_SET_PIECES_STATE_VALUE,
              metadata: response.payload?.metadata?.[SET_PIECES_ROOM_STATE_KEY] || {} };
          },
          send: async (change, baseRevision, expectedScope) => {
            const response = await apiRequest(API_APP_STATE, {
              method: "POST",
              body: JSON.stringify({ key: SET_PIECES_ROOM_STATE_KEY, baseRevision, setPieceChange: change }),
              isCurrent: () => Boolean(expectedScope && expectedScope === getSetPiecesSaveScope()),
            });
            return response;
          },
        }));
    }
    return setPiecesSaveClientPromise;
  }
  const centralStateValueMetadata = new Map();
  const CENTRAL_STATE_LARGE_READ_KEYS = new Set([
    SESSION_PLANNER_STATE_KEY,
    SET_PIECES_ROOM_STATE_KEY,
    MEDICAL_TEAM_STATE_KEY,
    PLAYER_PROFILES_STATE_KEY,
  ]);
  const CENTRAL_STATE_AUTOMATIC_WRITE_ROLES = new Map([
    [MEDICAL_TEAM_STATE_KEY, new Set(["admin", "club-admin", "team-admin", "medical", "performance"])],
    [PLAYER_PROFILES_STATE_KEY, new Set(["admin", "club-admin", "team-admin", "coach", "scout"])],
  ]);
  const CENTRAL_STATE_READ_BATCH_SIZE = 8;
  const RETIRED_CENTRAL_STATE_KEYS = new Set([
    "football-workspace-hub-v1",
    "football-workspace-hub-v2",
    "football-periodization-v1",
    "football-session-planner-v1",
    "football-session-planner-v2",
    "football-dashboard-chat-v1",
    "football-simulator-sequence-library-v1",
    "mak-coaching-platform-users-v1",
    "mak-coaching-platform-session-v1",
  ]);
  const MAX_PROFILE_IMAGE_URL_LENGTH = 1800;
  const MAX_AUTH_ACCESS_TOKEN_LENGTH = 6000;
  const authState = {
    supabase: null,
    session: null,
    currentUser: null,
    users: [],
    roles: [...DEFAULT_ROLES],
    isReady: false,
    isSigningOut: false,
    devMode: false,
    recordIncident(scope, key, diagnosis, recovery, handle) {
      if (!scope || this.devMode || this.isSigningOut) return;
      void import("./src/core/staff-incidents.mjs")
        .then(m => m.recordIncident(window, scope, key, diagnosis, recovery, handle)).catch(() => {});
    },
  };
  const centralState = {
    hydrated: false,
    hydrating: false,
    lastError: "",
    lastWriteError: "",
    lastSyncedAt: "",
    lastFetchedAt: "",
    lastFetchedScope: "",
    lastSavedAt: "",
    lastSavedScope: "",
    localDev: false,
    metadata: {},
  };
  let authRefreshTokenPromise = null;
  let authSessionReadPromise = null;
  let currentUserProfileRefresh = null;
  let profileReverificationNeeded = false;
  let workspacePreviewOwnerId = "";
  let verifiedStorageAdmin = "";
  // A successful form sign-in can precede the shell's event bindings.
  let pendingSignInUserId = "";
  let userCacheRefresh = null;
  let postAuthHydrationTimer = 0;
  let postAuthHydrationRunId = 0;
  let isDuplicateInitialSession = null;
  let pendingCentralHydration = null;
  let activeCentralHydration = null;
  let volatileMedicalRecoveryMarker = "";
  let transferRoomReview = null;
  let transferRoomRetry = null;
  function canRetryTransferRoom(revision, removed) {
    return Boolean(transferRoomRetry?.scope && transferRoomRetry.scope === getCentralReadScope() &&
      transferRoomRetry.revision === revision &&
      (transferRoomRetry.level === "manage" || (!removed && transferRoomRetry.level === "edit")));
  }
  function normalizeRoleForAuth(rawRole, fallback = "coach") {
    if (Array.isArray(rawRole)) {
      return normalizeRoleForAuth(rawRole.find((entry) => typeof entry === "string" && entry.trim()) || "", fallback);
    }
    if (rawRole && typeof rawRole === "object") {
      return normalizeRoleForAuth(rawRole?.role || rawRole?.name || rawRole?.value || "", fallback);
    }
    const role = String(rawRole || "").trim().toLowerCase();
    const mapped = ROLE_ALIAS_MAP[role] || role;
    return DEFAULT_ROLES.includes(mapped) ? mapped : fallback;
  }
  function canCurrentUserAutomaticallyWriteCentralStateKey(key) {
    const allowedRoles = CENTRAL_STATE_AUTOMATIC_WRITE_ROLES.get(String(key || ""));
    if (!allowedRoles) {
      return true;
    }
    return allowedRoles.has(normalizeRoleForAuth(authState.currentUser?.role, "guest"));
  }
  function normalizeProfileImageValue(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    if (raw.startsWith("data:image/")) return raw.length <= 2e6 ? raw : "";
    if (raw.length > MAX_PROFILE_IMAGE_URL_LENGTH) return "";
    try { const parsed = new URL(raw); return /^https?:$/.test(parsed.protocol) ? raw : ""; } catch { return ""; }
  }
  function normalizeAuthUser(user = {}) {
    const meta = user.user_metadata || {};
    const appMeta = user.app_metadata || {};
    const staffDepartment = Object.hasOwn(appMeta, "fs_staff_department") ? appMeta.fs_staff_department : user.staffDepartment;
    const role = appMeta.role === "player-portal" ? "guest" : normalizeRoleForAuth(
      appMeta.role || meta.role || user.role || appMeta.roleHierarchy || meta.roleHierarchy || user.roleHierarchy,
      "coach"
    );
    const status = String(appMeta.status || meta.status || user.status || "active").trim().toLowerCase();
    return {
      id: String(user.id || ""),
      organizationId: String(appMeta.organizationId || appMeta.organization_id || user.organizationId || user.organization_id || "").trim(),
      email: String(user.email || "").toLowerCase(),
      firstName: String(meta.firstName || meta.first_name || user.firstName || user.first_name || "New").trim(),
      lastName: String(meta.lastName || meta.last_name || user.lastName || user.last_name || "User").trim(),
      username:
        String(meta.username || meta.user_name || user.username || user.user_name || user.email || "")
          .split("@", 1)[0]
          .trim()
          .toLowerCase() || "user",
      role: DEFAULT_ROLES.includes(role) ? role : "coach",
      playerOnly: appMeta.role === "player-portal" || user.playerOnly === true,
      ...(user.fsPlayerLibrary === "ncc-first" && { fsPlayerLibrary: "ncc-first" }),
      staffIdentityUnknown: role === "guest" && appMeta.role !== "player-portal" &&
        user.playerOnly !== true && (user.staffIdentityUnknown === true || user.playerOnly !== false),
      title: String(meta.title || user.title || "Coach").trim(),
      // Include undefined so merging a refreshed profile cannot retain an earlier account's assignment.
      staffDepartment,
      departmentSuggestionMissing: user.departmentSuggestionMissing === true,
      department: staffDepartment === "" ? "" : String(meta.department || user.department || "Football").trim(),
      clubId: String(meta.clubId || meta.club_id || user.clubId || user.club_id || DEFAULT_CLUB_ID).trim(),
      clubName: String(meta.clubName || meta.club_name || user.clubName || user.club_name || "North Carolina Courage").trim(),
      teamId: String(meta.teamId || meta.team_id || user.teamId || user.team_id || DEFAULT_TEAM_ID).trim(),
      teamName: String(meta.teamName || meta.team_name || user.teamName || user.team_name || meta.team || user.team || "North Carolina Courage").trim(),
      team: String(meta.team || user.team || meta.teamName || meta.team_name || user.teamName || user.team_name || "North Carolina Courage").trim(),
      status: status === "paused" ? "paused" : "active",
      profileImageUrl: normalizeProfileImageValue(
        meta.profileImageUrl ||
          meta.profile_image_url ||
          meta.avatarUrl ||
          meta.avatar_url ||
          user.profileImageUrl ||
          user.profile_image_url ||
          user.avatarUrl ||
          user.avatar_url ||
          ""
      ),
      createdAt: user.created_at || user.createdAt || new Date().toISOString(),
      updatedAt: user.updated_at || user.updatedAt || "",
      lastSignInAt: user.last_sign_in_at || user.lastSignInAt || "",
    };
  }
  function toFormError(message, isError = false) {
    const loginError = document.getElementById("loginError");
    if (!loginError) {
      return;
    }
    loginError.textContent = message;
    loginError.hidden = !message;
    loginError.classList.toggle("login-error", isError);
    loginError.classList.toggle("login-success", !isError);
  }
  function setLoginBusy(isBusy, message = "") {
    const loginForm = document.getElementById("loginForm");
    const submitButton = loginForm?.querySelector('button[type="submit"]');
    if (!submitButton) {
      return;
    }
    if (!submitButton.dataset.defaultText) {
      submitButton.dataset.defaultText = submitButton.textContent || "Sign in";
    }
    submitButton.disabled = Boolean(isBusy);
    submitButton.textContent = isBusy ? message || "Signing in..." : submitButton.dataset.defaultText;
  }
  function withTimeout(promise, timeoutMs, timeoutMessage) {
    let timeoutId = 0;
    return Promise.race([
      Promise.resolve(promise).finally(() => {
        if (timeoutId) {
          window.clearTimeout(timeoutId);
        }
      }),
      new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(new Error(timeoutMessage || "The request took too long. Try again."));
        }, timeoutMs);
      }),
    ]);
  }
  function isLocalFileHost() {
    return window.location.protocol === "file:";
  }
  function isLocalDevHost() {
    const host = window.location.hostname || "";
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost");
  }
  function isLocalDevelopmentSurface() {
    return isLocalDevHost() && !window.__footballScienceQaForceCentralState;
  }
  function shouldForceCanonicalHost() {
    return false;
  }
  function redirectToCanonicalHost() {
    const nextUrl = `https://footballscience.xyz${window.location.pathname || "/"}${window.location.search || ""}${window.location.hash || ""}`;
    window.location.replace(nextUrl);
  }
  function purgeLegacyLocalAccountStorage() {
    try {
      window.localStorage.removeItem("mak-coaching-platform-users-v1");
      window.localStorage.removeItem("mak-coaching-platform-session-v1");
    } catch {}
  }
  function readCachedClientConfig() {
    try {
      const raw = window.localStorage.getItem(CLIENT_CONFIG_CACHE_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw);
      if (!parsed?.url || !parsed?.anonKey) {
        return null;
      }
      const savedAt = Number(parsed.savedAt);
      if (!Number.isFinite(savedAt) || Date.now() - savedAt > CLIENT_CONFIG_CACHE_MAX_AGE_MS) {
        window.localStorage.removeItem(CLIENT_CONFIG_CACHE_KEY);
        return null;
      }
      return {
        ok: true,
        url: String(parsed.url),
        anonKey: String(parsed.anonKey),
        hasServiceRoleKey: Boolean(parsed.hasServiceRoleKey),
        buildId: parsed.buildId ? String(parsed.buildId) : "",
      };
    } catch {
      return null;
    }
  }
  function writeCachedClientConfig(responsePayload = null) {
    try {
      if (!responsePayload?.url || !responsePayload?.anonKey) {
        return;
      }
      const payload = {
        ok: true,
        url: String(responsePayload.url),
        anonKey: String(responsePayload.anonKey),
        hasServiceRoleKey: Boolean(responsePayload.hasServiceRoleKey),
        buildId: responsePayload.buildId ? String(responsePayload.buildId) : "",
        savedAt: Date.now(),
      };
      window.localStorage.setItem(CLIENT_CONFIG_CACHE_KEY, JSON.stringify(payload));
    } catch {}
  }
  function requestWorkspaceOpen(workspaceId) {
    if (!workspaceId) {
      return;
    }
    window.__pendingWorkspaceId = workspaceId;
    window.dispatchEvent(
      new CustomEvent("platform:open-workspace", {
        detail: { workspaceId },
      })
    );
  }
  function notifyAuthChange(user, initialShell = false) {
    for (const [key, base] of homeBases) if (!user || base.scope !== getCentralReadScope()) homeBases.delete(key);
    if (!user || authState.failedReads?.scope !== getCentralReadScope() ||
        authState.failedReads?.session !== authState.session) authState.failedReads = null;
    if (verifiedStorageAdmin && verifiedStorageAdmin !== storageAdminKey(user)) verifiedStorageAdmin = "";
    if (pendingSignInUserId !== user?.id) pendingSignInUserId = "";
    if (!user || homeMedicalRead?.scope !== getCentralReadScope()) homeMedicalRead = null;
    if (workspacePreviewOwnerId && user?.id !== workspacePreviewOwnerId) workspacePreviewOwnerId = "";
    reconcilePreparedSessionsOwner?.(user ? getSessionsOfflineOwner() : "").catch(() => {});
    window.platformSession = user;
    const detail = initialShell ? { user, initialShell } : { user };
    window.dispatchEvent(new CustomEvent("platform:user-change", { detail }));
  }
  function getDevAuthUsers() {
    return [
      normalizeAuthUser({
        id: "dev-user-mak",
        email: "mak@footballscience.local",
        user_metadata: {
          firstName: "Mak",
          lastName: "Lind",
          username: "mak",
          title: "Head Coach",
          department: "Football",
          clubId: DEFAULT_CLUB_ID,
          clubName: "North Carolina Courage",
          teamId: DEFAULT_TEAM_ID,
          teamName: "North Carolina Courage",
          team: "North Carolina Courage",
        },
        app_metadata: {
          role: "admin",
          status: "active",
        },
        created_at: "2026-01-01T00:00:00.000Z",
      }),
    ];
  }
  function writeDevAuthSession(userId = "") {
    try {
      if (userId) {
        window.localStorage.setItem(DEV_AUTH_SESSION_KEY, userId);
      } else {
        window.localStorage.removeItem(DEV_AUTH_SESSION_KEY);
      }
    } catch {}
  }
  function readDevAuthSessionUserId() {
    try {
      return window.localStorage.getItem(DEV_AUTH_SESSION_KEY) || "";
    } catch {
      return "";
    }
  }
  function initializeDevAuth() {
    authState.devMode = true;
    centralState.localDev = true;
    authState.supabase = null;
    authState.session = null;
    authState.roles = [...DEFAULT_ROLES];
    authState.users = getDevAuthUsers();
    const savedUserId = readDevAuthSessionUserId() || authState.users[0]?.id || "";
    if (savedUserId) {
      setCurrentUserById(savedUserId);
      writeDevAuthSession(savedUserId);
    }
    if (authState.currentUser) {
      showPlatform(authState.currentUser);
    } else {
      showLogin();
      toFormError("Local dev mode: use mak / courage.");
    }
    authState.isReady = true;
  }
  async function signInWithDevAuth(identifier, password) {
    const cleanIdentifier = String(identifier || "").trim().toLowerCase();
    const cleanPassword = String(password || "").trim();
    const user = authState.users.find(
      (candidate) => candidate.username === cleanIdentifier || candidate.email === cleanIdentifier
    );
    if (!user || cleanPassword !== DEV_AUTH_PASSWORD) {
      return { ok: false, reason: "Incorrect local dev username or password." };
    }
    authState.currentUser = user;
    authState.session = null;
    writeDevAuthSession(user.id);
    notifyAuthChange(user);
    return { ok: true };
  }
  async function ensureDomReady() {
    if (document.readyState !== "loading") {
      return;
    }
    await new Promise((resolve) => {
      document.addEventListener("DOMContentLoaded", () => resolve(), { once: true });
    });
  }
  async function loadScript(src) {
    await new Promise((resolve, reject) => {
      const fail = () => reject();
      window.setTimeout(fail, 15000);
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (window.supabase) {
          resolve();
          return;
        }
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", fail, { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = fail;
      document.head.appendChild(script);
    });
  }
  async function readJsonResponse(response, { throwOnReadError = false } = {}) {
    if (!response) {
      return null;
    }
    try {
      const text = await response.text();
      if (!text) {
        return null;
      }
      try {
        return JSON.parse(text);
      } catch {
        return { message: text.slice(0, 400) };
      }
    } catch (error) {
      if (throwOnReadError) throw error;
      return null;
    }
  }
async function getActiveAccessToken() {
  if (authState.session?.access_token) {
    return authState.session.access_token;
  }
  if (!authState.supabase || profileReverificationNeeded || authState.isSigningOut) {
    return null;
  }
  try {
    const { data } = await readSupabaseSession();
    if (profileReverificationNeeded || authState.isSigningOut) {
      return null;
    }
    if (authState.session?.access_token) {
      return authState.session.access_token;
    }
    const session = data?.session || null;
    if (!session?.access_token) {
      return null;
    }
    authState.session = session;
    if (!authState.currentUser?.id || authState.currentUser.id !== session.user?.id) {
      setCurrentUserFromSession(session.user || null);
    }
    return session.access_token;
  } catch (error) {
    console.warn("Supabase session read timed out; using cached session when available.", error);
    return authState.session?.access_token || null;
  }
}
  // After sleep the module timers can resume before the SDK renews the
  // session. Share its normal lookup. Never install credentials here, force
  // rotation, or replay a request. Boot and central writes pin their own token.
  function getModuleAccessToken() {
    const session = authState.session;
    const expiry = Number(session?.expires_at);
    if (!session?.access_token || !Number.isFinite(expiry) || expiry <= 0 || expiry * 1000 > Date.now()) {
      return getActiveAccessToken();
    }
    return readRenewedModuleToken(session.user?.id, getCentralReadScope(), session.access_token);
  }
  async function readRenewedModuleToken(userId, scope, expiredToken) {
    const current = () => scope && scope === getCentralReadScope() && userId && userId === authState.currentUser?.id &&
      authState.currentUser.status === "active" && !authState.isSigningOut && !profileReverificationNeeded;
    if (!authState.supabase || !current()) return null;
    const { data, error } = await readSupabaseSession() || {};
    const session = data?.session;
    if (error || !current() || !session?.access_token || session.access_token === expiredToken || session.user?.id !== userId ||
        authState.session?.user?.id !== userId || session.access_token !== authState.session.access_token ||
        !(Number(authState.session.expires_at) * 1000 > Date.now())) return null;
    return session.access_token;
  }
  function isAuthTokenOversized(token) {
    return String(token || "").length > MAX_AUTH_ACCESS_TOKEN_LENGTH;
  }
  async function refreshAccessToken() {
    if (!authState.supabase) {
      return null;
    }
    if (authRefreshTokenPromise) {
      return authRefreshTokenPromise;
    }
    authRefreshTokenPromise = (async () => {
    try {
      const refreshResult = await withTimeout(
        authState.supabase.auth.refreshSession(),
        12000,
        "Session refresh took too long."
      );
      if (refreshResult?.error) {
        return null;
      }
      const refreshedSession = refreshResult?.data?.session || null;
      if (!refreshedSession?.access_token) {
        return null;
      }
      authState.session = refreshedSession;
      if (!authState.currentUser?.id || authState.currentUser.id !== refreshedSession.user?.id) {
        setCurrentUserFromSession(refreshedSession.user || null);
      }
      return refreshedSession.access_token;
    } catch {
      return null;
    } finally {
      authRefreshTokenPromise = null;
    }
    })();
    return authRefreshTokenPromise;
  }
  async function apiRequest(path, options = {}) {
    // Classify only trusted transport signals. Status zero can also mean that
    // credentials or the team changed; those early exits never imply network loss.
    const failureInfo = (response, transportError = false) => {
      const status = response?.status;
      const diagnosis = status === 401 ? "session" : status === 403 ? "denied"
        : status === 409 || status === 412 ? "conflict"
        : status === 429 || [502, 503, 504].includes(status) ? "busy"
        : status === 408 || (!response && transportError)
          ? (window.navigator?.onLine === false ? "offline" : "network") : "unverified";
      return { diagnosis, ...(response?.headers?.get?.("Retry-After") != null ? { waitForServer: true } : {}) };
    };
    const { timeoutMs = 15000, skipAuth = false, isCurrent, ...fetchOptions } = options || {};
    let accessToken = skipAuth ? null : await getActiveAccessToken();
    if (!skipAuth && accessToken && isAuthTokenOversized(accessToken)) {
      const refreshedToken = await refreshAccessToken();
      accessToken = refreshedToken || accessToken;
    }
    if (isCurrent && !isCurrent()) return { ok: false, status: 0, payload: { reason: "Account or team changed. Local changes were retained." } };
    if (!skipAuth && accessToken && isAuthTokenOversized(accessToken)) {
      await signOut();
      return {
        ok: false,
        status: 0,
        payload: {
          reason: "Your session was too large and has been reset. Sign in again and try again.",
        },
      };
    }
    const headers = new Headers(fetchOptions.headers || {});
    if (accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    let response = null;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId =
      controller && timeoutMs > 0
        ? window.setTimeout(() => {
            controller.abort();
          }, timeoutMs)
        : 0;
    try {
      response = await fetch(path, {
        ...fetchOptions,
        headers,
        credentials: "omit",
        cache: "no-store",
        signal: fetchOptions.signal || controller?.signal,
      });
      // Fetch resolves at headers. Keep the same deadline through the entire body.
      if (isCurrent && !isCurrent()) return { ok: false, status: 0, payload: { reason: "Account or team changed. Local changes were retained." } };
      const payload = await readJsonResponse(response, { throwOnReadError: true });
      if (isCurrent && !isCurrent()) return { ok: false, status: 0, payload: { reason: "Account or team changed. Local changes were retained." } };
      return {
        ok: response.ok,
        status: response.status,
        ...(!response.ok ? failureInfo(response) : {}),
        payload: payload || {},
      };
    } catch (error) {
      return {
        ok: false,
        // Keep HTTP decisions such as 401 even if the server never finishes the body.
        status: response?.status || 0,
        ...failureInfo(response, error?.name === "TypeError" || error?.name === "AbortError"),
        payload: {
          reason:
            error?.name === "AbortError"
              ? "Request timed out. Try again."
              : error?.message || "Network error. Try again.",
        },
      };
    } finally {
      if (timeoutId) {
        window.clearTimeout(timeoutId);
      }
    }
  }
  function isCentralStateKey(key) {
    return CENTRAL_STATE_KEYS.has(String(key || ""));
  }
  function shouldRemoveLocalCentralStateKey(key) {
    const normalizedKey = String(key || "");
    return isCentralStateKey(normalizedKey) || RETIRED_CENTRAL_STATE_KEYS.has(normalizedKey);
  }
  function collectCentralLocalStateEntries() {
    const entries = {};
    try {
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        if (isCentralStateKey(key) && !librarySaveBridge?.isLibraryKey(key) && getCentralCachedValueInfo(key).source !== "central-readonly-baseline") {
          entries[key] = window.localStorage.getItem(key) ?? "";
        }
      }
    } catch {
      return {};
    }
    return entries;
  }
  function buildCentralStateReadBatches() {
    const largeBatches = Array.from(CENTRAL_STATE_LARGE_READ_KEYS)
      .filter((key) => CENTRAL_STATE_KEYS.has(key))
      .map((key) => [key]);
    const remainingKeys = Array.from(CENTRAL_STATE_KEYS)
      .filter((key) => !CENTRAL_STATE_LARGE_READ_KEYS.has(key));
    const remainingBatches = [];
    for (let index = 0; index < remainingKeys.length; index += CENTRAL_STATE_READ_BATCH_SIZE) {
      remainingBatches.push(remainingKeys.slice(index, index + CENTRAL_STATE_READ_BATCH_SIZE));
    }
    return [...largeBatches, ...remainingBatches];
  }
  function buildCentralStateReadPath(keys = [], options = {}) {
    const query = new URLSearchParams();
    query.set("keys", keys.join(","));
    if (options.homeDate && keys.length === 1 && keys[0] === MEDICAL_TEAM_STATE_KEY) {
      query.set("homeMedical", "availability-v1");
      query.set("homeDate", options.homeDate);
    }
    if (options.forceApply || options.fresh) {
      query.set("fresh", "1");
    }
    if (keys.includes(SESSION_PLANNER_STATE_KEY) && typeof DecompressionStream === "function") {
      query.set("sessionTransport", "gzip-base64-v1");
    }
    return `${API_APP_STATE}?${query.toString()}`;
  }
  async function readCentralStateBatches(options = {}) {
    const batches = options.keys ? [options.keys] : buildCentralStateReadBatches();
    const started = Date.now();
    const fetchBatch = (keys, timeoutMs) =>
      apiRequest(buildCentralStateReadPath(keys, options), {
        method: "GET",
        isCurrent: options.isCurrent,
        timeoutMs,
        headers: options.forceApply || options.fresh ? { "x-footballscience-fresh-state": "1" } : undefined,
      }).then((response) => ({ keys, response }), (error) => ({ keys,
        response: { ok: false, status: 0, payload: { reason: error?.message || "Central read failed." } } }));
    const responses = [];
    let cursor = 0;
    // Ordinary wake-ups must leave room for interactive requests and saves.
    // Keep startup and explicit reads on their existing critical path.
    async function worker() {
      while (cursor < batches.length) {
        const index = cursor++;
        if (options.isCurrent?.() === false) return;
        responses[index] = await fetchBatch(batches[index], 10000);
      }
    }
    await Promise.all(Array.from({ length: options.background ? Math.min(4, batches.length) : batches.length }, worker));
    if (options.isCurrent?.() === false) return { ok: false, payload: {} };
    // Retry just the interrupted GET before applying any data. Never re-run the
    // hydration, seed, an explicit conflict read, a write or an entire failed platform.
    const failed = responses.filter(item => !item.response.ok);
    const failure = failed[0]?.response;
    let retry;
    if (failed.length === 1 && (options.initialHome || options.keys || options.background) && !options.forceApply &&
        !options.verifyOnly && !failure.waitForServer && (failure.diagnosis === "network" ||
          (failure.diagnosis === "busy" && failure.status !== 429)) && options.isCurrent?.() &&
        Date.now() - started < 8000 && window.navigator?.onLine !== false && !window.document?.hidden) {
      await new Promise(resolve => window.setTimeout(resolve, 350 + Math.floor(Math.random() * 250)));
      const budget = 10000 - (Date.now() - started);
      if (budget > 1000 && budget <= 10000 && options.isCurrent() && window.navigator?.onLine !== false && !window.document?.hidden) {
        const retried = await fetchBatch(failed[0].keys, budget);
        retry = { keys: failed[0].keys, diagnosis: failure.diagnosis };
        failed[0].response = retried.response;
      }
    }
    const sessionTransport = await import("./src/modules/session-planner/session-state-transport.mjs");
    const combined = { ok: true, status: 200,
      payload: { entries: {}, metadata: {}, absentKeys: [], deniedKeys: [], readKeys: [], failedKeys: [] } };
    for (const { keys, response } of responses) {
      let failure = !response.ok ? response.payload?.reason || "Central read failed." : "";
      if (!failure && (response.payload?.ok === false || !response.payload?.entries ||
          typeof response.payload.entries !== "object" || Array.isArray(response.payload.entries))) {
        failure = "Central response did not contain a verified read.";
      }
      if (!failure) {
        try { await sessionTransport.decodeSessionResponse(response.payload); }
        catch (error) { failure = error?.message || "Central response could not be decoded."; }
      }
      if (!failure && response.payload.homeMedical !== undefined) {
        const summary = keys.length === 1 && keys[0] === MEDICAL_TEAM_STATE_KEY &&
          options.parseHomeMedical?.(response.payload, options.homeDate);
        if (summary) {
          combined.payload.homeMedical = summary;
          continue; // Does not establish an editable baseline or clear an existing record.
        }
        failure = "Medical availability could not be verified.";
      }
      if (failure) {
        const diagnosis = response.diagnosis || "unverified";
        // A simultaneous access failure must not be masked by a transient error.
        if (!combined.diagnosis || ["busy", "network", "offline"].includes(combined.diagnosis) ||
            ["session", "denied", "conflict"].includes(diagnosis)) {
          combined.diagnosis = diagnosis;
        }
        if (response.waitForServer || [401, 403, 409, 412, 429].includes(response.status)) combined.waitForServer = true;
        combined.ok = false;
        combined.status = response.status || 0;
        combined.payload.reason ||= failure;
        combined.payload.failedKeys.push(...keys);
        continue;
      }
      if (keys.includes(SESSION_PLANNER_STATE_KEY) || keys.includes("football-session-exercise-library-v1")) {
        const verified = response.payload.canManageSessionWarmUp === true;
        combined.payload.canManageSessionWarmUp = combined.payload.canManageSessionWarmUp !== false && verified;
      }
      // Only a successful requested batch may replace or revoke its own read views.
      if (keys.includes(TRANSFER_ROOM_STATE_KEY)) combined.payload.transferRoomRetry = response.payload.transferRoomRetry;
      combined.payload.readKeys.push(...keys);
      for (const key of keys) {
        if (typeof response.payload?.entries?.[key] === "string") combined.payload.entries[key] = response.payload.entries[key];
        if (response.payload?.metadata?.[key]) combined.payload.metadata[key] = response.payload.metadata[key];
        if (Array.isArray(response.payload?.deniedKeys) && response.payload.deniedKeys.includes(key)) {
          combined.payload.deniedKeys.push(key);
        }
        if (Array.isArray(response.payload?.absentKeys) && response.payload.absentKeys.includes(key)) {
          combined.payload.absentKeys.push(key);
        }
      }
    }
    if (retry) combined.retry = retry;
    return combined;
  }
  function readCentralSyncManifestEntries() {
    try {
      const raw = window.localStorage.getItem(DATA_SAFETY_MANIFEST_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed?.entries && typeof parsed.entries === "object" ? parsed.entries : {};
    } catch {
      return {};
    }
  }
  function hasCentralHydrationRevisionRegression(pendingEntry = {}, metadataEntry = {}) {
    const centralRevision = Number(metadataEntry?.revision);
    const manifestServerRevision = Number(pendingEntry?.serverRevision);
    return (
      Number.isInteger(centralRevision) &&
      centralRevision > 0 &&
      Number.isInteger(manifestServerRevision) &&
      manifestServerRevision > centralRevision
    );
  }
  function isStorageQuotaError(error) {
    return (
      error?.name === "QuotaExceededError" ||
      error?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      Number(error?.code) === 22 ||
      Number(error?.code) === 1014 ||
      /quota/i.test(String(error?.message || ""))
    );
  }
  function medicalRecoveryGeneration(entry = {}) {
    return JSON.stringify([entry.hash || "", entry.writes || 0, entry.updatedAt || "", entry.deletedAt || ""]);
  }
  function reconcileTransferRoomRead(key, entry, value, metadata) {
    transferRoomReview = null;
    const scope = getCentralReadScope();
    const base = entry.pendingBaseRevision ?? entry.serverRevision;
    const revision = metadata.revision;
    if (!scope || entry.principalScope !== scope || entry.deletedAt || entry.localWritePrepared ||
        !Number.isSafeInteger(base) || base < 0 || !Number.isSafeInteger(revision) || revision <= base ||
        revision < Math.max(Number(entry.serverRevision) || 0, Number(centralState.metadata[key]?.revision) || 0)) return;
    const raw = nativeLocalStorageGetItem?.call(window.localStorage, key);
    const local = parseCentralObjectStateValue(raw), team = parseCentralObjectStateValue(value);
    const isPlan = plan => plan?.schemaVersion === 2 && Array.isArray(plan.teams) &&
      [plan.settings, plan.squadPlans, plan.targetPlans, plan.accessByTeam].every(part =>
        part && typeof part === "object" && !Array.isArray(part));
    if (!isPlan(local) || !isPlan(team)) return;
    // The API stamps updatedAt. Older clients also saved two view choices.
    // Compare every other field, including permissions, drafts and nested timestamps.
    const viewFields = ["updatedAt", "activeTab", "activeTargetProfileRecordId"];
    const fields = [...new Set([...Object.keys(local), ...Object.keys(team)])].filter(field =>
      !viewFields.includes(field) && !centralJsonEquals(JSON.stringify(local[field]), JSON.stringify(team[field])));
    if (fields.length) {
      const labels = { settings: "settings", squadPlans: "squad plans", scenarios: "scenarios", scenarioDraft: "scenario draft",
        targetPlans: "target plans", targetSnapshots: "target profiles", dismissedTargetIds: "removed targets",
        auditEvents: "history", accessByTeam: "access", teams: "teams", windows: "windows" };
      const sections = [...new Set(fields.map(field => Object.hasOwn(labels, field) ? labels[field] : "other fields"))];
      transferRoomReview = { scope, generation: medicalRecoveryGeneration(entry), sections };
      return;
    }
    const cached = getCentralCachedValue(key);
    if (cached !== undefined && cached !== raw) return;
    clearCentralPendingSyncFlag(key, metadata, { entry, value: raw });
    if (readCentralSyncManifestEntries()[key]?.pendingCentralSync === false &&
        centralState.lastWriteError.startsWith("Stale transfer-room data ")) centralState.lastWriteError = "";
  }
  function hasMedicalRecoverySeparation() {
    try {
      const manifest = JSON.parse(window.localStorage.getItem(DATA_SAFETY_MANIFEST_KEY) || "null");
      const entry = manifest?.entries?.[MEDICAL_TEAM_STATE_KEY];
      // A read-only actor must never fall back to a pending clinical draft, even before hydration.
      if (entry?.pendingCentralSync && !canCurrentUserAutomaticallyWriteCentralStateKey(MEDICAL_TEAM_STATE_KEY)) return true;
      const marker = window.localStorage.getItem(MEDICAL_RECOVERY_MARKER_KEY) || volatileMedicalRecoveryMarker;
      if (!marker) return false;
      if (!entry) return true;
      const owner = JSON.parse(marker);
      if (owner.readScope && owner.readScope !== getCentralReadScope()) return true;
      // The previous generation still exists if a replacement's manifest commit failed.
      if (owner.incompleteReplacement && owner.generation === medicalRecoveryGeneration(entry)) return true;
      if (entry.principalScope && entry.principalScope === getCentralReadScope()) return false;
      return Boolean(entry.pendingCentralSync && (
        marker === medicalRecoveryGeneration(entry) || owner.generation === medicalRecoveryGeneration(entry)
      ));
    } catch { return true; }
  }
  function preserveMedicalRecoverySeparation(entry) {
    const generation = medicalRecoveryGeneration(entry);
    if (generation !== medicalRecoveryGeneration(readCentralSyncManifestEntries()[MEDICAL_TEAM_STATE_KEY])) {
      throw new Error("Medical recovery changed during loading. Retry the central read.");
    }
    const previous = JSON.parse(window.localStorage.getItem(MEDICAL_RECOVERY_MARKER_KEY) || "null");
    const marker = previous?.readScope ? JSON.stringify({ generation, readScope: previous.readScope,
      ...(previous.incompleteReplacement && previous.generation === generation ? { incompleteReplacement: true } : {}) }) : generation;
    volatileMedicalRecoveryMarker = marker;
    window.localStorage.setItem(MEDICAL_RECOVERY_MARKER_KEY, marker);
    if (window.localStorage.getItem(MEDICAL_RECOVERY_MARKER_KEY) !== marker || !hasMedicalRecoverySeparation()) {
      throw new Error("Medical recovery separation could not be preserved.");
    }
  }
  function getCentralCachedValue(key) {
    const normalizedKey = String(key || "");
    // Late startup/render callbacks cannot reopen Medical data after sign-out.
    if (normalizedKey === MEDICAL_TEAM_STATE_KEY && !getCentralReadScope()) return "{}";
    const info = centralStateValueMetadata.get(normalizedKey);
    if (info?.source !== "central-readonly-baseline" && (hasForeignPendingGeneration(normalizedKey) ||
        (normalizedKey === MEDICAL_TEAM_STATE_KEY && hasMedicalRecoverySeparation()))) return "{}";
    if (info?.readScope && info.readScope !== getCentralReadScope()) return "{}";
    return centralStateValues.has(normalizedKey) ? centralStateValues.get(normalizedKey) : undefined;
  }
  function getCentralReadScope() {
    const user = authState.currentUser;
    const claims = authState.session?.user?.app_metadata || {};
    const organizationId = claims.organizationId || claims.organization_id || user?.organizationId || "";
    if (authState.devMode && user?.id) {
      // Local development has no remote team authority; keep its user's own local workspace coherent.
      return JSON.stringify(["local-development", user.id, organizationId]);
    }
    return user?.id && authState.session?.access_token
      ? JSON.stringify([user.id, organizationId, user.clubId || "", user.teamId || "", user.role]) : "";
  }
  function hasForeignPendingGeneration(key) {
    // Sessions owns its account-bound recovery in the durable session journal.
    if (key === "football-session-planner-v3") return false;
    const entry = readCentralSyncManifestEntries()[key];
    if (entry?.pendingCentralSync && !entry.principalScope && key === SCOUTING_STATE_KEY) return true;
    return Boolean(entry?.pendingCentralSync && entry.principalScope && entry.principalScope !== getCentralReadScope());
  }
  function getCentralCachedValueInfo(key) {
    const normalizedKey = String(key || "");
    if ((normalizedKey === MEDICAL_TEAM_STATE_KEY && !getCentralReadScope()) ||
        (centralStateValueMetadata.get(normalizedKey)?.source !== "central-readonly-baseline" &&
        (hasForeignPendingGeneration(normalizedKey) || (normalizedKey === MEDICAL_TEAM_STATE_KEY && hasMedicalRecoverySeparation())))) {
      return { value: "{}", source: "central-readonly-baseline", durable: false, serverBacked: false, canEdit: false };
    }
    if (!centralStateValues.has(normalizedKey)) {
      return { value: undefined, source: "", durable: false, serverBacked: false };
    }
    return {
      value: getCentralCachedValue(normalizedKey),
      source: "local-write",
      durable: true,
      serverBacked: false,
      ...(centralStateValueMetadata.get(normalizedKey) || {}),
      canEdit: centralStateValueMetadata.get(normalizedKey)?.allowExplicitWrite === true &&
        centralStateValueMetadata.get(normalizedKey)?.readScope === getCentralReadScope() &&
        Boolean(getCentralReadScope()) && !centralState.hydrating && canCurrentUserAutomaticallyWriteCentralStateKey(normalizedKey),
    };
  }
  function setCentralCachedValue(key, value, options = {}) {
    const normalizedKey = String(key || "");
    if (!isCentralStateKey(normalizedKey) || typeof value !== "string") {
      return false;
    }
    centralStateValues.set(normalizedKey, value);
    centralStateValueMetadata.set(normalizedKey, {
      source: options.source || "local-write",
      durable: options.durable !== false,
      serverBacked: Boolean(options.serverBacked),
      ...(options.sessionViewToken ? { sessionViewToken: options.sessionViewToken } : {}),
      ...(options.sessionOnlyPendingOperationId !== undefined ? { sessionOnlyPendingOperationId: options.sessionOnlyPendingOperationId } : {}),
      ...(options.readScope ? { readScope: options.readScope } : {}),
      ...(options.allowExplicitWrite ? { allowExplicitWrite: true } : {}),
    });
    return true;
  }
  function removeCentralCachedValue(key) {
    const normalizedKey = String(key || "");
    centralStateValueMetadata.delete(normalizedKey);
    return centralStateValues.delete(normalizedKey);
  }
  function clearMissingCentralReadViews(entries, absentKeys = [], readKeys = null, deniedKeys = []) {
    const pendingEntries = readCentralSyncManifestEntries();
    const readScope = getCentralReadScope();
    for (const key of new Set([...centralStateValues.keys(), MEDICAL_TEAM_STATE_KEY])) {
      if (readKeys && !readKeys.includes(key)) continue;
      const view = centralStateValueMetadata.get(key);
      if (readScope && view?.readScope === readScope && view.serverBacked && !view.durable &&
          ["central-read-budget", "central-hydration"].includes(view.source) &&
          !pendingEntries[key]?.pendingCentralSync && !pendingEntries[key]?.localWritePrepared &&
          !Object.hasOwn(entries, key) && (absentKeys.includes(key) || deniedKeys.includes(key))) {
        removeCentralCachedValue(key);
        setCentralCacheFallbackState(key, false);
        delete centralState.metadata[key];
        continue;
      }
      if (readScope && key !== "football-session-planner-v3" &&
          (key !== MEDICAL_TEAM_STATE_KEY || !hasMedicalRecoverySeparation()) &&
          pendingEntries[key]?.pendingCentralSync && pendingEntries[key].principalScope === readScope &&
          centralStateValueMetadata.get(key)?.source === "central-readonly-baseline" &&
          (Object.prototype.hasOwnProperty.call(entries, key) || absentKeys.includes(key))) {
        // A fresh authorized read releases the foreign view, never the owner's pending disk generation.
        removeCentralCachedValue(key);
        delete centralState.metadata[key];
        continue;
      }
      if (getCentralCachedValueInfo(key).source === "central-readonly-baseline" &&
          !Object.prototype.hasOwnProperty.call(entries, key)) {
        // Read revocation must not expose or seed the private recovery copy on disk.
        setCentralCachedValue(key, "{}", {
          source: "central-readonly-baseline", durable: false, serverBacked: true, readScope: getCentralReadScope(),
          allowExplicitWrite: key === MEDICAL_TEAM_STATE_KEY && canCurrentUserAutomaticallyWriteCentralStateKey(key),
        });
        centralState.metadata[key] = { revision: 0 };
      }
    }
  }
  function setCentralCacheFallbackState(key, isFallback) {
    const fallbackKeys = new Set(centralState.cacheFallbackKeys || []);
    if (isFallback) {
      fallbackKeys.add(key);
    } else {
      fallbackKeys.delete(key);
    }
    centralState.cacheFallbackKeys = Array.from(fallbackKeys);
  }
  // Only server reads have a quota fallback. The general hydration flag
  // also covers restoration and history operations which can fail for real.
  let cachingReadKey = "";
  function writeCentralReadCache(key, value) {
    cachingReadKey = key;
    try { window.localStorage.setItem(key, value); }
    finally { cachingReadKey = ""; }
  }
  const largeMedicalRead = (key, value) => key === MEDICAL_TEAM_STATE_KEY &&
    typeof value === "string" && value.length * 2 >= 4 * 1024 * 1024;
  function useBudgetedRead(key, value, readScope) {
    setCentralCachedValue(key, value, { source: "central-read-budget", durable: false, serverBacked: true, readScope });
    setCentralCacheFallbackState(key, false);
  }
  // Leave space for edits and save metadata. This is an admission budget for
  // new, large server projections only, not an estimate of browser quota.
  function exceedsReadCacheBudget(key, value, metadata, scope, needsMemoryRead) {
    if (!needsMemoryRead || !scope || authState.devMode || metadata?.removed ||
        !Number.isSafeInteger(metadata?.revision) || metadata.revision <= 0) return false;
    try {
      const storage = window.localStorage;
      const read = name => nativeLocalStorageGetItem.call(storage, name);
      if (read(key) !== null) return false;
      const manifest = JSON.parse(read(DATA_SAFETY_MANIFEST_KEY) ?? '{"entries":{}}');
      if (!manifest?.entries || typeof manifest.entries !== "object" || Array.isArray(manifest.entries)) return false;
      const entry = manifest.entries[key];
      const cached = getCentralCachedValueInfo(key);
      if (entry?.pendingCentralSync || entry?.localWritePrepared || entry?.deletedAt ||
          (entry?.principalScope && entry.principalScope !== scope) || entry?.serverRevision > metadata.revision ||
          (cached.source && !["central-hydration", "central-read-budget", "central-acknowledgement"].includes(cached.source)) ||
          (cached.readScope && cached.readScope !== scope) ||
          (key === MEDICAL_TEAM_STATE_KEY && (hasMedicalRecoverySeparation() || read(MEDICAL_RECOVERY_MARKER_KEY)))) return false;
      return needsMemoryRead(key, value, storage, read) && read(key) === null && getCentralReadScope() === scope;
    } catch { return false; } // An unavailable estimate leaves the normal cache path intact.
  }
  function cacheCentralStateValue(key, value, metadata, needsMemoryRead) {
    const readScope = metadata && getCentralReadScope();
    if (exceedsReadCacheBudget(key, value, metadata, readScope, needsMemoryRead)) {
      useBudgetedRead(key, value, readScope);
      return false;
    }
    try {
      writeCentralReadCache(key, value);
      setCentralCachedValue(key, value, { source: "central-hydration", durable: true, serverBacked: true,
        ...(metadata?.revision > 0 && readScope ? { readScope } : {}) });
      setCentralCacheFallbackState(key, false);
      return true;
    } catch (error) {
      if (!isStorageQuotaError(error)) {
        throw error;
      }
      // A failed cache refresh is never proof that the previous copy is disposable.
      setCentralCachedValue(key, value, { source: "central-hydration", durable: false, serverBacked: true, readScope: getCentralReadScope() });
      setCentralCacheFallbackState(key, true);
      return false;
    }
  }
  function scheduleVerifiedReadMaintenance(entries, metadata, scope, isCurrent) {
    if (!scope || !nativeLocalStorageRemoveItem || authState.devMode) return;
    window.setTimeout(async () => {
      try {
        const { releaseVerifiedReads } = await import("./src/core/verified-read-maintenance.mjs");
        await releaseVerifiedReads({ win: window, entries, metadata, scope,
          isCurrent: () => isCurrent() && !centralState.hydrating && !centralState.lastError && !centralState.lastWriteError,
          read: key => nativeLocalStorageGetItem.call(window.localStorage, key),
          verify: window.footballScienceDataSafety?.verifyReadHistory,
          release: ({ key, value }) => {
            nativeLocalStorageRemoveItem.call(window.localStorage, key);
            if (nativeLocalStorageGetItem.call(window.localStorage, key) === null) useBudgetedRead(key, value, scope);
          },
        });
      } catch { /* Keep existing cache when exclusive access or read-back cannot be verified. */ }
    }, 3500);
  }
  function scheduleMedicalReadMaintenance(server, revision, scope, isCurrent) {
    const key = MEDICAL_TEAM_STATE_KEY;
    if (!largeMedicalRead(key, server) || authState.devMode || !nativeLocalStorageRemoveItem) return;
    const cache = getCentralCachedValueInfo(key);
    if (!cache.durable || !cache.serverBacked || cache.readScope !== scope || !largeMedicalRead(key, cache.value)) return;
    const value = cache.value;
    const current = () => {
      const view = getCentralCachedValueInfo(key);
      return isCurrent() && !centralState.hydrating && !centralState.lastError && !centralState.lastWriteError &&
        !volatileMedicalRecoveryMarker && !hasMedicalRecoverySeparation() && canCurrentUserAutomaticallyWriteCentralStateKey(key) &&
        centralState.metadata[key]?.revision === revision && view.readScope === scope && view.durable &&
        view.serverBacked && view.source === "central-hydration" && view.value === value;
    };
    window.setTimeout(async () => {
      try {
        if (!current() || (value !== server && !centralJsonEquals(stripCentralStateLocalUiFields(value, MEDICAL_LOCAL_UI_FIELDS),
          stripCentralStateLocalUiFields(server, MEDICAL_LOCAL_UI_FIELDS)))) return;
        const { releaseMedicalReadCache } = await import("./src/core/medical-read-cache.mjs");
        await releaseMedicalReadCache({ win: window, key, scope, revision, value, isCurrent: current,
          read: name => nativeLocalStorageGetItem.call(window.localStorage, name),
          remove: name => nativeLocalStorageRemoveItem.call(window.localStorage, name),
          useMemory: () => {
            useBudgetedRead(key, value, scope);
            window.footballScienceDataSafety?.refreshStatus?.();
          },
        });
      } catch { /* A failed check leaves the server read available. */ }
    }, 0);
  }
  function shouldRecoverMedicalCentralState(key, pendingEntry = {}, metadataEntry = {}, options = {}) {
    return (
      key === MEDICAL_TEAM_STATE_KEY &&
      (
        Boolean(pendingEntry?.pendingCentralSync) ||
        Boolean(options.forceApply) ||
        (Boolean(options.fresh) && hasCentralHydrationRevisionRegression(pendingEntry, metadataEntry))
      )
    );
  }
  function shouldRecoverSessionPlannerCentralState(key, pendingEntry = {}, metadataEntry = {}, options = {}) {
    return (
      key === SESSION_PLANNER_STATE_KEY &&
      (
        Boolean(options.forceApply) ||
        (
          !pendingEntry?.pendingCentralSync &&
          Boolean(options.fresh) &&
          hasCentralHydrationRevisionRegression(pendingEntry, metadataEntry)
        )
      )
    );
  }
  // Each Staff identity receives its own access projection, even at the same revision.
  function workspaceProjectionChanged(key, localValue, centralValue) {
    if (key !== PLAYER_PROFILES_STATE_KEY && key !== WORKSPACE_HUB_STATE_KEY) return false;
    const local = parseCentralObjectStateValue(localValue);
    const server = parseCentralObjectStateValue(centralValue);
    if (!local || !server) return false;
    if (key === WORKSPACE_HUB_STATE_KEY) {
      return Boolean(server.workspaceAccess) && !centralJsonEquals(
        JSON.stringify(local.workspaceAccess ?? null), JSON.stringify(server.workspaceAccess)
      );
    }
    const visible = state => !state.academyRestricted && Array.isArray(state.academy?.members);
    const restricted = state => state.academyRestricted === true && !state.academy;
    return (visible(local) && restricted(server)) || (restricted(local) && visible(server)) ||
      (visible(local) && visible(server) && !centralJsonEquals(
        JSON.stringify(local.academyMeals ?? null), JSON.stringify(server.academyMeals ?? null)
      ));
  }
  function shouldApplyCentralStateEntry(key, pendingEntry = {}, metadataEntry = {}, centralValue = "", options = {}) {
    if (pendingEntry.localWritePrepared) return false;
    // A present server value is never a receipt for a pending deletion, even on forced recovery.
    if (pendingEntry.pendingCentralSync && pendingEntry.deletedAt) return false;
    if (key === SESSION_PLANNER_STATE_KEY &&
        getCentralCachedValueInfo(key).source === "session-journal-pending") return false;
    if (key === SESSION_PLANNER_STATE_KEY && pendingEntry?.pendingCentralSync &&
        getCentralCachedValueInfo(key).source === "central-pending-baseline") return false;
    const incomingRevision = Number(metadataEntry?.revision);
    const appliedRevision = Number(centralState.metadata?.[key]?.revision);
    const localValue = window.localStorage.getItem(key);
    const hasLocalValue = localValue !== null;
    const allowsAuthoritativeRevisionRecovery =
      shouldRecoverMedicalCentralState(key, pendingEntry, metadataEntry, options) ||
      shouldRecoverSessionPlannerCentralState(key, pendingEntry, metadataEntry, options);
    if (
      Number.isInteger(incomingRevision) &&
      incomingRevision > 0 &&
      Number.isInteger(appliedRevision) &&
      appliedRevision >= incomingRevision &&
      hasLocalValue &&
      typeof centralValue === "string" &&
      localValue !== centralValue &&
      !allowsAuthoritativeRevisionRecovery
    ) {
      if (appliedRevision !== incomingRevision || pendingEntry.pendingCentralSync ||
          Number(pendingEntry.serverRevision) > incomingRevision ||
          !workspaceProjectionChanged(key, localValue, centralValue)) return false;
    }
    const retainPendingEdit = (isHomeDocument(key) || key === GAMEPLAN_STATE_KEY ||
      key === PLAYER_PROFILES_STATE_KEY || key === SCOUTING_STATE_KEY ||
      key === PERIODIZATION_STATE_KEY || key === SCHEDULE_STATE_KEY) && pendingEntry.pendingCentralSync;
    if (options.forceApply && !retainPendingEdit) {
      return true;
    }
    if (
      shouldRecoverMedicalCentralState(key, pendingEntry, metadataEntry, options) ||
      shouldRecoverSessionPlannerCentralState(key, pendingEntry, metadataEntry, options)
    ) {
      return true;
    }

    const centralRevision = Number(metadataEntry?.revision);
    const manifestServerRevision = Number(pendingEntry?.serverRevision);
    const hasCentralRevision = Number.isInteger(centralRevision) && centralRevision > 0;
    const hasManifestRevision = Number.isInteger(manifestServerRevision) && manifestServerRevision > 0;

    if (
      hasCentralRevision &&
      hasManifestRevision &&
      centralRevision < manifestServerRevision &&
      hasLocalValue
    ) {
      return false;
    }

    if (!pendingEntry?.pendingCentralSync) {
      return true;
    }
    const centralHash = String(metadataEntry.hash || "").trim();
    const localPendingHash = String(pendingEntry.hash || "").trim();
    const centralMatchesLocal =
      typeof centralValue === "string" &&
      hasLocalValue &&
      (centralValue === localValue || (key === SCHEDULE_STATE_KEY && centralJsonEquals(
        stripCentralStateLocalUiFields(centralValue, SCHEDULE_LOCAL_UI_FIELDS),
        stripCentralStateLocalUiFields(localValue, SCHEDULE_LOCAL_UI_FIELDS)
      )));
    return centralMatchesLocal || Boolean(centralHash && localPendingHash && centralHash === localPendingHash);
  }
  function scoutingSharedContent(value) {
    const state = parseCentralObjectStateValue(value);
    if (!state) return null;
    // Only the selections preserved by preserveScoutingTransientUiState are local.
    for (const field of ["activeTab", "selectedRecordId", "profileTab", "profileRoleProfileId"]) delete state[field];
    if (state.shadowXi && typeof state.shadowXi === "object") delete state.shadowXi.selectedSlotId;
    return JSON.stringify(state);
  }
  function reconcilePendingScoutingRead(entry, metadata, value) {
    const key = SCOUTING_STATE_KEY;
    const base = entry.pendingBaseRevision ?? entry.serverRevision;
    if (!entry.principalScope || entry.principalScope !== getCentralReadScope() ||
        entry.localWritePrepared || entry.deletedAt || !Number.isSafeInteger(base) || base < 0 ||
        !Number.isSafeInteger(metadata.revision) ||
        metadata.revision < Math.max(entry.serverRevision || 0, centralState.metadata[key]?.revision || 0)) return;
    const local = nativeLocalStorageGetItem?.call(window.localStorage, key);
    if (typeof local !== "string") return;
    // Another tab can have saved the draft after this tab cached an older view.
    // Reading the verified owner's disk copy must also drive the next render.
    const cached = getCentralCachedValueInfo(key);
    if (cached.value !== undefined && cached.value !== local) {
      if (!cached.durable || (cached.readScope && cached.readScope !== entry.principalScope)) return;
      removeCentralCachedValue(key);
    }
    if (metadata.revision <= base) return;
    const draft = scoutingSharedContent(local);
    const server = scoutingSharedContent(value);
    if (!draft || !server || !centralJsonEquals(draft, server)) return;
    // The disk copy stays untouched. Only a read of this same generation can act as a lost receipt.
    const errorPrefix = "Stale scouting data was not saved";
    if (clearCentralPendingSyncFlag(key, metadata, { entry, value: local, errorPrefix }) &&
        centralState.lastWriteError?.startsWith(errorPrefix)) {
      centralState.lastWriteError = "";
    }
  }
  function clearCentralPendingSyncFlag(key, metadataEntry = {}, expectedGeneration = null) {
    try {
      const raw = window.localStorage.getItem(DATA_SAFETY_MANIFEST_KEY);
      const manifest = raw ? JSON.parse(raw) : null;
      const entry = manifest?.entries?.[key];
      if (!entry?.pendingCentralSync || entry.localWritePrepared) {
        return;
      }
      if (expectedGeneration && (
        medicalRecoveryGeneration(entry) !== medicalRecoveryGeneration(expectedGeneration.entry) ||
        entry.principalScope !== expectedGeneration.entry.principalScope ||
        entry.principalScope !== getCentralReadScope() ||
        entry.pendingBaseRevision !== expectedGeneration.entry.pendingBaseRevision ||
        nativeLocalStorageGetItem?.call(window.localStorage, key) !== expectedGeneration.value
      )) return;
      const acknowledgedRevision = Number(metadataEntry?.revision);
      const currentRevision = Number(entry.serverRevision);
      entry.pendingCentralSync = false;
      if (Number.isInteger(acknowledgedRevision) && acknowledgedRevision > 0) {
        entry.serverRevision =
          Number.isInteger(currentRevision) && currentRevision > acknowledgedRevision
            ? currentRevision
            : acknowledgedRevision;
      }
      const errorPrefix = key === "football-transfer-room-v1" ? "Stale transfer-room data " : expectedGeneration?.errorPrefix;
      if (!errorPrefix || String(manifest.lastCentralError).startsWith(errorPrefix)) {
        manifest.lastCentralError = "";
      }
      manifest.lastCentralSyncedAt = new Date().toISOString();
      window.localStorage.setItem(DATA_SAFETY_MANIFEST_KEY, JSON.stringify(manifest));
      return true;
    } catch {}
  }
  function reconcileCentralTombstones(absentKeys = [], metadata = {}) {
    const pending = readCentralSyncManifestEntries();
    for (const key of absentKeys) {
      const entry = pending[key], receipt = metadata[key];
      const base = Number(entry?.pendingBaseRevision ?? entry?.serverRevision);
      if (!isCentralStateKey(key) || !entry?.pendingCentralSync || entry.localWritePrepared || !entry.deletedAt ||
          entry.principalScope !== getCentralReadScope() || receipt?.removed !== true ||
          !Number.isInteger(base) || base < 0 || !Number.isInteger(receipt.revision) || receipt.revision <= base ||
          receipt.revision < Math.max(Number(entry.serverRevision) || 0, Number(centralState.metadata[key]?.revision) || 0) ||
          nativeLocalStorageGetItem?.call(window.localStorage, key) !== null) continue;
      clearCentralPendingSyncFlag(key, receipt, { entry, value: null });
      const persisted = readCentralSyncManifestEntries()[key];
      if (persisted?.pendingCentralSync === false && medicalRecoveryGeneration(persisted) === medicalRecoveryGeneration(entry) &&
          persisted.principalScope === entry.principalScope && persisted.serverRevision === receipt.revision) {
        centralState.metadata[key] = receipt;
      }
    }
  }
  function persistCentralHydrationRevisions(revisionEntries = [], options = {}) {
    if (!Array.isArray(revisionEntries) || !revisionEntries.length) {
      return;
    }
    try {
      const raw = window.localStorage.getItem(DATA_SAFETY_MANIFEST_KEY);
      const manifest = raw ? JSON.parse(raw) : null;
      if (!manifest?.entries || typeof manifest.entries !== "object") {
        return;
      }
      let changed = false;
      revisionEntries.forEach(([key, metadataEntry, pendingEntry = {}]) => {
        const entry = manifest.entries[key];
        const revision = Number(metadataEntry?.revision);
        const currentRevision = Number(entry?.serverRevision);
        const acceptAuthoritativeRevision =
          Boolean(options.fresh || options.forceApply) &&
          (
            shouldRecoverMedicalCentralState(key, pendingEntry, metadataEntry, options) ||
            shouldRecoverSessionPlannerCentralState(key, pendingEntry, metadataEntry, options)
          );
        if (
          !entry ||
          !Number.isInteger(revision) ||
          revision <= 0 ||
          (
            !acceptAuthoritativeRevision &&
            Number.isInteger(currentRevision) &&
            currentRevision >= revision
          )
        ) {
          return;
        }
        entry.serverRevision = revision;
        changed = true;
      });
      if (changed) {
        window.localStorage.setItem(DATA_SAFETY_MANIFEST_KEY, JSON.stringify(manifest));
      }
    } catch {}
  }
  function clearResolvedCentralHydrationError() {
    try {
      const raw = window.localStorage.getItem(DATA_SAFETY_MANIFEST_KEY);
      const manifest = raw ? JSON.parse(raw) : null;
      if (!manifest || typeof manifest !== "object") {
        return;
      }
      const hasPendingCentralSync = Object.values(manifest.entries || {})
        .some((entry) => entry?.pendingCentralSync);
      if (hasPendingCentralSync || !manifest.lastCentralError) {
        return;
      }
      manifest.lastCentralError = "";
      manifest.lastCentralSyncedAt = new Date().toISOString();
      window.localStorage.setItem(DATA_SAFETY_MANIFEST_KEY, JSON.stringify(manifest));
    } catch {}
  }
  function resolveCentralHydrationMetadata(key, metadataEntry = {}, pendingEntry = {}, currentEntry = {}, options = {}) {
    const incomingRevision = Number(metadataEntry?.revision);
    if (
      Number.isInteger(incomingRevision) &&
      incomingRevision > 0 &&
      Boolean(options.fresh || options.forceApply) &&
      (
        shouldRecoverMedicalCentralState(key, pendingEntry, metadataEntry, options) ||
        shouldRecoverSessionPlannerCentralState(key, pendingEntry, metadataEntry, options)
      )
    ) {
      return { ...metadataEntry, revision: incomingRevision };
    }
    const manifestRevision = Number(pendingEntry?.serverRevision);
    const currentRevision = Number(currentEntry?.revision);
    const highestRevision = Math.max(
      Number.isInteger(incomingRevision) && incomingRevision > 0 ? incomingRevision : 0,
      Number.isInteger(manifestRevision) && manifestRevision > 0 ? manifestRevision : 0,
      Number.isInteger(currentRevision) && currentRevision > 0 ? currentRevision : 0
    );
    if (highestRevision === currentRevision) {
      return { ...currentEntry };
    }
    return {
      ...metadataEntry,
      ...(highestRevision ? { revision: highestRevision } : {}),
    };
  }
  function getCentralStateBaseRevision(metadata = {}) {
    const revision = Number(metadata?.revision);
    return Number.isInteger(revision) && revision >= 0 ? revision : 0;
  }
  const CENTRAL_STATE_MEDIA_FIELDS = [
    "photoUrl",
    "sourceUrl",
    "profileImageUrl",
    "avatarUrl",
    "imageUrl",
    "portraitUrl",
  ];
  function parseCentralObjectStateValue(value) {
    try {
      const parsed = JSON.parse(String(value || ""));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  const SCHEDULE_LOCAL_UI_FIELDS = ["selectedYear", "selectedMonthIndex", "selectedDate", "viewMode", "overviewSpan"];
  const PERIODIZATION_LOCAL_UI_FIELDS = ["selectedYear", "selectedMonthIndex", "selectedDate"];
  const SESSION_PLANNER_LOCAL_UI_FIELDS = ["selectedDate"];
  const MEDICAL_LOCAL_UI_FIELDS = ["selectedDate", "selectedPlayerId"];
  const PERIODIZATION_FIELD_META_KEY = "fieldUpdatedAt";
  const PERIODIZATION_SCALAR_FIELDS = [
    "seasonPhase",
    "daySchedule",
    "matchDay",
    "sessionType",
    "nutritionPlan",
    "physicalLoad",
    "pitchSize",
    "preTrainingVideo",
    "preTrainingNotes",
    "psychologicalFocus",
    "psychologicalNotes",
    "mainFocus",
    "gkFocus",
    "warmUp",
    "block1",
    "block2",
    "block3",
    "block4",
    "sessionNotes",
    "sessionPlanLink",
    "sessionVideoLink",
    "sessionGpsReportLink",
  ];
  const PERIODIZATION_MULTI_FIELDS = ["matchPhases", "subPhases", "teamPrinciples", "miniGamePrinciples"];
  const PERIODIZATION_FIELD_SET = new Set([...PERIODIZATION_SCALAR_FIELDS, ...PERIODIZATION_MULTI_FIELDS]);
  function mergeCentralStateLocalUiFields(localValue, centralValue, fields) {
    const localState = parseCentralObjectStateValue(localValue);
    const centralStateValue = parseCentralObjectStateValue(centralValue);
    if (!localState || !centralStateValue) {
      return { value: centralValue, changed: false };
    }
    let changed = false;
    const mergedState = { ...centralStateValue };
    fields.forEach((field) => {
      if (!Object.prototype.hasOwnProperty.call(localState, field)) {
        return;
      }
      if (mergedState[field] !== localState[field]) {
        changed = true;
      }
      mergedState[field] = localState[field];
    });
    return {
      value: changed ? JSON.stringify(mergedState) : centralValue,
      changed: false,
    };
  }
  function stripCentralStateLocalUiFields(value, fields) {
    const state = parseCentralObjectStateValue(value);
    if (!state) {
      return value;
    }
    let changed = false;
    const sharedState = { ...state };
    fields.forEach((field) => {
      if (!Object.prototype.hasOwnProperty.call(sharedState, field)) {
        return;
      }
      delete sharedState[field];
      changed = true;
    });
    return changed ? JSON.stringify(sharedState) : value;
  }
  function centralJsonEquals(left, right) {
    const sorted = (_, value) => value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value;
    try { return JSON.stringify(JSON.parse(left), sorted) === JSON.stringify(JSON.parse(right), sorted); }
    catch { return false; }
  }
  function normalizePeriodizationCentralMultiValue(value) {
    const rawValues = Array.isArray(value) ? value : String(value ?? "").split("|");
    return [...new Set(rawValues.map((item) => String(item).trim()).filter(Boolean))];
  }
  function normalizePeriodizationCentralDay(day = {}) {
    const normalized = {};
    PERIODIZATION_SCALAR_FIELDS.forEach((field) => {
      const value = String(day?.[field] ?? "").trim();
      normalized[field] = field === "matchDay" && value.toUpperCase() === "N/A" ? "" : value;
    });
    PERIODIZATION_MULTI_FIELDS.forEach((field) => {
      normalized[field] = normalizePeriodizationCentralMultiValue(day?.[field]);
    });
    const fieldUpdatedAt = {};
    if (day?.[PERIODIZATION_FIELD_META_KEY] && typeof day[PERIODIZATION_FIELD_META_KEY] === "object") {
      Object.entries(day[PERIODIZATION_FIELD_META_KEY]).forEach(([field, timestampValue]) => {
        if (!PERIODIZATION_FIELD_SET.has(field)) {
          return;
        }
        const timestamp = new Date(timestampValue || 0).getTime();
        if (Number.isFinite(timestamp) && timestamp > 0) {
          fieldUpdatedAt[field] = new Date(timestamp).toISOString();
        }
      });
    }
    if (Object.keys(fieldUpdatedAt).length) {
      normalized[PERIODIZATION_FIELD_META_KEY] = fieldUpdatedAt;
    }
    return normalized;
  }
  function getPeriodizationCentralFieldUpdatedAtMs(day = {}, field = "") {
    const timestamp = new Date(day?.[PERIODIZATION_FIELD_META_KEY]?.[field] || 0).getTime();
    return Number.isFinite(timestamp) ? timestamp : 0;
  }
  function isEmptyPeriodizationCentralValue(value) {
    if (Array.isArray(value)) {
      return value.length === 0;
    }
    return String(value ?? "").trim() === "";
  }
  function mergePeriodizationCentralDay(localDay = {}, centralDay = {}) {
    const local = normalizePeriodizationCentralDay(localDay);
    const central = normalizePeriodizationCentralDay(centralDay);
    const merged = { ...central };
    const mergedMeta = {
      ...(central[PERIODIZATION_FIELD_META_KEY] || {}),
      ...(local[PERIODIZATION_FIELD_META_KEY] || {}),
    };
    PERIODIZATION_FIELD_SET.forEach((field) => {
      const localTimestamp = getPeriodizationCentralFieldUpdatedAtMs(local, field);
      const centralTimestamp = getPeriodizationCentralFieldUpdatedAtMs(central, field);
      if (localTimestamp && (!centralTimestamp || localTimestamp >= centralTimestamp)) {
        merged[field] = Array.isArray(local[field]) ? [...local[field]] : local[field];
        mergedMeta[field] = new Date(localTimestamp).toISOString();
        return;
      }
      if (centralTimestamp && (!localTimestamp || centralTimestamp > localTimestamp)) {
        merged[field] = Array.isArray(central[field]) ? [...central[field]] : central[field];
        mergedMeta[field] = new Date(centralTimestamp).toISOString();
        return;
      }
      if (isEmptyPeriodizationCentralValue(central[field]) && !isEmptyPeriodizationCentralValue(local[field])) {
        merged[field] = Array.isArray(local[field]) ? [...local[field]] : local[field];
      }
    });
    if (Object.keys(mergedMeta).length) {
      merged[PERIODIZATION_FIELD_META_KEY] = mergedMeta;
    }
    return normalizePeriodizationCentralDay(merged);
  }
  function mergePeriodizationCentralStateValues(localValue, centralValue) {
    const localState = parseCentralObjectStateValue(localValue);
    const centralStateValue = parseCentralObjectStateValue(centralValue);
    if (!localState || !centralStateValue) {
      return { value: centralValue, changed: false };
    }
    const localDays = localState.days && typeof localState.days === "object" && !Array.isArray(localState.days)
      ? localState.days
      : {};
    const centralDays = centralStateValue.days && typeof centralStateValue.days === "object" && !Array.isArray(centralStateValue.days)
      ? centralStateValue.days
      : {};
    const mergedDays = {};
    const dateValues = new Set([...Object.keys(centralDays), ...Object.keys(localDays)]);
    dateValues.forEach((dateValue) => {
      if (centralDays[dateValue] && localDays[dateValue]) {
        mergedDays[dateValue] = mergePeriodizationCentralDay(localDays[dateValue], centralDays[dateValue]);
        return;
      }
      if (centralDays[dateValue]) {
        mergedDays[dateValue] = normalizePeriodizationCentralDay(centralDays[dateValue]);
        return;
      }
      if (localDays[dateValue]) {
        mergedDays[dateValue] = normalizePeriodizationCentralDay(localDays[dateValue]);
      }
    });
    const mergedState = { ...centralStateValue, days: mergedDays };
    PERIODIZATION_LOCAL_UI_FIELDS.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(localState, field)) {
        mergedState[field] = localState[field];
      }
    });
    const mergedValue = JSON.stringify(mergedState);
    return { value: mergedValue, changed: mergedValue !== centralValue };
  }
  function getCentralStateRecordMergeKey(record = {}) {
    const id = String(record?.id || record?.userId || record?.playerId || "").trim();
    if (id) {
      return `id:${id}`;
    }
    const name = String(record?.name || record?.fullName || "").trim().toLowerCase();
    return name ? `name:${name}` : "";
  }
  function preserveCentralStateMediaFields(record = {}, fallbackRecord = {}) {
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      return { record, changed: false };
    }
    let changed = false;
    const mergedRecord = CENTRAL_STATE_MEDIA_FIELDS.reduce((merged, field) => {
      const currentValue = String(merged?.[field] || "").trim();
      const fallbackValue = String(fallbackRecord?.[field] || "").trim();
      if (!currentValue && fallbackValue) {
        changed = true;
        return { ...merged, [field]: fallbackValue };
      }
      return merged;
    }, record);
    return { record: mergedRecord, changed };
  }
  function mergeCentralStateMediaValues(localValue, centralValue) {
    const localState = parseCentralObjectStateValue(localValue);
    const centralStateValue = parseCentralObjectStateValue(centralValue);
    if (!localState || !centralStateValue || !Array.isArray(localState.players) || !Array.isArray(centralStateValue.players)) {
      return { value: centralValue, changed: false };
    }
    const localPlayersByKey = new Map();
    localState.players.forEach((player) => {
      const key = getCentralStateRecordMergeKey(player);
      if (key) {
        localPlayersByKey.set(key, player);
      }
    });
    let changed = false;
    const mergedPlayers = centralStateValue.players.map((centralPlayer) => {
      const key = getCentralStateRecordMergeKey(centralPlayer);
      const localPlayer = key ? localPlayersByKey.get(key) : null;
      if (!localPlayer) {
        return centralPlayer;
      }
      const merged = preserveCentralStateMediaFields(centralPlayer, localPlayer);
      changed = changed || merged.changed;
      return merged.record;
    });
    if (!changed) {
      return { value: centralValue, changed: false };
    }
    return {
      value: JSON.stringify({ ...centralStateValue, players: mergedPlayers }),
      changed: true,
    };
  }
  const mergeCentralMedicalStateValues = window.createCentralMedicalStateMerger({ parseCentralObjectStateValue, preserveCentralStateMediaFields });
  function sanitizeWorkspaceHubStateValue(value) {
    const state = parseCentralObjectStateValue(value);
    if (!state) {
      return value;
    }
    const { activeWorkspaceId, ...sharedState } = state;
    return JSON.stringify(sharedState);
  }
  // Return true when a pending edit must stay untouched or has already
  // been confirmed. Only a stable, unresolved edit goes to the existing merger.
  function stopMedicalRecovery(pendingEntry, metadataEntry, value, options) {
    const key = MEDICAL_TEAM_STATE_KEY;
    // A read may outlive an edit, even one with identical bytes. Never
    // merge or acknowledge the replacement with the earlier read.
    const original = options.pendingBeforeRead?.[key];
    if (!original?.pendingCentralSync || original.principalScope !== getCentralReadScope() ||
        original.principalScope !== pendingEntry.principalScope || original.localWritePrepared ||
        pendingEntry.localWritePrepared || original.deletedAt ||
        original.pendingBaseRevision !== pendingEntry.pendingBaseRevision ||
        medicalRecoveryGeneration(original) !== medicalRecoveryGeneration(pendingEntry)) return true;
    const local = nativeLocalStorageGetItem?.call(window.localStorage, key);
    const revision = metadataEntry.revision;
    const cached = getCentralCachedValueInfo(key);
    if (cached.value !== undefined && cached.value !== local) {
      // The durable edit may belong to another tab. Only retire a
      // replaceable server view here, never a local or memory-only edit.
      if (!cached.serverBacked || !cached.durable || typeof local !== "string" ||
          (cached.readScope && cached.readScope !== original.principalScope)) return true;
      removeCentralCachedValue(key);
    }
    // The accepted document already contains this edit. Running the
    // recovery merger would re-sort plans and POST a spurious version.
    if (typeof local === "string" && original.writes > 0 && original.hash &&
        Number.isSafeInteger(original.pendingBaseRevision) && original.pendingBaseRevision >= 0 &&
        Number.isSafeInteger(revision) && revision > original.pendingBaseRevision &&
        revision >= Math.max(pendingEntry.serverRevision || 0, centralState.metadata[key]?.revision || 0) &&
        !metadataEntry.removed && !options.deniedKeys?.includes(key) && !options.absentKeys?.includes(key) &&
        centralJsonEquals(stripCentralStateLocalUiFields(local, MEDICAL_LOCAL_UI_FIELDS),
          stripCentralStateLocalUiFields(value, MEDICAL_LOCAL_UI_FIELDS))) {
      clearCentralPendingSyncFlag(key, metadataEntry, { entry: original, value: local, errorPrefix: "Medical " });
      return true;
    }
    return false;
  }
  async function applyCentralStateEntries(entries = {}, metadata = {}, options = {}) {
    const normalizedEntries = Object.fromEntries(
      Object.entries(entries || {}).filter(([key, value]) => isCentralStateKey(key) && typeof value === "string")
    );
    const incomingMetadata = Object.entries(metadata || {}).reduce((normalized, [key, value]) => {
      if (isCentralStateKey(key) && value && typeof value === "object") {
        normalized[key] = value;
      }
      return normalized;
    }, {});
    const hasSessionRead = !options.readKeys || options.readKeys.includes(SESSION_PLANNER_STATE_KEY);
    const sessionScope = hasSessionRead ? getSessionSaveScope() : "";
    const sessionClient = hasSessionRead ? await getSessionSaveClient() : null;
    const { preserveSessionSaveLocalUi } = await import("./src/modules/session-planner/session-save-local-ui.mjs");
    const { needsMemoryRead } = await import("./src/core/central-read-policy.mjs");
    if (options.isCurrent && !options.isCurrent()) throw new Error("Account changed during central load.");
    if (hasSessionRead && sessionScope !== getSessionSaveScope()) throw new Error("Account or team changed during central load.");
    sessionClient?.observe(normalizedEntries[SESSION_PLANNER_STATE_KEY] || '{"sessions":{}}', incomingMetadata[SESSION_PLANNER_STATE_KEY]);
    if (sessionClient) sessionBaselineReadScope = getCentralReadScope();
    const sessionView = sessionClient ? await sessionClient.project().catch(() => {
      centralState.lastWriteError = "Local save queue unavailable. Local training changes were retained.";
      return null;
    }) : null;
    const hasSetPiecesRead = !options.readKeys || options.readKeys.includes(SET_PIECES_ROOM_STATE_KEY);
    const setPiecesScope = hasSetPiecesRead ? getSetPiecesSaveScope() : "";
    const setPiecesClient = hasSetPiecesRead ? await getSetPiecesSaveClient() : null;
    if (options.isCurrent && !options.isCurrent()) throw new Error("Account changed during central load.");
    const legacySetPiecesValue = hasSetPiecesRead && !centralState.metadata[SET_PIECES_ROOM_STATE_KEY]?.revision
      ? nativeLocalStorageGetItem?.call(window.localStorage, SET_PIECES_ROOM_STATE_KEY) : null;
    if (legacySetPiecesValue) await setPiecesClient.preserveLegacy(legacySetPiecesValue);
    if (options.isCurrent && !options.isCurrent()) throw new Error("Account changed during central load.");
    setPiecesClient?.observe(normalizedEntries[SET_PIECES_ROOM_STATE_KEY] || EMPTY_SET_PIECES_STATE_VALUE, incomingMetadata[SET_PIECES_ROOM_STATE_KEY]);
    const setPiecesView = setPiecesClient ? await setPiecesClient.project().catch(() => null) : null;
    if (hasSetPiecesRead && setPiecesScope !== getSetPiecesSaveScope()) throw new Error("Account or team changed during central load.");
    if (setPiecesScope && !hasForeignPendingGeneration(SET_PIECES_ROOM_STATE_KEY) && !(SET_PIECES_ROOM_STATE_KEY in normalizedEntries)) {
      normalizedEntries[SET_PIECES_ROOM_STATE_KEY] = EMPTY_SET_PIECES_STATE_VALUE;
    }
    if (options.isCurrent && !options.isCurrent()) throw new Error("Account changed during central load.");
    if (hasSessionRead && sessionScope !== getSessionSaveScope()) throw new Error("Account or team changed during central load.");
    if (sessionScope && (!sessionView || sessionView.pending) && !(SESSION_PLANNER_STATE_KEY in normalizedEntries)) {
      normalizedEntries[SESSION_PLANNER_STATE_KEY] = '{"sessions":{}}';
    }
    const libraryBridge = await getLibrarySaveBridge();
    await libraryBridge.prepare(normalizedEntries, incomingMetadata, options);
    if (options.isCurrent?.() === false) return;
    const pendingEntries = readCentralSyncManifestEntries();
    const nextMetadata = options.readKeys ? { ...centralState.metadata } : {};
    for (const key of homeBases.keys()) {
      if (options.deniedKeys?.includes(key) || options.absentKeys?.includes(key)) homeBases.delete(key);
    }
    for (const key of options.readKeys || []) {
      if (!Object.prototype.hasOwnProperty.call(normalizedEntries, key)) delete nextMetadata[key];
    }
    const writeBackEntries = [];
    const requiredWriteBackEntries = [];
    const resolvedPendingKeys = [];
    let medicalReceipt;
    const hydratedRevisionEntries = [];
    clearMissingCentralReadViews(normalizedEntries, options.absentKeys, options.readKeys, options.deniedKeys);
    window.__footballScienceCentralHydrating = true;
    try {
      for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
        const key = window.localStorage.key(index);
        if (
          shouldRemoveLocalCentralStateKey(key) && !libraryBridge.isLibraryKey(key) &&
          (!options.readKeys || options.readKeys.includes(key)) &&
          !Object.prototype.hasOwnProperty.call(normalizedEntries, key) &&
          getCentralCachedValueInfo(key).source !== "central-readonly-baseline" &&
          !pendingEntries[key]?.pendingCentralSync && !pendingEntries[key]?.localWritePrepared
        ) {
          window.localStorage.removeItem(key);
          removeCentralCachedValue(key);
        }
      }
      Object.entries(normalizedEntries).forEach(([key, value]) => {
        const pendingEntry = pendingEntries[key] || {};
        const metadataEntry = incomingMetadata[key] || {};
        const canAutomaticallyWrite = canCurrentUserAutomaticallyWriteCentralStateKey(key);
        nextMetadata[key] = resolveCentralHydrationMetadata(
          key,
          metadataEntry,
          pendingEntry,
          centralState.metadata[key] || {},
          options
        );
        if (libraryBridge.apply(key, value)) return;
        if (key === MEDICAL_TEAM_STATE_KEY && pendingEntry.pendingCentralSync &&
            pendingEntry.principalScope === getCentralReadScope() &&
            window.localStorage.getItem(MEDICAL_RECOVERY_MARKER_KEY) && !hasMedicalRecoverySeparation()) {
          // A lost receipt can be reconciled only by an exact post-write server generation.
          const localValue = nativeLocalStorageGetItem?.call(window.localStorage, key);
          const baseRevision = Number(pendingEntry.pendingBaseRevision ?? pendingEntry.serverRevision);
          const revision = metadataEntry.revision;
          if (Number.isInteger(baseRevision) && baseRevision >= 0 && Number.isInteger(revision) && revision > baseRevision &&
              revision >= Math.max(Number(pendingEntry.serverRevision) || 0, Number(centralState.metadata[key]?.revision) || 0) &&
              typeof localValue === "string" && centralJsonEquals(
                stripCentralStateLocalUiFields(localValue, MEDICAL_LOCAL_UI_FIELDS),
                stripCentralStateLocalUiFields(value, MEDICAL_LOCAL_UI_FIELDS)
              )) clearCentralPendingSyncFlag(key, metadataEntry, { entry: pendingEntry, value: localValue });
          return;
        }
        if (key !== MEDICAL_TEAM_STATE_KEY && hasForeignPendingGeneration(key)) {
          if (!Number.isInteger(metadataEntry.revision) || metadataEntry.revision < 0) {
            throw new Error("Central data could not be verified. The other account's local copy was retained.");
          }
          setCentralCachedValue(key, value, { source: "central-readonly-baseline", durable: false,
            serverBacked: true, readScope: getCentralReadScope() });
          nextMetadata[key] = metadataEntry;
          return;
        }
        if (isHomeDocument(key) && pendingEntry.pendingCentralSync) {
          // Neither forceApply nor an equal short hash can replace a local
          // document. A receipt needs the exact edit that preceded this read.
          const original = options.pendingBeforeRead?.[key];
          const revision = metadataEntry.revision;
          if (original?.pendingCentralSync && !original.deletedAt && !original.localWritePrepared &&
              original.principalScope === getCentralReadScope() &&
              Number.isSafeInteger(original.pendingBaseRevision) && original.pendingBaseRevision >= 0 &&
              Number.isSafeInteger(revision) && revision > original.pendingBaseRevision &&
              revision >= nextMetadata[key].revision && !metadataEntry.removed &&
              !options.deniedKeys?.includes(key) && !options.absentKeys?.includes(key) &&
              clearCentralPendingSyncFlag(key, metadataEntry, { entry: original, value, errorPrefix: "Home " })) {
            rememberHomeBase(key, value, metadataEntry);
            const saved = readCentralSyncManifestEntries()[key];
            if (saved?.pendingCentralSync === false && saved.serverRevision === revision &&
                saved.principalScope === original.principalScope &&
                medicalRecoveryGeneration(saved) === medicalRecoveryGeneration(original) &&
                centralState.writeDiagnosisScope === original.principalScope && centralState.writeDiagnosisKey === key) {
              centralState.lastWriteError = "";
              centralState.writeDiagnosis = "";
              centralState.writeDiagnosisKey = "";
            }
          }
          return;
        }
        if (pendingEntry.pendingCentralSync && key === SCOUTING_STATE_KEY) {
          // A forced refresh from another workspace must never replace a Scouting draft.
          reconcilePendingScoutingRead(pendingEntry, metadataEntry, value);
          return;
        }
        if (key === SESSION_PLANNER_STATE_KEY && sessionScope && !sessionClient.isProjectionCurrent(sessionView)) {
          const cached = getCentralCachedValueInfo(key);
          if (cached.value === undefined) {
            setCentralCachedValue(key, stripCentralStateLocalUiFields(value, SESSION_PLANNER_LOCAL_UI_FIELDS), {
              source: "central-pending-baseline", durable: false, serverBacked: true,
            });
          }
          return;
        }
        if (key === SET_PIECES_ROOM_STATE_KEY && setPiecesScope) {
          if (!setPiecesClient.isProjectionCurrent(setPiecesView)) return;
          // Refresh the scoped view without acknowledging or replacing the legacy recovery copy.
          setCentralCachedValue(key, setPiecesView.value, {
            source: setPiecesView.pending ? "set-pieces-journal-pending" : "central-acknowledgement",
            durable: false,
            serverBacked: !setPiecesView.pending,
          });
          return;
        }
        if (key === SESSION_PLANNER_STATE_KEY && sessionClient.isProjectionCurrent(sessionView)) {
          const cached = getCentralCachedValueInfo(key);
          const trackedDraft = cached.source === "session-journal-pending" && cached.sessionViewToken;
          if (sessionView.pending || trackedDraft) {
            // Never replace an untracked/legacy draft or turn a view refresh into a save acknowledgement.
            if (cached.source === "session-journal-pending" && !cached.sessionViewToken) return;
            const projectedValue = preserveSessionSaveLocalUi(sessionView.value, window.localStorage.getItem(key) || "{}");
            setCentralCachedValue(key, projectedValue, { source: "session-journal-pending", durable: false,
              serverBacked: false, sessionViewToken: sessionView.draftToken, sessionOnlyPendingOperationId: sessionView.solePendingOperationId });
            return;
          }
        }
        if (key === MEDICAL_TEAM_STATE_KEY &&
            ((pendingEntry?.pendingCentralSync && !canAutomaticallyWrite) ||
              getCentralCachedValueInfo(key).source === "central-readonly-baseline")) {
          // A server read is not an acknowledgement of the unsent recovery copy on disk.
          const cached = getCentralCachedValueInfo(key);
          if (!Number.isInteger(metadataEntry.revision) || metadataEntry.revision < 0) {
            throw new Error("Medical data could not be verified. The local recovery copy was retained.");
          }
          if (cached.source === "central-readonly-baseline" && cached.readScope === getCentralReadScope() &&
              Number(metadataEntry.revision) < Number(centralState.metadata[key]?.revision)) {
            nextMetadata[key] = centralState.metadata[key];
            return;
          }
          const sharedValue = stripCentralStateLocalUiFields(value, MEDICAL_LOCAL_UI_FIELDS);
          // Read only local UI preferences from recovery; clinical fields always come from the server.
          const localUiValue = mergeCentralStateLocalUiFields(
            nativeLocalStorageGetItem?.call(window.localStorage, key), sharedValue, MEDICAL_LOCAL_UI_FIELDS
          ).value;
          const readValue = mergeCentralStateLocalUiFields(window.localStorage.getItem(key), localUiValue, MEDICAL_LOCAL_UI_FIELDS).value;
          if (!pendingEntry.pendingCentralSync && !hasMedicalRecoverySeparation()) {
            // The acknowledged owner returned; this is a cache refresh, not another recovery archive.
            removeCentralCachedValue(key);
            if (exceedsReadCacheBudget(key, readValue, metadataEntry, getCentralReadScope(), needsMemoryRead)) {
              useBudgetedRead(key, readValue, getCentralReadScope());
              nextMetadata[key] = metadataEntry;
              hydratedRevisionEntries.push([key, metadataEntry]);
              return;
            }
            let durable = true;
            try {
              writeCentralReadCache(key, readValue);
            } catch (error) {
              if (!isStorageQuotaError(error)) {
                setCentralCachedValue(key, cached.value, cached);
                throw error;
              }
              // The verified server projection stays readable; do not delete the older disk copy.
              durable = false;
            }
            setCentralCachedValue(key, readValue, { source: "central-acknowledgement", durable, serverBacked: true });
            setCentralCacheFallbackState(key, !durable);
            nextMetadata[key] = metadataEntry;
            hydratedRevisionEntries.push([key, metadataEntry]);
            return;
          }
          // Install the authorized view before a fallible recovery-marker write; keep edits blocked until durable.
          setCentralCachedValue(key, readValue, {
            source: "central-readonly-baseline", durable: false, serverBacked: true, readScope: getCentralReadScope(),
          });
          preserveMedicalRecoverySeparation(pendingEntry);
          setCentralCachedValue(key, readValue, {
            source: "central-readonly-baseline", durable: false, serverBacked: true, readScope: getCentralReadScope(),
            allowExplicitWrite: canAutomaticallyWrite,
          });
          nextMetadata[key] = metadataEntry;
          return;
        }
        if (key === "football-transfer-room-v1" && pendingEntry.pendingCentralSync) {
          // Even a forced refresh must not replace an unacknowledged plan.
          reconcileTransferRoomRead(key, pendingEntry, value, metadataEntry);
          return;
        }
        if (!shouldApplyCentralStateEntry(key, pendingEntry, metadataEntry, value, options)) {
          // A pending disk snapshot must not hide the server when the local cache was evicted.
          // Keep this baseline read-only to automatic retry; it is not the pending local edit.
          const cached = getCentralCachedValueInfo(key);
          if (key === SESSION_PLANNER_STATE_KEY && pendingEntry?.pendingCentralSync &&
              (window.localStorage.getItem(key) === null || cached.source === "central-pending-baseline") &&
              Number(metadataEntry.revision || 0) >= Number(centralState.metadata[key]?.revision || 0) &&
              (cached.value === undefined || cached.source === "central-pending-baseline")) {
            setCentralCachedValue(key, stripCentralStateLocalUiFields(value, SESSION_PLANNER_LOCAL_UI_FIELDS), {
              source: "central-pending-baseline", durable: false, serverBacked: true,
            });
            setCentralCacheFallbackState(key, true);
          }
          return;
        }
        if (key === MEDICAL_TEAM_STATE_KEY && pendingEntry.pendingCentralSync && pendingEntry.principalScope) {
          if (stopMedicalRecovery(pendingEntry, metadataEntry, value, options)) return;
        }
        if (pendingEntry?.pendingCentralSync && (key !== MEDICAL_TEAM_STATE_KEY || !pendingEntry.principalScope)) {
          resolvedPendingKeys.push([key, metadataEntry]);
        }
        // The visible projection hash drives background Squad and Sessions rerenders.
        if ((key === PLAYER_PROFILES_STATE_KEY || key === WORKSPACE_HUB_STATE_KEY) &&
            metadataEntry.revision === nextMetadata[key]?.revision && metadataEntry.hash &&
            !pendingEntry.pendingCentralSync) nextMetadata[key] = metadataEntry;
        let valueToApply = value;
        if (key === WORKSPACE_HUB_STATE_KEY) {
          valueToApply = sanitizeWorkspaceHubStateValue(value);
        } else if (key === PERIODIZATION_STATE_KEY) {
          valueToApply = mergePeriodizationCentralStateValues(window.localStorage.getItem(key), value).value;
        } else if (key === SCHEDULE_STATE_KEY) {
          valueToApply = mergeCentralStateLocalUiFields(window.localStorage.getItem(key), value, SCHEDULE_LOCAL_UI_FIELDS).value;
        } else if (key === SESSION_PLANNER_STATE_KEY) {
          const localValue = window.localStorage.getItem(key);
          const sharedValue = stripCentralStateLocalUiFields(value, SESSION_PLANNER_LOCAL_UI_FIELDS);
          valueToApply = mergeCentralStateLocalUiFields(
            localValue,
            sharedValue,
            SESSION_PLANNER_LOCAL_UI_FIELDS
          ).value;
        } else if (!options.forceApply && key === PLAYER_PROFILES_STATE_KEY) {
          // An empty team photo may be an intentional removal. A browser copy
          // can belong to a different team. Keep conflicting media on disk for
          // recovery, but never promote it to a profile edit during a read.
          const disk = nativeLocalStorageGetItem?.call(window.localStorage, key);
          if (disk && disk !== value && mergeCentralStateMediaValues(disk, value).changed) {
            useBudgetedRead(key, value, getCentralReadScope());
            hydratedRevisionEntries.push([key, metadataEntry]);
            return;
          }
        } else if (key === MEDICAL_TEAM_STATE_KEY) {
          const localValue = window.localStorage.getItem(key);
          const sharedValue = stripCentralStateLocalUiFields(value, MEDICAL_LOCAL_UI_FIELDS);
          // Older full-cache saves could attach a pending marker to a server
          // projection. Without a local generation it is not a recovery source.
          const cache = getCentralCachedValueInfo(key);
          const emptyMarker = pendingEntry?.pendingCentralSync && pendingEntry.principalScope === getCentralReadScope() &&
            !pendingEntry.localWritePrepared && pendingEntry.writes === 0 && pendingEntry.size === 0 &&
            pendingEntry.hash === "" && pendingEntry.updatedAt === "" && cache.serverBacked && !cache.durable &&
            nativeLocalStorageGetItem?.call(window.localStorage, key) === null;
          const shouldPreserveLocalMedical =
            !emptyMarker && canAutomaticallyWrite && shouldRecoverMedicalCentralState(key, pendingEntry, metadataEntry, options);
          const mergedValue = shouldPreserveLocalMedical
            ? mergeCentralMedicalStateValues(localValue, sharedValue)
            : mergeCentralStateMediaValues(emptyMarker ? null : localValue, sharedValue);
          valueToApply = mergeCentralStateLocalUiFields(
            localValue,
            mergedValue.value,
            MEDICAL_LOCAL_UI_FIELDS
          ).value;
          if (mergedValue.changed && canAutomaticallyWrite) {
            if (shouldPreserveLocalMedical) {
              requiredWriteBackEntries.push([
                key,
                stripCentralStateLocalUiFields(valueToApply, MEDICAL_LOCAL_UI_FIELDS),
              ]);
            } else {
              writeBackEntries.push([
                key,
                stripCentralStateLocalUiFields(valueToApply, MEDICAL_LOCAL_UI_FIELDS),
              ]);
            }
          }
        }
        if (!pendingEntry?.pendingCentralSync && getCentralCachedValueInfo(key).source === "central-readonly-baseline") {
          removeCentralCachedValue(key);
        }
        const cleanRead = key === SESSION_PLANNER_STATE_KEY
          ? !sessionView?.pending && !sessionClient?.workingCopy?.()
          : (key === MEDICAL_TEAM_STATE_KEY || valueToApply === value) &&
            !requiredWriteBackEntries.some(([name]) => name === key) && !writeBackEntries.some(([name]) => name === key);
        cacheCentralStateValue(key, valueToApply, cleanRead ? metadataEntry : null, needsMemoryRead);
        if (key === MEDICAL_TEAM_STATE_KEY && pendingEntry.pendingCentralSync && pendingEntry.principalScope) {
          // Required recovery writes await the server below. Keep a later
          // local draft pending even if an older recovery request succeeds.
          medicalReceipt = { metadata: metadataEntry, expected: {
            entry: pendingEntry, value: nativeLocalStorageGetItem?.call(window.localStorage, key),
          } };
        }
        if (isHomeDocument(key)) rememberHomeBase(key, valueToApply, cleanRead ? metadataEntry : null);
        hydratedRevisionEntries.push([key, metadataEntry, pendingEntry]);
      });
    } finally {
      window.__footballScienceCentralHydrating = false;
    }
    centralState.metadata = nextMetadata;
    persistCentralHydrationRevisions(hydratedRevisionEntries, options);
    try {
      for (const [key, value] of requiredWriteBackEntries) {
        const result = await syncCentralStateKey(key, value);
        if (options.isCurrent && !options.isCurrent()) throw new Error("Account changed during central load.");
        if (!result?.ok) {
          throw new Error(result?.reason || "Recovered central data could not be synced.");
        }
        if (key === MEDICAL_TEAM_STATE_KEY && medicalReceipt) {
          // Persist this revision only with the generation-checked receipt.
          const revision = result.metadata?.revision;
          if (result.key !== key || !Number.isSafeInteger(revision) || result.metadata.removed ||
              (result.revision != null && result.revision !== revision) ||
              !(revision > medicalReceipt.metadata.revision)) {
            throw new Error("Medical recovery could not be verified. Local changes were retained.");
          }
          medicalReceipt.metadata = result.metadata;
        } else {
          persistCentralHydrationRevisions([[key, result.metadata || { revision: result.revision }, {}]]);
        }
      }
    } catch (error) {
      // Reads already applied to this scope remain useful when recovery writes fail.
      // A partial event keeps failed recovery unacknowledged; verified modules retain their own read proof.
      if (!options.isCurrent || options.isCurrent()) {
        window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", {
          detail: { readKeys: options.readKeys || Object.keys(normalizedEntries) },
        }));
      }
      throw error;
    }
    if (medicalReceipt) clearCentralPendingSyncFlag(MEDICAL_TEAM_STATE_KEY, medicalReceipt.metadata, medicalReceipt.expected);
    resolvedPendingKeys.forEach(([key, metadataEntry]) => clearCentralPendingSyncFlag(key, metadataEntry));
    clearResolvedCentralHydrationError();
    writeBackEntries.forEach(([key, value]) => {
      syncCentralStateKey(key, value).catch(() => {});
    });
  }
  async function hydrateCentralState(options = {}) {
    // Only passive full reads can join. A reconnect after a broken link, an
    // explicit refresh, or a key-specific proof always requires its own read.
    const share = options.background && !options.reconnect && !options.keys && !options.fresh && !options.forceApply;
    const scope = getCentralReadScope(), session = authState.session;
    if (share && scope && activeCentralHydration?.scope === scope && activeCentralHydration.session === session)
      return activeCentralHydration.promise;
    if (centralState.hydrating || options.keys || !scope || options.forceApply) return performCentralHydration(options);
    const read = { scope, session, promise: performCentralHydration(options) };
    activeCentralHydration = read;
    try { return await read.promise; }
    finally { if (activeCentralHydration === read) activeCentralHydration = null; }
  }
  async function performCentralHydration(options) {
    const scopedRead = Array.isArray(options.keys);
    if (scopedRead && (!options.keys.length || options.keys.some((key) => !isCentralStateKey(key)))) return false;
    if (authState.devMode) {
      centralState.hydrated = true;
      centralState.hydrating = false;
      centralState.lastError = "";
      centralState.lastSyncedAt = new Date().toISOString();
      centralState.lastFetchedAt = centralState.lastSyncedAt;
      centralState.lastFetchedScope = getCentralReadScope();
      centralState.localDev = true;
      centralState.metadata = {};
      window.dispatchEvent(
        new CustomEvent("footballscience:central-state-ready", {
          detail: { entries: collectCentralLocalStateEntries(), localDev: true },
        })
      );
      return true;
    }
    if (centralState.hydrating || !authState.session?.access_token) {
      if (centralState.hydrating && getCentralReadScope()) {
        const compatible = pendingCentralHydration?.scope === getCentralReadScope() &&
          pendingCentralHydration?.token === authState.session.access_token;
        if (!compatible) pendingCentralHydration?.waiters?.forEach((resolve) => resolve(false));
        pendingCentralHydration = { scope: getCentralReadScope(), token: authState.session.access_token,
          options: { fresh: true, background: Boolean(options.background && (!compatible || pendingCentralHydration.options.background)),
            forceApply: Boolean(options.forceApply || (compatible && pendingCentralHydration.options.forceApply)),
            ...(scopedRead && (!compatible || pendingCentralHydration.options.keys)
              ? { keys: [...new Set([...options.keys, ...(compatible ? pendingCentralHydration.options.keys : [])])] } : {}) },
          waiters: compatible ? pendingCentralHydration.waiters : [] };
        return new Promise((resolve) => pendingCentralHydration.waiters.push(resolve));
      }
      return false;
    }
    centralState.hydrating = true;
    if (!scopedRead) {
      centralState.lastError = "";
      centralState.readDiagnosis = "";
      centralState.readRetryBlocked = false;
    }
    const readScope = getCentralReadScope();
    const readToken = authState.session.access_token;
    const isCurrent = () => readScope === getCentralReadScope() && readToken === authState.session?.access_token;
    try {
      if (!readScope) return false;
      centralState.localDev = false;
      await getLibrarySaveBridge();
      if (!isCurrent()) return false;
      const medical = MEDICAL_TEAM_STATE_KEY;
      if (homeMedicalRead?.scope !== readScope) homeMedicalRead = null;
      const { homeMedicalDay, parseHomeMedical, isFullMedicalResponse } = await import("./src/core/home-medical-read.mjs");
      const firstHomeRead = !homeMedicalRead?.confirmed;
      const homeDate = !scopedRead && !options.forceApply && (options.initialHome || homeMedicalRead) &&
        !centralStateValues.has(medical) && !hasMedicalRecoverySeparation() && !volatileMedicalRecoveryMarker
        ? await homeMedicalDay(window, key => nativeLocalStorageGetItem.call(window.localStorage, key), readScope, isCurrent)
        : "";
      if (!isCurrent()) return false;
      if (homeDate && !homeMedicalRead) homeMedicalRead = { scope: readScope, summary: { unavailable: true } };
      const pendingBeforeRead = readCentralSyncManifestEntries();
      const previousRetry = transferRoomRetry;
      const response = await readCentralStateBatches({ ...options, isCurrent, homeDate, parseHomeMedical });
      if (!isCurrent()) return false;
      // A 403 during this read invalidates even a delayed response that still
      // reported the old grant. Unrelated reads never re-enable the queue.
      const room = TRANSFER_ROOM_STATE_KEY;
      if (previousRetry === transferRoomRetry &&
          (response.payload.readKeys?.includes(room) || response.payload.failedKeys?.includes(room))) {
        const { entries, absentKeys, deniedKeys, metadata, transferRoomRetry: level } = response.payload;
        const present = typeof entries[room] === "string" && !metadata[room]?.removed && !absentKeys.includes(room);
        const absent = absentKeys.includes(room) && !Object.hasOwn(entries, room);
        const revision = metadata[room]?.revision ?? (absent ? 0 : null);
        if (deniedKeys.includes(room) || level === "none") {
          transferRoomRetry = { scope: readScope, denied: "all" };
        } else if ((present || absent) && Number.isSafeInteger(revision) && revision >= 0 &&
            (level === "manage" || level === "edit")) {
          transferRoomRetry = { scope: readScope, revision, level };
        } else if (previousRetry?.scope !== readScope || !previousRetry.denied) {
          // An inconclusive read invalidates a grant, but cannot lift a denial.
          transferRoomRetry = null;
        }
      }
      if (response.payload.homeMedical) {
        homeMedicalRead = { scope: readScope, summary: response.payload.homeMedical, confirmed: true };
      } else if (isReadDeferred(medical) && response.payload.readKeys.includes(medical)) {
        if (homeDate && firstHomeRead) {
          // Older API versions answer the first opt-in request with a normal central read.
          homeMedicalRead = null;
        } else if (!isFullMedicalResponse(response.payload)) {
          response.payload.readKeys = response.payload.readKeys.filter(key => key !== medical);
          delete response.payload.entries[medical];
          delete response.payload.metadata[medical];
          response.payload.absentKeys = response.payload.absentKeys.filter(key => key !== medical);
          response.ok = false;
          response.payload.reason ||= "Medical could not be verified. Please try again.";
        }
      }
      if (typeof response.payload?.canManageSessionWarmUp === "boolean") {
        sessionWarmUpReadScope = response.payload.canManageSessionWarmUp ? readScope : "";
      }
      if (!response.ok) {
        centralState.readDiagnosis = response.diagnosis || "unverified";
        const failed = response.payload?.failedKeys;
        noteCentralReadFailure(readScope, response, failed, centralState.readDiagnosis);
        centralState.readDiagnosisScope = readScope;
        // Connectivity can return before this read settles. The refresh service
        // checks the current connection separately from server retry restrictions.
        centralState.readRetryBlocked = Boolean(response.waitForServer ||
          ["session", "denied", "conflict"].includes(response.diagnosis));
        centralState.lastError = response.payload?.reason || "Central app data could not be loaded.";
        await (await getLibrarySaveBridge()).offline();
        const readKeys = response.payload?.readKeys || [];
        if (readKeys.length) {
          await applyCentralStateEntries(response.payload.entries, response.payload.metadata, {
            ...options, isCurrent, pendingBeforeRead: { [medical]: pendingBeforeRead[medical] },
            readKeys, absentKeys: response.payload.absentKeys, deniedKeys: response.payload.deniedKeys,
          });
          if (!isCurrent()) return false;
          reconcileCentralTombstones(response.payload.absentKeys, response.payload.metadata);
          centralState.lastError = response.payload?.reason || "Some central data could not be loaded.";
          window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", { detail: { readKeys } }));
        }
        return false;
      }
      const entries = response.payload?.entries && typeof response.payload.entries === "object"
        ? response.payload.entries
        : {};
      const metadata = response.payload?.metadata && typeof response.payload.metadata === "object"
        ? response.payload.metadata
        : {};
      const hasCentralEntries = Object.keys(entries).length > 0;
      if (hasCentralEntries || scopedRead || response.payload.homeMedical || isReadDeferred(medical)) {
        await applyCentralStateEntries(entries, metadata, { ...options, isCurrent, pendingBeforeRead,
          ...(scopedRead || response.payload.homeMedical ? { readKeys: response.payload.readKeys } : {}),
          absentKeys: response.payload.absentKeys, deniedKeys: response.payload.deniedKeys });
      } else {
        await (await getLibrarySaveBridge()).prepare(entries, metadata, { ...options, isCurrent, absentKeys: response.payload.absentKeys, deniedKeys: response.payload.deniedKeys });
        if (!isCurrent()) return false;
        clearMissingCentralReadViews(entries, response.payload.absentKeys, null, response.payload.deniedKeys);
        const localEntries = collectCentralLocalStateEntries();
        // Pending generations require their normal revision/generation-bound receipt, not an untracked batch seed.
        Object.entries(readCentralSyncManifestEntries()).forEach(([key, entry]) => {
          if (entry?.pendingCentralSync || entry?.localWritePrepared) delete localEntries[key];
        });
        // A missing Sessions record is an empty authoritative baseline, not permission to restore a cache.
        delete localEntries[SESSION_PLANNER_STATE_KEY];
        delete localEntries[SET_PIECES_ROOM_STATE_KEY];
        const sessionClient = await getSessionSaveClient();
        if (!isCurrent()) return false;
        sessionClient.observe('{"sessions":{}}', { revision: 0 });
        sessionBaselineReadScope = getCentralReadScope();
        if (Object.keys(localEntries).length) {
          const seedResponse = await apiRequest(API_APP_STATE, {
            method: "POST",
            isCurrent,
            body: JSON.stringify({ entries: localEntries }),
          });
          if (!isCurrent()) return false;
          if (!seedResponse.ok) {
            centralState.readDiagnosis = seedResponse.diagnosis || "unverified";
            authState.recordIncident?.(readScope, "sync", centralState.readDiagnosis);
            centralState.readDiagnosisScope = readScope;
            centralState.readRetryBlocked = true;
            centralState.lastError = seedResponse.payload?.reason || "Central seed failed.";
            return false;
          }
          if (Array.isArray(seedResponse.payload?.results)) {
            centralState.metadata = seedResponse.payload.results.reduce((normalized, result) => {
              if (isCentralStateKey(result?.key) && result?.metadata) {
                normalized[result.key] = result.metadata;
              }
              return normalized;
            }, {});
          }
        }
        await applyCentralStateEntries({}, metadata, {
          ...options, isCurrent, readKeys: [SET_PIECES_ROOM_STATE_KEY], absentKeys: response.payload.absentKeys, deniedKeys: response.payload.deniedKeys,
        });
      }
      if (!isCurrent()) return false;
      if (isReadDeferred(medical) && isFullMedicalResponse(response.payload)) homeMedicalRead = null;
      reconcileCentralTombstones(response.payload.absentKeys, metadata);
      confirmCentralReadRecovery(readScope, response);
      if (scopedRead) {
        // A module read neither acknowledges another module's drafts nor declares the platform ready.
        window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", { detail: { readKeys: options.keys } }));
        return true;
      }
      centralState.hydrated = true;
      centralState.lastSyncedAt = new Date().toISOString();
      centralState.lastFetchedAt = centralState.lastSyncedAt;
      centralState.lastFetchedScope = readScope;
      scheduleLibraryMaintenance(entries, metadata, isCurrent);
      scheduleVerifiedReadMaintenance(entries, metadata, readScope, isCurrent);
      scheduleMedicalReadMaintenance(entries[MEDICAL_TEAM_STATE_KEY], metadata[MEDICAL_TEAM_STATE_KEY]?.revision, readScope, isCurrent);
      if (!authState.devMode && librarySaveBridge) window.setTimeout(() => librarySaveBridge.replay(), 0);
      window.dispatchEvent(
        new CustomEvent("footballscience:central-state-ready", {
          detail: { entries: hasCentralEntries || response.payload.homeMedical ? entries : collectCentralLocalStateEntries() },
        })
      );
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      centralState.readDiagnosis = "unverified";
      authState.recordIncident?.(readScope, "sync", "unverified");
      centralState.readDiagnosisScope = readScope;
      centralState.lastError = error?.message || "Central load failed.";
      await (await getLibrarySaveBridge()).offline().catch(() => {});
      return false;
    } finally {
      centralState.hydrating = false;
      // Ready/partial listeners run before the read is settled, when even a
      // verified Medical projection cannot yet be used for the status label.
      if (isCurrent()) window.footballScienceDataSafety?.refreshStatus?.();
      // Coalesce callers while loading; never reuse an old operation's context.
      const pending = pendingCentralHydration || (!isCurrent() && getCentralReadScope()
        ? { scope: getCentralReadScope(), token: authState.session.access_token, options: { fresh: true } } : null);
      pendingCentralHydration = null;
      if (pending) window.setTimeout(async () => {
        let hydrated = false;
        try {
          if (pending.scope === getCentralReadScope() && pending.token === authState.session?.access_token) {
            hydrated = await hydrateCentralState(pending.options);
          }
          return hydrated;
        } finally { pending.waiters?.forEach((resolve) => resolve(hydrated)); }
      }, 0);
    }
  }
  // Keep only keys and ephemeral incident handles. No values, permanent
  // history changes or write receipts are involved in read recovery.
  function noteCentralReadFailure(scope, response, keys, diagnosis) {
    const source = keys?.length === 1 ? keys[0] : "sync";
    if (!keys?.length || response.waitForServer || !["busy", "network"].includes(diagnosis)) {
      authState.recordIncident?.(scope, source, diagnosis);
      return;
    }
    if (authState.failedReads?.scope !== scope || authState.failedReads.session !== authState.session)
      authState.failedReads = { scope, session: authState.session, cases: new Map() };
    const cases = authState.failedReads.cases;
    const id = [diagnosis, ...keys].join("/");
    const now = Date.now();
    for (const [name, item] of cases) if (now > item.expires) cases.delete(name);
    if (cases.has(id)) return;
    const handle = {};
    if (cases.size < 16) cases.set(id, { keys, source, diagnosis, handle, expires: now + 900000 });
    authState.recordIncident?.(scope, source, diagnosis, undefined, handle);
  }
  function confirmCentralReadRecovery(scope, response) {
    const failures = authState.failedReads;
    if (!failures && !response.retry) return;
    const { entries, metadata, deniedKeys, absentKeys, readKeys } = response.payload;
    const pending = readCentralSyncManifestEntries();
    const verified = keys => keys.length && keys.every(key => {
      const revision = metadata?.[key]?.revision;
      return readKeys?.includes(key) && typeof entries?.[key] === "string" && !metadata?.[key]?.removed &&
        Number.isSafeInteger(revision) && revision > 0 && centralState.metadata[key]?.revision === revision &&
        !pending[key]?.pendingCentralSync && !pending[key]?.localWritePrepared &&
        !deniedKeys?.includes(key) && !absentKeys?.includes(key);
    });
    let linked = false;
    if (failures?.scope === scope && failures.session === authState.session) {
      for (const [id, incident] of failures.cases) {
        if (Date.now() > incident.expires) { failures.cases.delete(id); continue; }
        if (!verified(incident.keys)) continue;
        failures.cases.delete(id);
        authState.recordIncident?.(scope, incident.source, incident.diagnosis, "read-retry", incident.handle);
        linked ||= response.retry?.keys.join("/") === incident.keys.join("/");
      }
    }
    if (!response.retry || linked) return;
    const { keys, diagnosis } = response.retry;
    const confirmed = verified(keys);
    authState.recordIncident?.(scope, keys.length === 1 ? keys[0] : "sync",
      confirmed ? diagnosis : "unverified", confirmed ? "read-retry" : undefined);
  }
  async function syncCentralStateKey(key, value, options = {}) {
    if (isReadDeferred(key)) return { ok: false, reason: "Medical has not finished loading." };
    if (authState.devMode) {
      centralState.lastWriteError = "";
      centralState.lastSyncedAt = new Date().toISOString();
      centralState.lastSavedAt = centralState.lastSyncedAt;
      centralState.lastSavedScope = getCentralReadScope();
      centralState.localDev = true;
      return { ok: true, localDev: true };
    }
    if (!authState.session?.access_token || !isCentralStateKey(key)) {
      return { ok: false, reason: "Sync not ready." };
    }
    const isReadOnlyView = () => getCentralCachedValueInfo(key).source === "central-readonly-baseline";
    if (isReadOnlyView()) return { ok: false, reason: "Read-only central view; local recovery copy retained." };
    const writeScope = getCentralReadScope(), writeToken = authState.session.access_token;
    const isCurrent = () => Boolean(writeScope) && writeScope === getCentralReadScope() && writeToken === authState.session?.access_token;
    const noteWrite = (error, diagnosis, handle) => {
      if (error) authState.recordIncident?.(writeScope, key, diagnosis || "unverified", undefined, handle);
      const previous = centralState.writeDiagnosisKey;
      if (!error && previous && previous !== key && centralState.lastWriteError &&
          centralState.writeDiagnosisScope === writeScope) {
        const pending = readCentralSyncManifestEntries()[previous];
        // A background save in a different module is never proof of this save.
        if (pending?.principalScope === writeScope && pending.pendingCentralSync) return;
      }
      centralState.lastWriteError = error || "";
      centralState.writeDiagnosis = error ? diagnosis || "unverified" : "";
      centralState.writeDiagnosisKey = error ? key : "";
      centralState.writeDiagnosisScope = writeScope;
    };
    const operationFailure = result => result.reviewRequired || result.conflict || result.status === 409 ? "conflict"
      : result.status === 0 && ["network", "offline"].includes(result.diagnosis) ? result.diagnosis
      : result.status === 403 ? "denied" : result.status === 401 ? "session" : result.status === 408 ? "network"
        : [429, 502, 503, 504].includes(result.status) ? "busy" : "unverified";
    let requestStarted = false;
    const staleResult = () => {
      // A rotated token invalidates the old receipt, not a same-actor commit. Read again after that request settles.
      if (requestStarted && writeScope && writeScope === getCentralReadScope()) window.setTimeout(() => {
        if (writeScope === getCentralReadScope()) hydrateCentralState({ fresh: true }).catch(() => {});
      }, 0);
      return { ok: false, staleContext: true, reason: "Account or team changed. Local changes were retained." };
    };
    if (!isCurrent()) return staleResult();
    // A later edit can already be in the queue when an earlier request is
    // denied. Keep its local generation pending without another HTTP attempt
    // or incident. A denied deletion alone does not revoke editing.
    if (key === TRANSFER_ROOM_STATE_KEY && transferRoomRetry?.scope === writeScope &&
        (transferRoomRetry.denied === "all" || (options.removed &&
          (transferRoomRetry.denied === "delete" || transferRoomRetry.level === "edit")))) {
      return { ok: false, accessDenied: true, reason: "Transfer Room change kept locally. Waiting for access." };
    }
    try {
      centralState.localDev = false;
      if (key === SESSION_PLANNER_STATE_KEY && !options.removed) {
        if (!hasFullSessionJournalAccess() && (!canManageSessionWarmUp() || !options.sessionStaged)) {
          return { ok: false, reason: "This account can only save Warm Up changes." };
        }
        const expectedScope = getSessionSaveScope();
        const { preserveSessionSaveLocalUi } = await import("./src/modules/session-planner/session-save-local-ui.mjs");
        if (!isCurrent()) return staleResult();
        const client = await getSessionSaveClient();
        if (!isCurrent()) return staleResult();
        if (!expectedScope || expectedScope !== getSessionSaveScope()) return { ok: false, reason: "Account or team changed. Local changes were retained." };
        const result = options.sessionStaged ? await client.replay() : await client.save(String(value ?? ""), options);
        if (!isCurrent()) return staleResult();
        if (expectedScope !== getSessionSaveScope()) return { ok: false, reason: "Account or team changed. Local changes were retained." };
        if (result.ok && result.value) {
          result.value = preserveSessionSaveLocalUi(result.value, String(value));
        }
        if (result.metadata?.revision) centralState.metadata[key] = { ...centralState.metadata[key], ...result.metadata };
        const serverConfirmed = result.ok || result.centralAcknowledged === true;
        noteWrite(serverConfirmed ? "" : result.reason, operationFailure(result));
        if (serverConfirmed) centralState.lastSyncedAt = new Date().toISOString();
        if (result.ok) {
          centralState.lastSavedAt = centralState.lastSyncedAt;
          centralState.lastSavedScope = writeScope;
        }
        return result;
      }
      if (key === SET_PIECES_ROOM_STATE_KEY && !options.removed) {
        const expectedScope = getSetPiecesSaveScope();
        const client = await getSetPiecesSaveClient();
        if (!isCurrent()) return staleResult();
        if (!expectedScope || expectedScope !== getSetPiecesSaveScope()) {
          return { ok: false, reason: "Account or team changed. Local changes were retained." };
        }
        const result = options.setPiecesReplay
          ? await client.replay()
          : await client.save(String(value ?? ""), options);
        if (!isCurrent()) return staleResult();
        if (expectedScope !== getSetPiecesSaveScope()) {
          return { ok: false, reason: "Account or team changed. Local changes were retained." };
        }
        if (result.metadata?.revision) {
          centralState.metadata[key] = { ...centralState.metadata[key], ...result.metadata };
        }
        noteWrite(result.ok ? "" : result.reason, operationFailure(result));
        if (result.ok) {
          centralState.lastSyncedAt = new Date().toISOString();
          centralState.lastSavedAt = centralState.lastSyncedAt;
          centralState.lastSavedScope = writeScope;
        }
        return result;
      }
      const baseMetadata = centralState.metadata?.[key] || {};
      const baseRevision = Number.isInteger(Number(options.baseRevision))
        ? Number(options.baseRevision)
        : getCentralStateBaseRevision(baseMetadata);
      const transport = key === SESSION_PLANNER_STATE_KEY
        ? await import("./src/modules/session-planner/session-state-transport.mjs") : null;
      if (!isCurrent()) return staleResult();
      // An explicit edit that did not fit on disk uses the existing exact-version
      // Medical write guard. No historical recovery copies are read or submitted.
      const medicalRetry = key === MEDICAL_TEAM_STATE_KEY && options.medicalQuotaId && !options.removed
        ? { id: options.medicalQuotaId, protocol: "medical-recovery-retry-v1", baseRevision } : null;
      const body = JSON.stringify({
        key,
        ...(medicalRetry ? { medicalRetry } : {}),
        value: options.removed ? "" : transport ? await transport.encodeSessionTransport(key, String(value ?? "")) : String(value ?? ""),
        removed: Boolean(options.removed),
        baseRevision,
        ...(options.libraryChange ? { libraryChange: options.libraryChange } : {}),
        ...(options.libraryFieldMerge === true ? { libraryFieldMerge: 1 } : {}),
        baseHash: baseMetadata.hash || "",
        baseUpdatedAt: baseMetadata.updatedAt || "",
        metadata: {
          baseRevision, revision: baseRevision, hash: baseMetadata.hash || "", updatedAt: baseMetadata.updatedAt || "",
        },
      });
      if (transport && new Blob([body]).size > 4 * 1024 * 1024) {
        throw new Error("Session data exceeds the transfer limit. Changes remain pending.");
      }
      const path = transport?.canDecodeSessionTransport() ? `${API_APP_STATE}?sessionTransport=gzip-base64-v1` : API_APP_STATE;
      if (!isCurrent()) return staleResult();
      const seen = key === "football-dashboard-notification-seen-v1" && !options.removed;
      const original = isHomeDocument(key) && !options.removed ? readCentralSyncManifestEntries()[key] : null;
      const base = homeBases.get(key);
      const newerSeen = seen && baseMetadata.revision > baseRevision;
      requestStarted = !newerSeen;
      let response = newerSeen ? { ok: false, status: 409 } : await apiRequest(path, {
        method: options.removed ? "DELETE" : "POST",
        body,
        isCurrent,
      });
      // An interrupted POST may already have committed. Check only that key,
      // without applying hydration, scheduling any write or replacing local work.
      if (!response.ok && options.confirmPending && !options.removed && !options.libraryChange &&
          !medicalRetry && !seen && !response.waitForServer && isCurrent() && !isReadOnlyView() &&
          !window.document?.hidden && window.navigator?.onLine !== false &&
          (response.diagnosis === "network" || [502, 503, 504].includes(response.status))) {
        const proof = await options.confirmPending(valid => apiRequest(buildCentralStateReadPath([key], { fresh: true }), {
          method: "GET", timeoutMs: 4000, headers: { "x-footballscience-fresh-state": "1" },
          isCurrent: () => isCurrent() && valid() && !isReadOnlyView(),
        }));
        if (proof && isCurrent() && !isReadOnlyView()) {
          // The server already has this generation. Even when local storage
          // fills up, the only remaining operation is a guarded local receipt.
          const incident = {};
          let delayed = false;
          function persistReceipt() {
            const reason = "Central version found. Local confirmation could not be saved. Keep this tab open.";
            if (!isCurrent() || isReadOnlyView()) return { ok: false, reason };
            let diagnosis = "unverified";
            if (!proof.accept(kind => { diagnosis = kind; })) {
              delayed = true;
              noteWrite(reason, diagnosis, incident);
              return { ok: false, reason, persistReceipt };
            }
            if (key === PERIODIZATION_STATE_KEY) centralState.periodReview = null;
            noteWrite("");
            centralState.metadata = { ...centralState.metadata, [key]: proof.metadata };
            centralState.lastSyncedAt = new Date().toISOString();
            centralState.lastSavedAt = centralState.lastSyncedAt;
            centralState.lastSavedScope = writeScope;
            authState.recordIncident?.(writeScope, key, response.diagnosis,
              delayed ? "local-receipt" : "receipt", incident);
            return { ok: true, key, metadata: proof.metadata, revision: proof.metadata.revision, verifiedByRead: true };
          }
          return persistReceipt();
        }
      }
      if (original?.pendingCentralSync && response.status === 409 && isCurrent() && !isReadOnlyView()) {
        const sameEdit = () => {
          const pending = readCentralSyncManifestEntries()[key];
          return isCurrent() && !isReadOnlyView() && pending?.pendingCentralSync && pending.principalScope === writeScope &&
            original.principalScope === writeScope && original.pendingBaseRevision === baseRevision &&
            pending.pendingBaseRevision === baseRevision && medicalRecoveryGeneration(pending) === medicalRecoveryGeneration(original) &&
            canCurrentUserAutomaticallyWriteCentralStateKey(key) &&
            !pending.deletedAt && !pending.localWritePrepared && nativeLocalStorageGetItem.call(window.localStorage, key) === value;
        };
        const reconcile = seen ? (await import("./src/modules/home/notification-seen-sync.mjs")).reconcileNotificationSeen
          : (await import("./src/modules/home/online-reconciliation.mjs")).reconcileHomeWrite;
        if (!isCurrent()) return staleResult();
        const minRevision = Math.max(baseRevision, Number(baseMetadata.revision) || 0, Number(response.payload?.currentRevision) || 0);
        response = await reconcile({
          actorId: authState.currentUser.id, value, isCurrent: sameEdit,
          minRevision, key, base: base?.scope === writeScope && base.value === options.previousValue ? base : null,
          revision: baseRevision,
          read: () => readCentralStateBatches({ keys: [key], fresh: true, isCurrent: sameEdit, verifyOnly: true }),
          write: change => {
            requestStarted = true;
            return apiRequest(path, { method: "POST", body: JSON.stringify(change), isCurrent: sameEdit });
          },
        }) || response;
      }
      if (!isCurrent()) return staleResult();
      if (isReadOnlyView()) return { ok: false, reason: "Read-only central view; local recovery copy retained." };
      if (!response.ok) {
        if (key === TRANSFER_ROOM_STATE_KEY && response.status === 403) {
          transferRoomRetry = { scope: writeScope, denied: options.removed ? "delete" : "all" };
        }
        const reason = response.payload?.reason || "Sync failed.";
        // A retained record conflict has its own scope-aware review state.
        // Do not overwrite unrelated failures or leave a stale global error after review.
        const libraryReview = options.libraryChange && options.libraryJournaled && response.status === 409 &&
          Array.isArray(response.payload?.conflicts) && response.payload.conflicts.length;
        const libraryRetry = options.libraryChange && options.libraryCanRetry && response.status === 409 &&
          !response.payload?.conflicts?.length && Number.isSafeInteger(response.payload?.currentRevision) &&
          response.payload.currentRevision >= 0;
        if (key === PERIODIZATION_STATE_KEY && response.status === 409 &&
            Number.isSafeInteger(response.payload?.currentRevision) && response.payload.currentRevision > baseRevision) {
          centralState.periodReview = { scope: writeScope, baseRevision };
        }
        if (!libraryReview && !libraryRetry) noteWrite(reason, response.diagnosis);
        return {
          ok: false,
          status: response.status,
          conflict: response.status === 409,
          conflicts: response.payload?.conflicts,
          currentRevision: response.payload?.currentRevision,
          reason,
        };
      }
      if (transport) await transport.decodeSessionResponse(response.payload);
      if (!isCurrent()) return staleResult();
      if (original?.pendingCentralSync && !seen) {
        const receipt = response.payload;
        if (receipt?.ok !== true || receipt.key !== key || receipt.metadata?.removed ||
            !Number.isSafeInteger(receipt.revision) || receipt.revision <= baseRevision ||
            receipt.metadata?.revision !== receipt.revision || typeof receipt.value !== "string" ||
            (baseMetadata.organizationId && receipt.metadata.organizationId !== baseMetadata.organizationId)) {
          const reason = "Home save could not be verified. Local changes were retained.";
          noteWrite(reason, "unverified");
          return { ok: false, reason };
        }
      }
      if (medicalRetry) {
        const receipt = response.payload;
        if (!canCurrentUserAutomaticallyWriteCentralStateKey(key) || receipt?.ok !== true || receipt.key !== key ||
            receipt.medicalRetry?.id !== medicalRetry.id || receipt.medicalRetry?.protocol !== medicalRetry.protocol ||
            receipt.value !== value || receipt.merged || receipt.metadata?.removed || receipt.metadata?.revision !== baseRevision + 1 ||
            (receipt.revision != null && receipt.revision !== receipt.metadata.revision) ||
            centralState.metadata[key]?.revision !== baseRevision) {
          return { ok: false, reason: "Medical save not confirmed. Check Medical recovery." };
        }
      }
      if (key === PERIODIZATION_STATE_KEY) centralState.periodReview = null;
      noteWrite("");
      centralState.lastSyncedAt = new Date().toISOString();
      centralState.lastSavedAt = centralState.lastSyncedAt;
      centralState.lastSavedScope = writeScope;
      if (response.payload?.metadata) {
        centralState.metadata = {
          ...centralState.metadata,
          [key]: response.payload.metadata,
        };
      }
      if (isHomeDocument(key)) rememberHomeBase(key, response.payload?.value, response.payload?.metadata);
      if (options.removed) {
        removeCentralCachedValue(key);
      } else if (!isHomeDocument(key) && key !== SCOUTING_STATE_KEY && getCentralCachedValue(key) === undefined) {
        // Scouting applies receipts in central sync only after verifying the draft generation.
        // An empty cache may be deliberate so a newer draft from another tab stays visible.
        setCentralCachedValue(
          key,
          typeof response.payload?.value === "string" ? response.payload.value : String(value ?? "")
        );
      }
      return { ok: true, ...(response.payload || {}) };
    } catch (error) {
      if (!isCurrent()) return staleResult();
      noteWrite(error?.message || "Sync failed.", "unverified");
      return { ok: false, reason: centralState.lastWriteError };
    }
  }
  async function lookupAuthUser(identifier) {
    if (!identifier) {
      return null;
    }
    const response = await apiRequest(`${API_USER_LOOKUP}?identifier=${encodeURIComponent(identifier)}`, {
      method: "GET",
      skipAuth: true,
      timeoutMs: 8000,
    });
    return response.ok ? response.payload?.user ?? null : null;
  }
  function mergeAuthUser(nextUser, options = {}) {
    const normalizedUser = normalizeAuthUser(nextUser);
    if (!normalizedUser.id) {
      return null;
    }
    const existingIndex = authState.users.findIndex((candidate) => candidate.id === normalizedUser.id);
    if (existingIndex >= 0) {
      authState.users[existingIndex] = { ...normalizeAuthUser(authState.users[existingIndex]), ...normalizedUser };
    } else {
      authState.users = [normalizedUser, ...authState.users];
    }
    if (options.setCurrent || authState.currentUser?.id === normalizedUser.id) {
      authState.currentUser = { ...(authState.currentUser || {}), ...normalizedUser };
      notifyAuthChange(authState.currentUser);
    }
    return normalizedUser;
  }
  async function refreshUserCache() {
    const session = authState.session, token = session?.access_token, scope = getCentralReadScope();
    if (!token || !scope) return false;
    if (userCacheRefresh?.session === session && userCacheRefresh.token === token && userCacheRefresh.scope === scope) {
      return userCacheRefresh.promise;
    }
    const refresh = { session, token, scope, promise: null };
    userCacheRefresh = refresh;
    const isCurrent = () => userCacheRefresh === refresh && authState.session === session &&
      authState.session?.access_token === token && getCentralReadScope() === scope;
    refresh.promise = (async () => {
    const response = await apiRequest(API_ADMIN_USERS, {
      method: "GET",
      timeoutMs: 9000,
      isCurrent,
    });
    if (!isCurrent()) return false;
    if (response.ok && Array.isArray(response.payload?.users)) {
      authState.users = response.payload.users.map((user) => normalizeAuthUser(user)).filter((user) => user.id);
      authState.roles = Array.isArray(response.payload.roles) ? response.payload.roles : authState.roles;
      const refreshedCurrentUser = authState.users.find((user) => user.id === authState.currentUser?.id);
      if (refreshedCurrentUser) {
        authState.currentUser = refreshedCurrentUser;
        notifyAuthChange(refreshedCurrentUser);
      }
      return true;
    }
    if (!authState.users.length && authState.currentUser) {
      authState.users = [authState.currentUser];
    }
    return false;
    })();
    try {
      return await refresh.promise;
    } finally {
      if (userCacheRefresh === refresh) userCacheRefresh = null;
    }
  }
  async function refreshCurrentUserProfile(sessionUserId = "") {
    const normalizedSessionUserId = String(sessionUserId || "");
    const session = authState.session, token = session?.access_token, scope = getCentralReadScope();
    if (!token || !scope || normalizedSessionUserId !== session.user?.id) return null;
    if (currentUserProfileRefresh?.session === session && currentUserProfileRefresh.token === token && currentUserProfileRefresh.scope === scope) {
      return currentUserProfileRefresh.promise;
    }
    const refresh = { session, token, scope, promise: null };
    currentUserProfileRefresh = refresh;
    const isCurrent = () => currentUserProfileRefresh === refresh && authState.session === session &&
      authState.session?.access_token === token && getCentralReadScope() === scope;
    refresh.promise = (async () => {
    const requestProfile = () => apiRequest(`${API_ADMIN_USERS}?me=1`, {
      method: "GET",
      timeoutMs: 8000,
      isCurrent,
    });
    let response = await requestProfile();
    // The API also returns 401 when it cannot reach the identity provider.
    if (response.status === 401 && isCurrent()) response = await requestProfile();
    if (!isCurrent()) return null;
    const meUser = response.payload?.user || response.payload?.payload?.user || null;
    const verified = response.ok && meUser?.id === normalizedSessionUserId;
    if (response.status === 401 || (profileReverificationNeeded && !verified)) {
      profileReverificationNeeded = true;
      workspacePreviewOwnerId = "";
      clearAuthState();
      showLogin();
      toFormError(SESSION_RESTORE_ERROR, true);
      return null;
    }
    if (!verified) {
      if (workspacePreviewOwnerId || verifiedStorageAdmin) {
        verifiedStorageAdmin = "";
        workspacePreviewOwnerId = "";
        notifyAuthChange(authState.currentUser);
      }
      return null;
    }
    profileReverificationNeeded = false;
    const profile = normalizeAuthUser(meUser);
    const assignedRole = normalizeRoleForAuth(meUser.appMetadataRole ?? meUser.app_metadata?.role, "");
    verifiedStorageAdmin = assignedRole === profile.role ? storageAdminKey(profile) : "";
    workspacePreviewOwnerId = response.payload.canPreviewWorkspaces === true ? normalizedSessionUserId : "";
    setCurrentUserFromSession(meUser);
    return authState.currentUser;
    })();
    try {
      return await refresh.promise;
    } finally {
      if (currentUserProfileRefresh === refresh) currentUserProfileRefresh = null;
    }
  }
  function queuePostAuthHydration(session = authState.session, verifiedUser = null) {
    const queuedSession = session?.access_token ? session : authState.session;
    const sessionUserId = queuedSession?.user?.id || "";
    if (!queuedSession?.access_token || !sessionUserId) {
      return;
    }
    if (postAuthHydrationTimer) {
      window.clearTimeout(postAuthHydrationTimer);
    }
    const runId = ++postAuthHydrationRunId;
    const token = queuedSession.access_token, scope = getCentralReadScope();
    const isCurrent = () => runId === postAuthHydrationRunId && authState.session?.access_token === token;
    // Carry the just-verified profile into this startup task only. Recheck after a delayed timer or any auth change.
    const queuedAt = Date.now();
    const stillVerified = () => verifiedUser?.id === sessionUserId && verifiedUser.status === "active" &&
      verifiedUser === authState.currentUser && queuedSession === authState.session && isCurrent() &&
      !profileReverificationNeeded && !authState.isSigningOut && scope && scope === getCentralReadScope();
    // Supabase can echo the restored session while its first team read is still running.
    isDuplicateInitialSession = verifiedUser ? candidate => stillVerified() &&
      candidate.access_token === token && JSON.stringify(candidate.user) === JSON.stringify(queuedSession.user) : null;
    postAuthHydrationTimer = window.setTimeout(async () => {
      postAuthHydrationTimer = 0;
      try {
        if (!isCurrent()) return;
        if (!stillVerified() || Date.now() - queuedAt >= 1000) {
          await refreshCurrentUserProfile(sessionUserId).catch(() => null);
        }
        if (!isCurrent()) return;
        await hydrateCentralState({ fresh: true, initialHome: true }).catch(() => false);
      } finally {
        if (runId === postAuthHydrationRunId) isDuplicateInitialSession = null;
      }
      if (!isCurrent()) return;
      await refreshUserCache().catch(() => false);
      if (runId !== postAuthHydrationRunId) {
        return;
      }
      const refreshedUser = authState.users.find((candidate) => candidate.id === sessionUserId);
      if (refreshedUser) {
        setCurrentUserFromSession(refreshedUser);
      } else if (authState.currentUser?.id) {
        notifyAuthChange(authState.currentUser);
      }
    }, 0);
  }
  function setCurrentUserById(userId) {
    const nextUser = authState.users.find((candidate) => candidate.id === userId) || null;
    if (!nextUser) {
      return;
    }
    authState.currentUser = nextUser;
    notifyAuthChange(nextUser);
  }
  function setCurrentUserFromSession(sessionUser) {
    const nextUser = normalizeAuthUser(sessionUser);
    if (!nextUser.id) {
      authState.currentUser = null;
      notifyAuthChange(null);
      return;
    }
    mergeAuthUser(nextUser, { setCurrent: true });
  }
  // Only the signed-in account's server profile can grant storage access.
  // A cached session, directory selection or workspace preview cannot grant it.
  function storageAdminKey(user) {
    if (!user?.id || !user.clubId || !user.teamId || user.playerOnly || user.status !== "active" ||
        (user.role !== "admin" && user.role !== "team-admin")) return "";
    const claims = authState.session?.user?.app_metadata || {};
    return JSON.stringify([user.id, claims.organizationId || claims.organization_id || user.organizationId || "",
      user.clubId, user.teamId, user.role]);
  }
  function getStorageHealthScope() {
    const { session, currentUser } = authState;
    if (authState.devMode || profileReverificationNeeded || authState.isSigningOut ||
        !verifiedStorageAdmin || session?.user?.id !== currentUser?.id ||
        verifiedStorageAdmin !== storageAdminKey(currentUser)) return "";
    return getCentralReadScope();
  }
  function canPreviewWorkspaces(user) {
    const currentUser = authState.currentUser;
    if (!user?.id || user.id !== currentUser?.id || isPausedAccount(currentUser) ||
        normalizeRoleForAuth(currentUser.role, "") !== "admin") return false;
    if (authState.devMode) return currentUser.id === "dev-user-mak";
    const session = authState.session;
    return Boolean(session?.access_token && session.user?.id === currentUser.id &&
      workspacePreviewOwnerId === currentUser.id);
  }
  function isPausedAccount(user) {
    return String(user?.status || "").trim().toLowerCase() === "paused";
  }
  function isPlayerPortalSession(session) {
    return session?.user?.app_metadata?.role === "player-portal";
  }
  async function hydrateCurrentUser(session = null, options = {}) {
    if (isPlayerPortalSession(session)) {
      await signOut({ remote: false });
      return null;
    }
    const nextSession = session?.access_token ? session : null;
    const nextSessionUser = session?.user || null;
    const waitForCentral = options.waitForCentral !== false;
    const waitForProfile = options.waitForProfile !== false;
    if (!nextSession || !nextSessionUser) {
      authState.currentUser = null;
      authState.session = null;
      authState.users = [];
      notifyAuthChange(null);
      return null;
    }
    authState.session = nextSession;
    const sessionUserId = nextSessionUser.id;
    setCurrentUserFromSession(nextSessionUser);
    const verifiedUser = waitForProfile ? await refreshCurrentUserProfile(sessionUserId) : null;
    if (!waitForCentral) {
      queuePostAuthHydration(nextSession, verifiedUser);
      return authState.currentUser;
    }
    try {
      await withTimeout(hydrateCentralState({ fresh: true, initialHome: true }), 12000, "Central app data is still loading.");
    } catch {
      hydrateCentralState({ fresh: true }).catch(() => {});
    }
    try {
      await withTimeout(refreshUserCache(), 8000, "User list is still loading.");
    } catch {
      refreshUserCache().catch(() => {});
    }
    if (!authState.currentUser && sessionUserId) {
      setCurrentUserById(sessionUserId);
    }
    if (!authState.currentUser?.id) {
      authState.currentUser = null;
      authState.users = [];
      notifyAuthChange(null);
    } else if (authState.currentUser.id) {
      notifyAuthChange(authState.currentUser);
    }
    return authState.currentUser;
  }
  async function signInWithIdentifier(identifier, password) {
    if (authState.devMode) return signInWithDevAuth(identifier, password);
    if (!authState.supabase) return { ok: false, reason: "Authentication is not ready. Open footballscience.xyz." };
    const cleanIdentifier = String(identifier || "").trim().toLowerCase();
    const cleanPassword = String(password || "").trim();
    if (!cleanIdentifier || !cleanPassword) return { ok: false, reason: "Username and password are required." };
    let email = cleanIdentifier;
    let foundByUsername = false;
    if (!cleanIdentifier.includes("@")) {
      const lookup = await lookupAuthUser(cleanIdentifier);
      if (lookup?.email) { foundByUsername = true; email = lookup.email; }
    }
    try {
      const loginResponse = await apiRequest(API_AUTH_LOGIN,{method:"POST",skipAuth:true,timeoutMs:65000,body:JSON.stringify({email,password:cleanPassword})});
      if (!loginResponse.ok) {
        const proxyReason = String(loginResponse.payload?.reason || "");
        const shouldTryDirectLogin = [0, 404, 405, 500, 502, 503].includes(Number(loginResponse.status)) ||
          /network|method not allowed|not found|configured/i.test(proxyReason);
        if (shouldTryDirectLogin) {
          const directResult = await withTimeout(
            authState.supabase.auth.signInWithPassword({email,password:cleanPassword}),
            55000,
            "Login is taking too long. Check your network and try again."
          );
          if (directResult.error) {
            loginResponse.payload = { reason: directResult.error.message || proxyReason || "Invalid username or password." };
          } else if (directResult.data?.session) {
            await hydrateCurrentUser(directResult.data.session, { waitForCentral: false, waitForProfile: true });
            if (isPlayerPortalSession(directResult.data.session)) return { ok: false, reason: PLAYER_PORTAL_SIGN_IN };
            if (isPausedAccount(authState.currentUser)) { await signOut(); return { ok: false, reason: "This account is paused. Contact an admin." }; }
            return authState.currentUser ? { ok: true } : { ok: false, reason: SESSION_RESTORE_ERROR };
          }
        }
        const message = String(loginResponse.payload?.reason || "").toLowerCase();
          if (foundByUsername && message.includes("invalid")) return {ok:false,reason:"Incorrect username or password."};
          if (!cleanIdentifier.includes("@") && message.includes("invalid")) return {ok:false,reason:"Incorrect username or password. Try email or reset password."};
        if (message.includes("invalid")) return {ok:false,reason:"Invalid login credentials."};
        return { ok: false, reason: loginResponse.payload?.reason || "Invalid username or password." };
      }
      const session = loginResponse.payload?.session || null;
      if (!session?.access_token || !session?.refresh_token) return { ok: false, reason: "Could not start a session." };
      if (isPlayerPortalSession(session)) return { ok: false, reason: PLAYER_PORTAL_SIGN_IN };
      const saved = await withTimeout(
        authState.supabase.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token }),
        12000,
        SESSION_SAVE_ERROR,
      );
      const savedSession = saved?.data?.session;
      if (saved?.error || !savedSession?.access_token || !savedSession.user?.id || savedSession.user.id !== session.user?.id) {
        return { ok: false, reason: SESSION_SAVE_ERROR };
      }
      await hydrateCurrentUser(savedSession, { waitForCentral: false, waitForProfile: true });
      if (isPausedAccount(authState.currentUser)) { await signOut(); return { ok: false, reason: "This account is paused. Contact an admin." }; }
      return authState.currentUser ? { ok: true } : { ok: false, reason: SESSION_RESTORE_ERROR };
    } catch (error) {
      return { ok: false, reason: error?.message || "Sign in failed." };
    }
  }
  async function adminCreateUser(values = {}) {
    if (authState.devMode) {
      const now = new Date().toISOString();
      const createdUser = normalizeAuthUser({
        id: `dev-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        email: values.email,
        firstName: values.firstName || "New",
        lastName: values.lastName || "User",
        username: values.username || values.email,
        role: values.role || "coach",
        title: values.title || "Coach",
        department: values.department || "Football",
        clubId: values.clubId || DEFAULT_CLUB_ID,
        clubName: values.clubName || "North Carolina Courage",
        teamId: values.teamId || DEFAULT_TEAM_ID,
        teamName: values.teamName || values.team || "North Carolina Courage",
        team: values.team || values.teamName || "North Carolina Courage",
        status: values.status || "active",
        createdAt: now,
      });
      authState.users = [createdUser, ...authState.users];
      return { ok: true, status: 200, user: createdUser, generatedPassword: DEV_AUTH_PASSWORD };
    }
    const response = await apiRequest(API_ADMIN_USERS, {
      method: "POST",
      body: JSON.stringify(values),
    });
    if (!response.ok) {
      const reasonFromPayload =
        response.payload?.reason ||
        response.payload?.error_description ||
        response.payload?.error ||
        response.payload?.message ||
        "";
      return {
        ok: false,
        status: response.status,
        reason: reasonFromPayload
          ? `Create user failed (${response.status}): ${reasonFromPayload}`
          : `Create user failed (${response.status}).`,
      };
    }
    const createdUser = response.payload?.user || null;
    if (createdUser?.id) {
      mergeAuthUser(createdUser);
    }
    await refreshUserCache();
    return {
      ok: true,
      status: response.status,
      user: createdUser,
      generatedPassword: response.payload?.generatedPassword || null,
    };
  }
  async function adminUpdateUser(userId, values = {}) {
    if (!String(userId || "").trim()) {
      return { ok: false, reason: "Missing user id." };
    }
    if (authState.devMode) {
      const existingUser = authState.users.find((user) => user.id === userId);
      if (!existingUser) {
        return { ok: false, reason: "User could not be found." };
      }
      const updatedUser = normalizeAuthUser({
        ...existingUser,
        ...values,
        user_metadata: {
          ...existingUser,
          ...values,
        },
        app_metadata: {
          role: values.role || existingUser.role,
          status: values.status || existingUser.status,
        },
      });
      authState.users = authState.users.map((user) => (user.id === userId ? updatedUser : user));
      if (authState.currentUser?.id === userId) {
        authState.currentUser = updatedUser;
        notifyAuthChange(updatedUser);
      }
      return { ok: true, user: updatedUser, generatedPassword: null };
    }
    const response = await apiRequest(`${API_ADMIN_USERS}?userId=${encodeURIComponent(userId)}`, {
      method: "PUT",
      timeoutMs: 20000,
      body: JSON.stringify(values),
    });
    if (!response.ok) {
      return {
        ok: false,
        reason: response.payload?.reason || `Could not save the change (${response.status}).`,
      };
    }
    const updatedUser = response.payload?.user || null;
    if (updatedUser?.id) {
      mergeAuthUser(updatedUser, { setCurrent: updatedUser.id === authState.currentUser?.id });
    }
    try {
      await withTimeout(refreshUserCache(), 9000, "User list refresh took too long.");
    } catch {
      refreshUserCache().catch(() => {});
    }
    return {
      ok: true,
      user: updatedUser,
      generatedPassword: response.payload?.generatedPassword || null,
    };
  }
  async function uploadProfileImage(userId, imageDataUrl, values = {}) {
    if (!String(userId || "").trim()) {
      return { ok: false, reason: "Missing user id." };
    }
    if (!String(imageDataUrl || "").startsWith("data:image/")) {
      return { ok: false, reason: "Choose an image file." };
    }
    if (authState.devMode) {
      const existingUser = authState.users.find((user) => user.id === userId);
      if (!existingUser) {
        return { ok: false, reason: "User could not be found." };
      }
      const updatedUser = {
        ...existingUser,
        ...values,
        profileImageUrl: imageDataUrl,
        updatedAt: new Date().toISOString(),
      };
      authState.users = authState.users.map((user) => (user.id === userId ? updatedUser : user));
      if (authState.currentUser?.id === userId) {
        authState.currentUser = updatedUser;
        notifyAuthChange(updatedUser);
      }
      return { ok: true, user: updatedUser, profileImageUrl: imageDataUrl };
    }
    const response = await apiRequest(API_PROFILE_IMAGE, {
      method: "POST",
      timeoutMs: 26000,
      body: JSON.stringify({
        userId,
        imageDataUrl,
        profile: values,
      }),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        reason: response.payload?.reason || `Profile image could not be saved (${response.status}).`,
      };
    }
    const updatedUser = response.payload?.user || null;
    if (updatedUser?.id) {
      mergeAuthUser(updatedUser, { setCurrent: updatedUser.id === authState.currentUser?.id });
    }
    return {
      ok: true,
      status: response.status,
      user: updatedUser,
      profileImageUrl: response.payload?.profileImageUrl || updatedUser?.profileImageUrl || "",
    };
  }
  async function removeProfileImage(userId) {
    if (!String(userId || "").trim()) {
      return { ok: false, reason: "Missing user id." };
    }
    if (authState.devMode) {
      return adminUpdateUser(userId, { profileImageUrl: "" });
    }
    const response = await apiRequest(API_PROFILE_IMAGE, {
      method: "DELETE",
      timeoutMs: 18000,
      body: JSON.stringify({ userId }),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        reason: response.payload?.reason || `Profile image could not be removed (${response.status}).`,
      };
    }
    const updatedUser = response.payload?.user || null;
    if (updatedUser?.id) {
      mergeAuthUser(updatedUser, { setCurrent: updatedUser.id === authState.currentUser?.id });
    }
    return {
      ok: true,
      status: response.status,
      user: updatedUser,
    };
  }
  async function adminRemoveUser(userId) {
    if (authState.devMode) {
      if (authState.currentUser?.id === userId) {
        await signOut();
        return { ok: true };
      }
      authState.users = authState.users.filter((user) => user.id !== userId);
      return { ok: true };
    }
    const response = await apiRequest(`${API_ADMIN_USERS}?userId=${encodeURIComponent(userId)}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      return { ok: false, reason: response.payload?.reason || "User could not be removed." };
    }
    if (authState.currentUser?.id === userId) {
      await signOut();
      return { ok: true };
    }
    authState.users = authState.users.filter((user) => user.id !== userId);
    await refreshUserCache();
    return { ok: true };
  }
  async function adminSendReset(userId, expectedEmail) {
    if (authState.devMode) {
      return { ok: true, userId };
    }
    const response = await apiRequest(API_SEND_RESET, {
      method: "POST",
      body: JSON.stringify({ userId, expectedEmail }),
    });
    if (!response.ok) {
      return { ok: false, reason: response.payload?.reason || "Reset code could not be sent." };
    }
    return { ok: true };
  }
  async function adminGetAuditLog(limit = 80) {
    if (authState.devMode) {
      return { ok: true, entries: [], updatedAt: "" };
    }
    const response = await apiRequest(`${API_AUDIT_LOG}?limit=${encodeURIComponent(limit)}`, {
      method: "GET",
      timeoutMs: 9000,
    });
    if (!response.ok) {
      return { ok: false, reason: response.payload?.reason || "Audit log could not be loaded." };
    }
    return {
      ok: true,
      entries: Array.isArray(response.payload?.entries) ? response.payload.entries : [],
      updatedAt: response.payload?.updatedAt || "",
    };
  }
  async function recordAuditEvent(event = {}) {
    if (authState.devMode) {
      return { ok: true, localDev: true };
    }
    const response = await apiRequest(API_AUDIT_LOG, {
      method: "POST",
      body: JSON.stringify(event || {}),
      timeoutMs: 9000,
    });
    if (!response.ok) {
      return { ok: false, reason: response.payload?.reason || "Audit event could not be saved." };
    }
    return { ok: true };
  }
  async function recordMedicalDatabaseEvent(event = {}) {
    if (authState.devMode) {
      return { ok: true, localDev: true, stored: false, canonicalStored: true };
    }
    const response = await apiRequest(API_MEDICAL, {
      method: "POST",
      body: JSON.stringify(event || {}),
      timeoutMs: 15000,
    });
    if (!response.ok) {
      return {
        ok: false,
        stored: Boolean(response.payload?.stored),
        canonicalStored: response.payload?.canonicalStored === true,
        eventId: response.payload?.eventId || "",
        processingStatus: response.payload?.processingStatus || "",
        code: response.payload?.code === "medical_recommendation_changed" ? "medical_recommendation_changed" : "",
        reason: response.payload?.reason || "Medical database event could not be saved.",
      };
    }
    return {
      ok: true,
      stored: Boolean(response.payload?.stored),
      canonicalStored: response.payload?.canonicalStored === true,
      enabled: response.payload?.enabled !== false,
      duplicate: Boolean(response.payload?.duplicate),
      eventId: response.payload?.eventId || "",
      processingStatus: response.payload?.processingStatus || "",
      revision: Number(response.payload?.revision) || 0,
      payloadHash: response.payload?.payloadHash || "",
    };
  }
  async function getSessionHistory(date, limit = 50) {
    if (authState.devMode) {
      return { ok: true, entries: [], updatedAt: "" };
    }
    const params = new URLSearchParams();
    if (date) {
      params.set("date", date);
    }
    params.set("limit", String(limit));
    const response = await apiRequest(`${API_SESSION_HISTORY}?${params.toString()}`, {
      method: "GET",
      timeoutMs: 9000,
    });
    if (!response.ok) {
      return { ok: false, reason: response.payload?.reason || "Session history could not be loaded." };
    }
    return {
      ok: true,
      entries: Array.isArray(response.payload?.entries) ? response.payload.entries : [],
      updatedAt: response.payload?.updatedAt || "",
    };
  }
  async function restoreSessionHistory(entryId, mode = "before") {
    if (authState.devMode) {
      return { ok: false, reason: "Session history restore is only available online." };
    }
    const response = await apiRequest(API_SESSION_HISTORY, {
      method: "POST",
      timeoutMs: 20000,
      body: JSON.stringify({
        action: "restore",
        entryId,
        mode,
      }),
    });
    if (!response.ok) {
      return { ok: false, reason: response.payload?.reason || "Session could not be restored." };
    }
    return {
      ok: true,
      date: response.payload?.date || "",
      value: response.payload?.value || "",
      updatedAt: response.payload?.updatedAt || "",
    };
  }
  async function getPresence() {
    if (authState.devMode) {
      return { ok: true, entries: [], updatedAt: "" };
    }
    const response = await apiRequest(API_PRESENCE, {
      method: "GET",
      referrerPolicy: "no-referrer",
      timeoutMs: 7000,
    });
    if (!response.ok) {
      return { ok: false, reason: response.payload?.reason || "Presence could not be loaded." };
    }
    return {
      ok: true,
      entries: Array.isArray(response.payload?.entries) ? response.payload.entries : [],
      updatedAt: response.payload?.updatedAt || "",
    };
  }
  async function updatePresence(status = "online", values = {}) {
    if (authState.devMode) {
      return { ok: true, entries: [], updatedAt: new Date().toISOString(), localDev: true };
    }
    const response = await apiRequest(API_PRESENCE, {
      method: "POST",
      referrerPolicy: "no-referrer",
      timeoutMs: 7000,
      isCurrent: values.isCurrent,
      body: JSON.stringify({
        status,
        tabId: values.tabId,
        sequence: values.sequence,
        focused: values.focused === true,
        activityAgeMs: values.activityAgeMs,
        workspaceId: values.workspaceId || "",
        tab: values.tab || "",
      }),
    });
    if (!response.ok) {
      return { ok: false, reason: response.payload?.reason || "Presence could not be updated." };
    }
    return {
      ok: true,
      entries: Array.isArray(response.payload?.entries) ? response.payload.entries : null,
      updatedAt: response.payload?.updatedAt || "",
    };
  }
  function clearAuthState() {
    authState.currentUser = null;
    authState.session = null;
    authState.users = [];
    notifyAuthChange(null);
  }
  function clearStoredAuthArtifacts() {
    if (typeof window === "undefined") {
      return;
    }
    const clearStorage = (storage) => {
      if (!storage) {
        return;
      }
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (!key) {
          continue;
        }
        const lowered = key.toLowerCase();
        if (lowered.startsWith("sb-") || lowered.includes("supabase")) {
          storage.removeItem(key);
        }
      }
    };
    try {
      clearStorage(window.localStorage);
      clearStorage(window.sessionStorage);
    } catch {}
    try {
      const cookieBits = document.cookie ? document.cookie.split(";") : [];
      cookieBits.forEach((cookie) => {
        const name = cookie.split("=")[0]?.trim();
        if (!name) {
          return;
        }
        if (!name.toLowerCase().includes("supabase")) {
          return;
        }
        document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;`;
      });
    } catch {}
  }
  async function signOut(options = {}) {
    const shouldSignOutRemote = options.remote !== false && authState.supabase && !authState.isSigningOut;
    const remoteSignOut = shouldSignOutRemote
      ? (async () => {
          authState.isSigningOut = true;
          try {
            const { error } = await withTimeout(
              authState.supabase.auth.signOut({ scope: "global" }),
              5000,
              "Sign out took too long."
            );
            if (error) {
              console.warn("Sign out warning:", error);
            }
          } catch (error) {
            console.warn("Sign out failed:", error);
          } finally {
            authState.isSigningOut = false;
          }
        })()
      : Promise.resolve();
    clearAuthState();
    if (authState.devMode) {
      authState.users = getDevAuthUsers();
      const devUser = authState.users[0] || null;
      if (devUser) {
        authState.currentUser = devUser;
        writeDevAuthSession(devUser.id);
      }
    }
    clearStoredAuthArtifacts();
    purgeLegacyLocalAccountStorage();
    setProfileMenuOpen(false);
    if (authState.devMode && authState.currentUser) {
      showPlatform(authState.currentUser);
      return;
    }
    showLogin();
    remoteSignOut.catch((error) => {
      if (error) {
        console.warn("Sign out cleanup failed:", error);
      }
    });
  }
  function setProfileMenuOpen(isOpen) {
    const profileMenuButton = document.getElementById("profileMenuButton");
    const profileMenu = document.getElementById("profileMenu");
    if (!profileMenuButton || !profileMenu) {
      return;
    }
    profileMenu.hidden = !isOpen;
    profileMenuButton.setAttribute("aria-expanded", isOpen ? "true" : "false");
  }
  function isProfileMenuOpen() {
    const profileMenu = document.getElementById("profileMenu");
    return Boolean(profileMenu && !profileMenu.hidden);
  }
  function revealPlatformShell(user = authState.currentUser, initialShell = false) {
    document.body.classList.remove("is-auth-locked");
    document.body.classList.remove("is-booting");
    document.body.classList.add("is-authenticated");
    const loginScreen = document.getElementById("loginScreen");
    const hubShell = document.getElementById("hubShell");
    if (loginScreen) {
      loginScreen.hidden = true;
    }
    if (hubShell) {
      hubShell.hidden = false;
    }
    notifyAuthChange(user, initialShell);
    window.dispatchEvent(new Event("resize"));
    if (pendingSignInUserId && pendingSignInUserId === user?.id) {
      pendingSignInUserId = "";
      window.dispatchEvent(new CustomEvent("platform:interactive-sign-in", { detail: { userId: user.id } }));
    }
  }
  function showPlatform(user) {
    document.body.classList.remove("is-auth-locked");
    document.body.classList.add("is-authenticated");
    const loginScreen = document.getElementById("loginScreen");
    const hubShell = document.getElementById("hubShell");
    if (loginScreen) {
      loginScreen.hidden = true;
    }
    if (window.__footballScienceAppReady) {
      revealPlatformShell(user);
      return;
    }
    document.body.classList.add("is-booting");
    if (hubShell) {
      hubShell.hidden = true;
    }
    notifyAuthChange(user);
  }
  function showLogin() {
    const password = document.getElementById("loginPassword");
    const username = document.getElementById("loginUsername");
    document.body.classList.add("is-auth-locked");
    document.body.classList.remove("is-authenticated");
    document.body.classList.remove("is-booting");
    document.getElementById("loginScreen").hidden = false;
    document.getElementById("hubShell").hidden = true;
    if (password) {
      password.value = "";
    }
    if (username) {
      username.focus();
    }
  }
  window.platformMarkAppReady = () => {
    window.__footballScienceAppReady = true;
    const user = authState.currentUser;
    if (!user) return;
    const { activeWorkspace, appReady } = document.body.dataset;
    // The entry import has finished binding controls. Reveal the authorized
    // shell in this frame even if the workspace is still fetching its list.
    if (user === window.platformSession && appReady === "true" &&
        document.body.classList.contains("is-authenticated") &&
        (activeWorkspace === "home" || activeWorkspace === "idp") &&
        document.querySelector("#workspaceList button:not([disabled])") &&
        document.querySelector('.workspace-view.is-active[data-workspace-view="' + activeWorkspace + '"]')) {
      revealPlatformShell(user, true);
      return;
    }
    document.getElementById("hubShell").hidden = false;
    requestAnimationFrame(() => {
      if (authState.currentUser) revealPlatformShell(authState.currentUser);
    });
  };
  async function readSupabaseSession() {
    if (authSessionReadPromise) {
      return authSessionReadPromise;
    }
    authSessionReadPromise = (async () => {
    try {
      return await withTimeout(authState.supabase.auth.getSession(), 8000, "Session lookup timed out.");
    } catch (error) {
      return { data: { session: null }, error };
    } finally {
      authSessionReadPromise = null;
    }
    })();
    return authSessionReadPromise;
  }
  async function hydrateFromExistingSession() {
    let sessionResult = await readSupabaseSession();
    if (sessionResult?.error && !ENDED_SESSION_ERRORS.has(sessionResult.error.code)) {
      sessionResult = await readSupabaseSession();
    }
    const { data, error } = sessionResult || {};
    if (error) {
      if (ENDED_SESSION_ERRORS.has(error.code)) {
        await signOut({ remote: false });
      } else {
        toFormError(SESSION_RESTORE_ERROR, true);
      }
      return;
    }
    if (data?.session) {
      authState.session = data.session;
      await hydrateCurrentUser(data.session, { waitForCentral: false, waitForProfile: true });
      if (!authState.currentUser) return;
      const expiresAtMs = Number(data.session.expires_at || 0) * 1000;
      if (expiresAtMs && expiresAtMs - Date.now() < 60 * 1000) {
        refreshAccessToken().catch(() => null);
      }
      if (isPausedAccount(authState.currentUser)) {
        await signOut();
      }
    }
  }
  async function bootAuth() {
    if (isLocalFileHost()) {
      window.location.replace(ONLINE_APP_URL);
      return;
    }
    if (shouldForceCanonicalHost()) {
      redirectToCanonicalHost();
      return;
    }
    await ensureDomReady();
    purgeLegacyLocalAccountStorage();
    const loginForm = document.getElementById("loginForm");
    const usernameInput = document.getElementById("loginUsername");
    const passwordInput = document.getElementById("loginPassword");
    const logoutButton = document.getElementById("logoutButton");
    const profileMenuButton = document.getElementById("profileMenuButton");
    const profileMenu = document.getElementById("profileMenu");
    const forgotPasswordToggle = document.getElementById("forgotPasswordToggle");
    let loginSubmissionPending = false;
    setLoginBusy(true, "Loading...");
    const loginInitSafetyTimer = window.setTimeout(() => {
      if (!authState.isReady && !authState.supabase && !authState.devMode) {
        toFormError("Authentication is still loading. Reload the page and try again.", true);
        setLoginBusy(false);
      }
    }, 12000);
    const attachSharedAuthUiHandlers = () => {
      if (forgotPasswordToggle) {
        import("./src/modules/auth/staff-password-recovery.mjs")
          .then(({ mountStaffPasswordRecovery }) => mountStaffPasswordRecovery())
          .catch(() => {
            forgotPasswordToggle.disabled = true;
            forgotPasswordToggle.textContent = "Password reset unavailable. Go online and reload.";
          });
      }
      profileMenuButton?.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        setProfileMenuOpen(!isProfileMenuOpen());
      });
      profileMenu?.addEventListener("click", (event) => {
        const workspaceTrigger = event.target.closest("[data-open-workspace]");
        if (!workspaceTrigger) {
          return;
        }
        setProfileMenuOpen(false);
        requestWorkspaceOpen(workspaceTrigger.dataset.openWorkspace);
      });
      document.addEventListener("click", (event) => {
        if (!isProfileMenuOpen() || event.target.closest(".platform-account-menu")) {
          return;
        }
        setProfileMenuOpen(false);
      });
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !isProfileMenuOpen()) {
          return;
        }
        setProfileMenuOpen(false);
        profileMenuButton?.focus();
      });
      document.addEventListener("click", (event) => {
        const workspaceTrigger = event.target.closest("[data-open-workspace]");
        if (!workspaceTrigger) {
          return;
        }
        requestWorkspaceOpen(workspaceTrigger.dataset.openWorkspace);
      });
      logoutButton?.addEventListener("click", async () => {
        setProfileMenuOpen(false);
        await signOut();
      });
    };
    loginForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (loginSubmissionPending) return;
      if (!usernameInput || !passwordInput) {
        toFormError("Login form is not ready yet.");
        return;
      }
      const identifier = usernameInput.value;
      loginSubmissionPending = true;
      setLoginBusy(true, "Signing in...");
      toFormError("Checking login...");
      try {
        const result = await withTimeout(
          signInWithIdentifier(identifier, passwordInput.value),
          30000,
          "Login is taking too long. Reload the page and try again."
        );
        if (!result?.ok) {
          toFormError(result.reason || "Login failed.", true);
          return;
        }
        toFormError("");
        if (!authState.devMode) pendingSignInUserId = authState.currentUser?.id || "";
        showPlatform(authState.currentUser);
      } catch (error) {
        toFormError(error?.message || "Login failed.", true);
      } finally {
        loginSubmissionPending = false;
        setLoginBusy(false);
      }
    });
    attachSharedAuthUiHandlers();
    if (isLocalDevelopmentSurface()) {
      initializeDevAuth();
      setLoginBusy(false);
      return;
    }
    let clientConfigResponse = null;
    const cachedClientConfig = readCachedClientConfig();
    try {
      const configPayload = await withTimeout(
        (window.platformConfigRequest ?? fetch(API_CLIENT_CONFIG, { credentials: "omit", cache: "no-store" })).then(readJsonResponse),
        12000, "Auth settings timed out."
      );
      if (!configPayload?.ok || !configPayload.url || !configPayload.anonKey) {
        throw new Error(configPayload?.reason || "Supabase settings are not available.");
      }
      resolveBuildId(configPayload.buildId || "");
      clientConfigResponse = configPayload;
      writeCachedClientConfig(clientConfigResponse);
    } catch (error) {
      resolveBuildId("");
      if (cachedClientConfig) {
        clientConfigResponse = cachedClientConfig;
        toFormError("Using cached authentication configuration.", false);
      } else {
        window.clearTimeout(loginInitSafetyTimer);
        toFormError(error?.message || "Could not initialize authentication.", true);
        showLogin();
        authState.isReady = true;
        setLoginBusy(false);
        return;
      }
    }
    if (!clientConfigResponse) {
      window.clearTimeout(loginInitSafetyTimer);
      toFormError("Could not initialize authentication.", true);
      showLogin();
      authState.isReady = true;
      setLoginBusy(false);
      return;
    }
    try {
      await withTimeout(loadScript(SUPABASE_CDN), 15000, "Auth client took too long to load.");
    } catch (error) {
      window.clearTimeout(loginInitSafetyTimer);
      toFormError(error?.message || "Auth client failed.", true);
      showLogin();
      authState.isReady = true;
      setLoginBusy(false);
      return;
    }
    if (!window.supabase || !window.supabase.createClient) {
      window.clearTimeout(loginInitSafetyTimer);
      toFormError("Auth client failed.");
      showLogin();
      authState.isReady = true;
      setLoginBusy(false);
      return;
    }
    authState.supabase = window.supabase.createClient(clientConfigResponse.url, clientConfigResponse.anonKey, {auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:false}});
    await hydrateFromExistingSession();
    if (!authState.currentUser) {
      showLogin();
    } else {
      showPlatform(authState.currentUser);
    }
    authState.isReady = true;
    window.clearTimeout(loginInitSafetyTimer);
    setLoginBusy(false);
    authState.supabase.auth.onAuthStateChange(async (event, session) => {
      // Supabase waits for this notification before returning from a password sign-in.
      // The form verifies the profile after the session save has returned.
      if (event === "SIGNED_IN" && loginSubmissionPending) return;
      if (session) {
        if (authState.session?.access_token === session.access_token && authState.currentUser?.id) {
          if (event !== "INITIAL_SESSION" || !isDuplicateInitialSession?.(session)) queuePostAuthHydration(session);
          showPlatform(authState.currentUser);
          return;
        }
        await hydrateCurrentUser(session, { waitForCentral: false, waitForProfile: true });
        if (authState.currentUser) {
          showPlatform(authState.currentUser);
        } else {
          showLogin();
        }
        return;
      }
      if (event === "SIGNED_OUT") {
        await signOut({ remote: false });
      }
    });
  }
  window.addEventListener("error", event => {
    if (!event.isTrusted || !event.filename || !authState.currentUser?.id) return;
    try {
      const url = new URL(event.filename);
      if (url.origin !== window.location.origin) return;
      const path = url.pathname.match(/^\/src\/modules\/([a-z-]+)\//);
      if (!path && !/^\/(src\/core\/|app(-runtime)?\.js$|platform-auth-boot\.js$)/.test(url.pathname)) return;
      authState.recordIncident(getCentralReadScope(), path?.[1] || "platform", "runtime");
    } catch {}
  });
  window.platformAuthStore = {
    getSessionsOfflineOwner,
    prepareSessionsOffline,
    createUser: adminCreateUser,
    updateUser: adminUpdateUser,
    uploadProfileImage,
    removeProfileImage,
    removeUser: adminRemoveUser,
    sendPasswordReset: adminSendReset,
    getAuditLog: adminGetAuditLog,
    getSessionHistory,
    restoreSessionHistory,
    getPresence,
    updatePresence,
    getUsers: () => authState.users,
    getAccessToken: getModuleAccessToken,
    refreshAccessToken,
    getSupabaseClient: () => authState.supabase,
    isDevMode: () => Boolean(authState.devMode),
    writeUsers: (users) => {
      authState.users = Array.isArray(users) ? users : [];
      return authState.users;
    },
    getCurrentUser: () => authState.currentUser,
    getStorageHealthScope,
    canPreviewWorkspaces,
    setCurrentUser: setCurrentUserById,
    clearCurrentUser: () => {
      authState.currentUser = null;
      authState.users = [];
      authState.session = null;
      if (authState.devMode) {
        writeDevAuthSession("");
      }
      notifyAuthChange(null);
    },
    isAdmin: () => ["admin", "club-admin", "team-admin"].includes(normalizeRoleForAuth(authState.currentUser?.role, "")),
    roles: authState.roles,
  };
  window.footballScienceCentralState={
    readScoutingForReview: async () => {
      const key = SCOUTING_STATE_KEY;
      const scope = getCentralReadScope(), session = authState.session;
      const current = () => scope && scope === getCentralReadScope() && session === authState.session &&
        !authState.devMode && authState.currentUser?.role === "admin" && authState.currentUser.status === "active" &&
        canCurrentUserAutomaticallyWriteCentralStateKey(key);
      if (!current()) return null;
      // A comparison must never hydrate a workspace or acknowledge a pending edit.
      const { ok, payload } = await readCentralStateBatches({ keys: [key], fresh: true, isCurrent: current, verifyOnly: true });
      const metadata = payload.metadata[key];
      if (!current() || !ok || payload.deniedKeys.length || payload.absentKeys.length || metadata?.removed ||
          metadata?.moduleId !== "scouting" || !Number.isSafeInteger(metadata.revision) ||
          typeof payload.entries[key] !== "string") return null;
      return { value: payload.entries[key], revision: metadata.revision };
    },
    canRetryTransferRoom,
    getTransferRoomReview: () => {
      if (!transferRoomReview || transferRoomReview.scope !== getCentralReadScope()) return "";
      const entry = readCentralSyncManifestEntries()["football-transfer-room-v1"];
      if (!entry?.pendingCentralSync || entry.principalScope !== transferRoomReview.scope ||
          medicalRecoveryGeneration(entry) !== transferRoomReview.generation) return "";
      return `Transfer Room has a newer team version. Local differences kept on this device: ${transferRoomReview.sections.join(", ")}.`;
    },
    usesLibraryStorage: key => !authState.devMode && ["football-session-exercise-library-v1", "football-session-exercise-library-folders-v1"].includes(key) && !readCentralSyncManifestEntries()[key]?.pendingCentralSync,
    saveLibrary: async (key, before, after) => (await getLibrarySaveBridge()).save(key, before, after),
    getLibrarySaveState: key => librarySaveBridge?.state(key),
    canReviewLibraryConflict: () => libraryConflictKeys().length > 0,
    reviewLibraryConflict,
    exportLibraryRecovery: async () => (await getLibrarySaveBridge()).exportRecovery(),
    getLibraryStorageMaintenance: () => libraryMaintenance?.scope === getCentralReadScope() && libraryMaintenance.result
      ? { ...libraryMaintenance.result } : null,
    reviewLibraryRecovery: async () => {
      const { openLibrarySaveReview } = await import("./src/modules/exercise-library/library-save-review.mjs");
      return openLibrarySaveReview({ win: window, client: (await getLibrarySaveBridge()).client, getScope: getCentralReadScope,
        refresh: () => hydrateCentralState({ fresh: true, keys: ["football-session-exercise-library-v1", "football-session-exercise-library-folders-v1"] }) });
    },
    hydrate:hydrateCentralState,syncKey:syncCentralStateKey,isCentralKey:isCentralStateKey,isHydrated:()=>centralState.hydrated,getReadScope:getCentralReadScope,canAutoSyncKey:canCurrentUserAutomaticallyWriteCentralStateKey,getCachedValue:getCentralCachedValue,getCachedValueInfo:getCentralCachedValueInfo,setCachedValue:setCentralCachedValue,removeCachedValue:removeCentralCachedValue,getStatus:()=>({...centralState,
      ...(centralState.writeDiagnosisScope && centralState.writeDiagnosisScope !== getCentralReadScope() &&
        { lastWriteError: "", writeDiagnosis: "", writeDiagnosisKey: "", writeDiagnosisScope: "" }),
      ...(centralState.readDiagnosisScope && centralState.readDiagnosisScope !== getCentralReadScope() &&
        { readDiagnosis: "", readDiagnosisScope: "", readRetryBlocked: false }),
    }),
    isReadDeferred,
    getHomeMedical: () => isReadDeferred(MEDICAL_TEAM_STATE_KEY) ? { ...homeMedicalRead.summary } : null,
    isKeyHydrated: (key) => isReadDeferred(key) ? false : key === SESSION_PLANNER_STATE_KEY && !authState.devMode
      ? Boolean(sessionBaselineReadScope && sessionBaselineReadScope === getCentralReadScope() && sessionSaveClient?.isReady()) : centralState.hydrated,
    retryMedicalRecoveryCopy: async (copy, isCurrent) => {
      const { retryMedicalRecoveryCopy } = await import("./src/modules/medical/medical-recovery-retry.mjs");
      return retryMedicalRecoveryCopy({ copy, isCurrent, getScope: getCentralReadScope,
        getToken: () => authState.session?.access_token,
        canWrite: () => !authState.devMode && canCurrentUserAutomaticallyWriteCentralStateKey(MEDICAL_TEAM_STATE_KEY),
        apiRequest, path: "/api/medical-recovery-save", readPath: buildCentralStateReadPath([MEDICAL_TEAM_STATE_KEY], { fresh: true }) });
    },
    readMedicalRecoveryState: async (expectedScope) => {
      const { readMedicalRecoveryCentralState } = await import("./src/modules/medical/medical-recovery-central-read.mjs");
      return readMedicalRecoveryCentralState({ expectedScope, getScope: getCentralReadScope,
        getToken: () => authState.session?.access_token,
        canRead: () => !authState.devMode && canCurrentUserAutomaticallyWriteCentralStateKey(MEDICAL_TEAM_STATE_KEY),
        apiRequest, path: buildCentralStateReadPath([MEDICAL_TEAM_STATE_KEY], { fresh: true }) });
    },
    hydrateSessionState: () => hydrateCentralState({ fresh: true, keys: [SESSION_PLANNER_STATE_KEY] }),
    rememberSessionDraft: (value, previousValue) => sessionSaveClient?.rememberDraft(value, previousValue),
    canManageSessionWarmUp,
    getSessionWorkingCopy: () => getSessionSaveScope() ? sessionSaveClient?.workingCopy?.() || null : null,
    stageSessionWrite: async (value, options) => {
      if (authState.devMode) return { ok: true };
      const actor = JSON.stringify([authState.currentUser?.id, authState.currentUser?.clubId, authState.currentUser?.teamId]);
      const client = await getSessionSaveClient();
      if (actor !== JSON.stringify([authState.currentUser?.id, authState.currentUser?.clubId, authState.currentUser?.teamId])) return { ok: false, reason: "Account or team changed. Local changes were retained." };
      return client.stage(value, { ...options, recoveryContext: {
        scope: JSON.stringify([authState.currentUser.id, centralState.metadata[SESSION_PLANNER_STATE_KEY]?.organizationId || "", authState.currentUser.clubId || "", authState.currentUser.teamId || ""]),
        revision: centralState.metadata[SESSION_PLANNER_STATE_KEY]?.revision || 0,
      } });
    },
    getSessionPendingState: async () => (await getSessionSaveClient()).pendingState(),
    isCachingServerRead: key => {
      if (!key || key !== cachingReadKey || !window.__footballScienceCentralHydrating) return false;
      const entry = readCentralSyncManifestEntries()[key];
      // A scoped Medical refresh can reconcile a pending marker. A full read
      // cache must not replace that edit's own recovery notice or its receipt.
      if (key === MEDICAL_TEAM_STATE_KEY && entry?.pendingCentralSync && !entry.localWritePrepared &&
          !entry.deletedAt && entry.principalScope && entry.principalScope === getCentralReadScope()) return true;
      return !entry?.pendingCentralSync && !entry?.localWritePrepared;
    },
    getMedicalReadAvailability: () => {
      const key = MEDICAL_TEAM_STATE_KEY, cache = getCentralCachedValueInfo(key);
      if (!centralState.hydrated || centralState.hydrating || authState.devMode || centralState.lastError ||
          !cache.readScope || cache.readScope !== getCentralReadScope() || !cache.serverBacked ||
          !(centralState.metadata[key]?.revision > 0) || hasMedicalRecoverySeparation() || volatileMedicalRecoveryMarker ||
          centralState.cacheFallbackKeys?.includes(key)) return "";
      try {
        if (nativeLocalStorageGetItem.call(window.localStorage, MEDICAL_RECOVERY_MARKER_KEY)) return "";
        const native = nativeLocalStorageGetItem.call(window.localStorage, key);
        if (cache.source === "central-read-budget" && !cache.durable && native === null) return "online";
        if (cache.source === "central-hydration" && cache.durable && native === cache.value) return "local";
      } catch { /* No evidence of a current read. */ }
      return "";
    },
    isMedicalCacheFull: () => {
      const key = MEDICAL_TEAM_STATE_KEY, cache = getCentralCachedValueInfo(key);
      return Boolean(centralState.hydrated && !centralState.hydrating && !authState.devMode &&
        cache.readScope && cache.readScope === getCentralReadScope() && cache.source === "central-hydration" &&
        cache.serverBacked && !cache.durable && centralState.cacheFallbackKeys?.includes(key) &&
        centralState.metadata[key]?.revision > 0 && !hasMedicalRecoverySeparation());
    },
    isSessionCacheConfirmed: async () => {
      const scope = getCentralReadScope();
      const client = sessionSaveClient;
      if (!scope || scope !== sessionBaselineReadScope || !hasFullSessionJournalAccess() ||
          !client?.isReady() || !await client.isSettled()) return false;
      const key = SESSION_PLANNER_STATE_KEY;
      const cached = getCentralCachedValueInfo(key);
      return scope === getCentralReadScope() && scope === sessionBaselineReadScope && client === sessionSaveClient &&
        !client.workingCopy() && cached.source === "central-hydration" && cached.serverBacked === true &&
        cached.durable === false && centralState.cacheFallbackKeys?.includes(key) && centralState.metadata[key]?.revision > 0;
    },
    getSessionSaveReviews: async () => (await getSessionSaveClient()).reviews(),
    getSessionCentralValue: async () => (await getSessionSaveClient()).centralValue(),
    getSetPiecesPendingState: async () => (await getSetPiecesSaveClient()).pendingState(),
    refreshSetPiecesLocalView: async () => {
      const client = await getSetPiecesSaveClient();
      const view = await client.project();
      if (!client.isProjectionCurrent(view)) return false;
      setCentralCachedValue(SET_PIECES_ROOM_STATE_KEY, view.value, {
        source: view.pending ? "set-pieces-journal-pending" : "central-acknowledgement",
        durable: false, serverBacked: !view.pending,
      });
      return true;
    },
    getSetPiecesSaveReviews: async () => (await getSetPiecesSaveClient()).reviews(),
    resolveSetPiecesSaveReview: async (playId, central, mode) => {
      const expectedScope = getSetPiecesSaveScope();
      const client = await getSetPiecesSaveClient();
      if (!expectedScope || expectedScope !== getSetPiecesSaveScope()) return { ok: false, reason: "Account or team changed." };
      const result = await client.resolveReview(playId, central, mode);
      if (expectedScope !== getSetPiecesSaveScope()) return { ok: false, reason: "Account or team changed." };
      await hydrateCentralState({ fresh: true });
      return result;
    },
    stageSetPiecesWrite: async (value, options) => {
      if (authState.devMode) return { ok: true };
      const expectedScope = getSetPiecesSaveScope();
      const client = await getSetPiecesSaveClient();
      if (!expectedScope || expectedScope !== getSetPiecesSaveScope()) return { ok: false, reason: "Account or team changed. Local changes were retained." };
      return client.stage(value, options);
    },
    prepareSessionLocalReview: async () => {
      if (!readCentralSyncManifestEntries()[SESSION_PLANNER_STATE_KEY]?.pendingCentralSync) return;
      const user = authState.currentUser;
      if (!user?.id || !canCurrentUserAutomaticallyWriteCentralStateKey(SESSION_PLANNER_STATE_KEY)) return;
      const actor = JSON.stringify([user.id, user.clubId, user.teamId]);
      // Journaled edits already have their own review copies; do not duplicate them as legacy caches.
      if (!await (await getSessionSaveClient()).isSettled()) return;
      if (actor !== JSON.stringify([authState.currentUser?.id, authState.currentUser?.clubId, authState.currentUser?.teamId])) throw new Error("Account or team changed.");
      const value = window.localStorage.getItem(SESSION_PLANNER_STATE_KEY);
      if (typeof value !== "string") return;
      const { createSessionSaveStore } = await import("./src/modules/session-planner/session-save-store.mjs");
      if (actor !== JSON.stringify([authState.currentUser?.id, authState.currentUser?.clubId, authState.currentUser?.teamId]) || !canCurrentUserAutomaticallyWriteCentralStateKey(SESSION_PLANNER_STATE_KEY)) throw new Error("Account or team changed.");
      await createSessionSaveStore().archiveLocal(value, { scope: JSON.stringify([user.id, centralState.metadata[SESSION_PLANNER_STATE_KEY]?.organizationId || "", user.clubId || "", user.teamId || ""]), revision: centralState.metadata[SESSION_PLANNER_STATE_KEY]?.revision || 0 });
    },
    finishSessionLocalReview: async (expectedLocalValue) => {
      const actor = JSON.stringify([authState.currentUser?.id, authState.currentUser?.clubId, authState.currentUser?.teamId]);
      const client = await getSessionSaveClient();
      if (!await client.isSettled() || window.localStorage.getItem(SESSION_PLANNER_STATE_KEY) !== expectedLocalValue) return false;
      if (actor !== JSON.stringify([authState.currentUser?.id, authState.currentUser?.clubId, authState.currentUser?.teamId])) return false;
      const centralValue = client.centralValue();
      if (!centralValue) return false;
      const wasHydrating = window.__footballScienceCentralHydrating;
      window.__footballScienceCentralHydrating = true;
      try {
        cacheCentralStateValue(SESSION_PLANNER_STATE_KEY, mergeCentralStateLocalUiFields(expectedLocalValue, centralValue, SESSION_PLANNER_LOCAL_UI_FIELDS).value);
        clearCentralPendingSyncFlag(SESSION_PLANNER_STATE_KEY, centralState.metadata[SESSION_PLANNER_STATE_KEY]);
      } finally { window.__footballScienceCentralHydrating = wasHydrating; }
      window.dispatchEvent(new CustomEvent("footballscience:central-state-ready", { detail: { entries: { [SESSION_PLANNER_STATE_KEY]: centralValue } } }));
      return true;
    },
    resolveSessionSaveReview: async (...args) => {
      const result = await (await getSessionSaveClient()).resolve(...args);
      if (result.metadata?.revision) centralState.metadata[SESSION_PLANNER_STATE_KEY] = { ...centralState.metadata[SESSION_PLANNER_STATE_KEY], ...result.metadata };
      return result;
    },
  };
  window.footballScienceAudit={record:recordAuditEvent};
  window.footballScienceMedicalDatabase={record:recordMedicalDatabaseEvent};
  // Share only the fresh build ID, before session and profile verification finish.
  let resolveBuildId;
  window.platformBuildIdPromise = new Promise(resolve => { resolveBuildId = resolve; });
  window.platformAuthReadyPromise=(async () => {
    const preparationKey = "football-science-sessions-offline-preparation-v1";
    try {
      if (window.localStorage.getItem(preparationKey) !== null) {
        const { reconcileSessionsOfflineOwner } = await import("./src/core/sessions-offline-access/access.mjs");
        reconcilePreparedSessionsOwner = reconcileSessionsOfflineOwner;
      }
    } catch {
      // This permission marker is separate from the Sessions work stores.
      try { window.localStorage.removeItem(preparationKey); } catch {}
    }
    return bootAuth();
  })().finally(() => resolveBuildId(""));
})();
