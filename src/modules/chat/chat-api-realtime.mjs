export function createChatApiRealtime({
  dashboardChatTeamThreadId, getDashboardChatCurrentViewState, getDashboardMessages,
  setDashboardMessages, getPlatformAuthStore, getCurrentAuthStore,
  syncDashboardChatWidgetNotificationCursor, renderDashboardChatWidget, platformNavigationController,
  win, getApiScope, getApiThreads, getRealtimeSignature, setRealtimeSignature, getRealtimeChannel,
  setRealtimeChannel, getRealtimeStatus, setRealtimeStatus, setRealtimeLastEventAt,
  getRealtimeRecoveryTimer, setRealtimeRecoveryTimer, queueDashboardChatThreadSummaryRefresh,
  queueDashboardChatCurrentViewRefresh, queueDashboardChatApiRefresh,
}) {
  function getDashboardSupabaseClient() {
    const authStore = getPlatformAuthStore?.() || getCurrentAuthStore?.();
    return authStore?.getSupabaseClient?.() || authStore?.supabase || null;
  }

  function handleDashboardChatRealtimeMessageChange(change = {}) {
    const activeState = getDashboardChatCurrentViewState();

    setRealtimeLastEventAt(Date.now());
    const eventType = String(change.eventType || change.type || "").toUpperCase();
    const record = change.new || change.old || {};
    const messageId = String(record?.id || record?.messageId || "").trim();
    const deletedAt = String(record?.deleted_at || record?.deletedAt || "").trim();

    if (messageId && (deletedAt || eventType === "DELETE")) {
      const state = getDashboardMessages();
      const nextState = state.filter((message) => message.id !== messageId);
      setDashboardMessages(nextState);
      syncDashboardChatWidgetNotificationCursor();
      platformNavigationController?.renderTopIconMenu?.();
    }

    if (activeState.isOpen) {
      queueDashboardChatApiRefresh({ delayMs: 250 });
      queueDashboardChatThreadSummaryRefresh({ delayMs: 350 });
      return;
    }

    queueDashboardChatThreadSummaryRefresh({ delayMs: 350, forceNetwork: true, render: true });
  }

  function handleDashboardChatRealtimeRelatedChange(change = {}) {
    const activeState = getDashboardChatCurrentViewState();

    setRealtimeLastEventAt(Date.now());
    const record = change.new || change.old || {};
    const databaseThreadId = String(record.thread_id || record.id || "").trim();
    const matchingThread = getApiThreads().find((thread) => thread.databaseThreadId === databaseThreadId) || null;
    const refreshThreadId = matchingThread?.threadId || activeState.selectedThreadId || dashboardChatTeamThreadId;
    if (activeState.isOpen) {
      queueDashboardChatThreadSummaryRefresh({ delayMs: 180 });
      queueDashboardChatApiRefresh({ threadId: refreshThreadId, delayMs: 220 });
      return;
    }

    queueDashboardChatThreadSummaryRefresh({ delayMs: 180, forceNetwork: true, render: true });
  }

  function handleDashboardChatRealtimeStatus(status = "") {
    setRealtimeStatus(String(status || "unknown"));
    renderDashboardChatWidget();

    if (getRealtimeRecoveryTimer()) {
      win.clearTimeout(getRealtimeRecoveryTimer());
      setRealtimeRecoveryTimer(0);
    }

    if (getRealtimeStatus() === "SUBSCRIBED") {
      queueDashboardChatCurrentViewRefresh({ delayMs: 250 });
      return;
    }

    setRealtimeRecoveryTimer(
      win.setTimeout(() => {
        setRealtimeRecoveryTimer(0);
        queueDashboardChatCurrentViewRefresh({ delayMs: 0 });
      }, 1200)
    );
  }

  function setupDashboardChatRealtime() {
    const authStore = getPlatformAuthStore?.();
    const supabaseClient = typeof authStore?.getSupabaseClient === "function" ? authStore.getSupabaseClient() : null;
    const scope = getApiScope();

    if (!supabaseClient?.channel || !scope?.organizationId) {
      return;
    }

    const signature = `${scope.organizationId || ""}:${scope.teamId || ""}`;
    if (getRealtimeSignature() === signature && getRealtimeChannel()) {
      return;
    }

    if (getRealtimeChannel() && typeof supabaseClient.removeChannel === "function") {
      supabaseClient.removeChannel(getRealtimeChannel());
    }

    setRealtimeSignature(signature);
    const realtimeScopeFilter = `organization_id=eq.${scope.organizationId}`;

    setRealtimeChannel(
      supabaseClient
        .channel(`chat:${signature}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "chat_threads", filter: realtimeScopeFilter }, handleDashboardChatRealtimeRelatedChange)
        .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages", filter: realtimeScopeFilter }, handleDashboardChatRealtimeMessageChange)
        .on("postgres_changes", { event: "*", schema: "public", table: "chat_attachments", filter: realtimeScopeFilter }, handleDashboardChatRealtimeRelatedChange)
        .on("postgres_changes", { event: "*", schema: "public", table: "chat_thread_participants", filter: realtimeScopeFilter }, handleDashboardChatRealtimeRelatedChange)
        .subscribe(handleDashboardChatRealtimeStatus)
    );
  }

  return {
    getDashboardSupabaseClient, handleDashboardChatRealtimeMessageChange,
    handleDashboardChatRealtimeRelatedChange, handleDashboardChatRealtimeStatus,
    setupDashboardChatRealtime,
  };
}
