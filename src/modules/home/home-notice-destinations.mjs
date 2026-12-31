const destinations = new Map([
  ["leadership", "idp"],
  ["reflections", "idp"], ["idp-reviews", "idp"], ["idp-training", "idp"],
  ["body-medical", "medical-team"], ["medical-followup", "medical-team"], ["rtp-review", "medical-team"],
  ["body-performance", "performance-room"], ["wellness-complete", "performance-room"],
  ["rpe-missing", "performance-room"], ["session-load", "performance-room"],
]);

function update(input, value, type = "change") {
  if (!input || input.disabled || input.value === value) return;
  if (input.options && !Array.from(input.options).some(option => option.value === value)) return;
  input.value = value;
  if (input.value === value) input.dispatchEvent(new input.ownerDocument.defaultView.Event(type, { bubbles: true }));
}

function press(button) {
  if (button?.type !== "button" || button.disabled) return false;
  if (button.getAttribute("aria-pressed") !== "true") button.click();
  return Boolean(button);
}

function idpSteps(root, id, row) {
  if (row.kind === "leadership") return [() => {
    press(root.querySelector("button[data-idp-back-overview]"));
    return press(root.querySelector('button[data-idp-overview-mode="leadership"]'));
  }, () => {
    update(root.querySelector("[data-idp-search]"), "", "input");
    return press(root.querySelector('button[data-idp-leadership-action="needs"]'));
  }];
  const training = row.kind === "idp-training";
  const player = (training || row.kind === "reflections") && row.playerId;
  return [
    () => {
      if (root.querySelector(".idp-notice.is-loading")) return false;
      press(root.querySelector("button[data-idp-back-overview]"));
      return Boolean(root.querySelector("[data-idp-search]"));
    },
    () => {
      update(root.querySelector("[data-idp-search]"), "", "input");
      if (player) update(root.querySelector('select[data-idp-filter="status"]'), "All");
      const toggle = root.querySelector('button[data-idp-filter-toggle="owner"]');
      if (toggle?.getAttribute("aria-expanded") === "false") press(toggle);
      const options = Array.from(root.querySelectorAll('button[data-idp-filter-option="owner"]'));
      const find = key => options.find(option => option.dataset.idpFilterValue === key);
      press(find(id) || find("All"));
      return true;
    },
    // IDP owns the dialog and records only cards actually visible to the coach.
    // Wait for the exact loaded profile, even when another player was open before.
    ...(player ? [
      () => {
        const item = Array.from(root.querySelectorAll("[data-idp-player]"))
          .find(element => element.dataset.idpPlayer === player);
        // An assigned admin may be absent from the coach filter. Recheck
        // ownership on the loaded row instead of trusting the old notice.
        if (training && item?.dataset.idpAssigned !== "true") return false;
        return press(item?.querySelector("button.idp-overview-player-button"));
      },
      () => {
        const profile = root.querySelector("[data-idp-profile-player]");
        if (profile?.dataset.idpProfilePlayer !== player) return false;
        const target = training ? '.idp-profile-menu button[data-idp-profile-view="player-board"]'
          : "button[data-idp-staff-player-feedback]";
        return press(profile.querySelector(target));
      },
    ] : []),
  ];
}

function performanceSteps(root, row) {
  const review = row.kind === "session-load";
  const action = (key, value) => Array.from(root.querySelectorAll(`button[data-pr-action="${key}"]`))
    .find(button => button.dataset.prValue === value);
  const steps = [
    () => press(action("view", review ? "load-plan" : "checkins")),
    () => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(row.date)) update(root.querySelector("[data-pr-date-picker]"), row.date);
      return true;
    },
  ];
  if (review) steps.push(
    () => press(action("plan-team-view", "review")),
    () => !row.date || press(action("plan-review-day", row.date)),
    () => {
      if (row.activityId) press(action("plan-review-activity", row.activityId));
      return press(action("plan-review-metric", "distance"));
    },
  );
  if (row.kind === "rpe-missing") steps.push(() => {
    const activity = root.querySelector("select[data-pr-checkin-activity]");
    if (!activity) return false;
    if (row.activityId) update(activity, row.activityId);
    root.querySelector("select[data-pr-checkin-activity]")?.scrollIntoView({ block: "center" });
    return true;
  });
  return steps;
}

// Squad already opens on the availability roster. Other rooms lazy-load, so
// wait only for their own navigation controls and yield to any user interaction.
export function openNoticeDestination(row, api) {
  const { doc } = api;
  const workspace = destinations.get(row.kind);
  if (!workspace || workspace !== row.workspace || api.getActive() !== workspace) return;
  const root = doc.querySelector(`[data-workspace-view="${workspace}"]`);
  const user = api.getUser();
  const team = user && (api.getTeam(user)?.id || user.teamId);
  if (!root || !user?.id || !team) return;
  const { id, role } = user;
  if (row.kind === "idp-training" && !row.playerId) return;
  const current = () => {
    const active = api.getUser();
    return root.isConnected && api.getActive() === workspace && active?.id === id && active.role === role
      && (api.getTeam(active)?.id || active.teamId) === team;
  };
  const medicalTab = row.kind === "rtp-review" ? "cases" : "signals";
  const steps = workspace === "idp" ? idpSteps(root, id, row)
    : workspace === "performance-room" ? performanceSteps(root, row)
    : [() => press(root.querySelector(`button[data-medical-ops-tab="${medicalTab}"]`))];
  const win = doc.defaultView;
  const observer = new win.MutationObserver(advance);
  const timer = win.setTimeout(stop, 6000);
  function stop() {
    observer.disconnect();
    win.clearTimeout(timer);
    doc.removeEventListener("pointerdown", stop, true);
    doc.removeEventListener("keydown", stop, true);
  }
  function advance() {
    while (steps.length && current() && !root.querySelector('dialog[open], [aria-modal="true"]')) {
      if (!steps[0]()) return;
      steps.shift();
    }
    stop();
  }
  doc.addEventListener("pointerdown", stop, true);
  doc.addEventListener("keydown", stop, true);
  observer.observe(root, { subtree: true, childList: true });
  advance();
}
