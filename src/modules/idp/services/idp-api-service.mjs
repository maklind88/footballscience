import { librarySaveKeys } from "../../exercise-library/library-save-protocol.mjs";
import { createGameModelCatalogClient } from "../../game-model/catalog-client.mjs";
import { feedbackMediaSource } from "./idp-feedback-media.mjs";

async function parseJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { reason: text };
  }
}

export function createIdpApiService(context = {}) {
  const getAuthToken = typeof context.getAuthToken === "function" ? context.getAuthToken : () => "";

  async function request(path = "/api/idp", options = {}) {
    const token = await getAuthToken();
    if (options.requireToken && !token) throw new Error("Sign in to read the library.");
    const headers = {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    };
    const response = await fetch(path, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
      ...(options.requireToken ? { cache: "no-store", redirect: "error" } : {}),
    });
    const payload = await parseJson(response);
    if (!response.ok) {
      const error = new Error(payload?.reason || `IDP request failed (${response.status}).`);
      error.status = response.status;
      error.payload = payload;
      throw error;
    }
    return payload || {};
  }

  return {
    async exerciseCatalog() {
      const snapshot = context.getGameModelCatalog?.();
      if (!snapshot?.teamId || snapshot.technicalSkills) return snapshot;
      // The dashboard normally loads actions only. Resolve team skill edits on
      // demand, with the same authorization and scope checks as Game Model.
      const client = createGameModelCatalogClient({
        request: fetch, getAuthToken, getCurrentUser: () => context.currentUser,
        getActiveTeam: () => context.team,
      });
      const catalog = await client.getSkillsCatalog();
      if (catalog.teamId !== snapshot.teamId) throw new Error("Game Model team changed.");
      return catalog;
    },
    loadProfileConversation: (playerId, signal) =>
      request(`/api/idp?${new URLSearchParams({ action: "profile-conversation", playerId })}`, { signal }),
    saveProfileConversation: (playerId, body) =>
      request(`/api/idp?${new URLSearchParams({ action: "profile-conversation", playerId })}`, { method: "POST", body }),
    loadStaffPlayerFeedback: (playerId, signal, goalId) =>
      request(`/api/idp?${new URLSearchParams({ action: "player-feedback", playerId, ...(goalId ? { goalId } : {}) })}`, { signal }),
    async openStaffFeedbackVideo(playerId, id, expectedOffsetMs, signal) {
      const { url, offsetMs } = await request(`/api/idp?${new URLSearchParams({ action: "player-feedback-video", playerId })}`, {
        method: "POST", body: { id }, signal,
      });
      if (!url || !Number.isSafeInteger(offsetMs) || offsetMs < 0 || offsetMs !== expectedOffsetMs) {
        throw new Error("Video moment unavailable");
      }
      return feedbackMediaSource(url, signal);
    },
    replyToPlayerFeedback: (playerId, body, signal) =>
      request(`/api/idp?${new URLSearchParams({ action: "player-feedback-reply", playerId })}`, { method: "POST", body, signal }),
    loadStaffPlayerFeedbackStatus: (playerId, signal) =>
      request(`/api/idp?${new URLSearchParams({ action: "player-feedback-status", playerId })}`, { signal }),
    markStaffPlayerFeedbackRead: (playerId, seenIds) =>
      request(`/api/idp?${new URLSearchParams({ action: "player-feedback-status", playerId })}`, {
        method: "POST", body: { seenIds, cardVisible: true },
      }),
    loadPlayerSharingStatuses: (playerId, signal) =>
      request(`/api/idp?${new URLSearchParams({ action: "player-sharing", playerId })}`, { signal }),
    loadPlayerSharingItem: (playerId, kind, id) =>
      request(`/api/idp?${new URLSearchParams({ action: "player-sharing", playerId, kind, id })}`),
    savePlayerSharingItem: (playerId, body) =>
      request(`/api/idp?action=player-sharing&playerId=${encodeURIComponent(playerId)}`, { method: "POST", body }),
    loadExerciseLibrary: async () => {
      const [key] = librarySaveKeys;
      const data = await request(`/api/app-state?${new URLSearchParams({ keys: key, fresh: "1" })}`, {
        requireToken: true, signal: AbortSignal.timeout(12000),
      });
      if (!data.ok || data.deniedKeys?.includes(key) || !data.entries?.[key]) throw new Error("Library unavailable");
      return data.entries[key];
    },
    loadTraining: (playerId = "") => request(`/api/idp?${new URLSearchParams({ action: "training", playerId })}`),
    decideTraining: (playerId, body) => request(`/api/idp?${new URLSearchParams({ action: "training", playerId })}`, { method: "POST", body }),
    loadDashboard: () => request("/api/idp?action=dashboard"),
    saveLeadershipGoal: body => request("/api/idp?action=leadership-goal", { method: "POST", body }),
    loadPlayer: (playerId) => request(`/api/idp?action=player&playerId=${encodeURIComponent(playerId)}`),
    loadSync: (playerId = "") =>
      request(`/api/idp?action=sync${playerId ? `&playerId=${encodeURIComponent(playerId)}` : ""}`),
    createFocus: (focus) => request("/api/idp", { method: "POST", body: { action: "create-focus", focus } }),
    updateFocus: (focus) => request("/api/idp", { method: "POST", body: { action: "update-focus", focus } }),
    archiveFocus: (focus) => request("/api/idp", { method: "POST", body: { action: "archive-focus", focus } }),
    loadArchive: (playerId, signal) =>
      request(`/api/idp?${new URLSearchParams({ action: "archive", playerId })}`, { signal }),
    changeArchive: (playerId, body) =>
      request(`/api/idp?${new URLSearchParams({ action: "archive", playerId })}`, { method: "POST", body }),
    reviewClipBank: (clipBankItem) => request("/api/idp", { method: "POST", body: { action: "review-clip-bank", clipBankItem } }),
    updateClipBankPrinciples: (clipBankItem) =>
      request("/api/idp", { method: "POST", body: { action: "update-clip-bank-principles", clipBankItem } }),
    updateClipBankClassification: (clipBankItem) =>
      request("/api/idp", { method: "POST", body: { action: "update-clip-bank-classification", clipBankItem } }),
    removeClipBankItem: (clipBankItem) => request("/api/idp", { method: "POST", body: { action: "remove-clip-bank-item", clipBankItem } }),
    createIntervention: (intervention) => request("/api/idp", { method: "POST", body: { action: "create-intervention", intervention } }),
    updateIntervention: (intervention) => request("/api/idp", { method: "POST", body: { action: "update-intervention", intervention } }),
    archiveIntervention: (intervention) => request("/api/idp", { method: "POST", body: { action: "archive-intervention", intervention } }),
    addEvidence: (evidence) => request("/api/idp", { method: "POST", body: { action: "add-evidence", evidence } }),
    updateEvidence: (evidence) => request("/api/idp", { method: "POST", body: { action: "update-evidence", evidence } }),
    deleteEvidence: (evidence) => request("/api/idp", { method: "POST", body: { action: "delete-evidence", evidence } }),
    createGoal: (goal) => request("/api/idp", { method: "POST", body: { action: "create-goal", goal } }),
    updateGoal: (goal) => request("/api/idp", { method: "POST", body: { action: "update-goal", goal } }),
    archiveGoal: (goal) => request("/api/idp", { method: "POST", body: { action: "archive-goal", goal } }),
    addGoalCheckin: (checkin) => request("/api/idp", { method: "POST", body: { action: "add-goal-checkin", checkin } }),
    assignOwner: (ownership) => request("/api/idp", { method: "POST", body: { action: "assign-owner", ownership } }),
    completeReview: (review) => request("/api/idp", { method: "POST", body: { action: "complete-review", review } }),
    videoPlayerTagged: (clip) => request("/api/idp", { method: "POST", body: { action: "video-player-tagged", clip } }),
  };
}
