import { createSessionTools } from "./performance-session-tools.mjs";
import { countAvailability, createPerformanceOverview, isValidDate, shiftDate, summarizePlannedRange, weekDates } from "./performance-overview.mjs";
import { filterRoster } from "./performance-players.mjs";
import { createPerformancePlatformAdapter } from "./performance-platform-adapter.mjs";
import { renderPerformanceRoom, performanceViews } from "./performance-renderer.mjs";
import { createLoadPlanApi } from "./performance-load-plan-api.mjs";
import { createLoadPlanController } from "./performance-load-plan-controller.mjs";
import { updateTeamWeekTotals, trainingAverage } from "./performance-team-week-matrix.mjs";
import { createPerformanceCheckins, staffReadScope } from "./performance-checkins.mjs";
import { createWellnessTest } from "./performance-wellness-test.mjs";
import { createGpsHistory } from "./performance-gps-history.mjs";
import { createPlayerReference } from "./performance-player-reference.mjs";
import { createGpsRange } from "./performance-gps-range.mjs";
import { createGpsTestReport } from "./performance-gps-test-report.mjs";
import { createRegister, createMinutesReader } from "./performance-register.mjs";
import { updateGpsDelta } from "./performance-week-gps.mjs";
import { mountTargetHistory } from "./performance-target-history.mjs";
import { createMeeting } from "./performance-meeting.mjs";
import { createLift } from "./performance-lift.mjs";

export function createPerformanceSurface(context) {
  const { root, canRead, isActive, getScope, getToday, getTeam, getTeamName, getLogo, openSource } = context;
  const adapter = createPerformancePlatformAdapter(context);
  const meeting = context.getLoadPlanToken && context.canUseBriefing?.()
    ? createMeeting(context.getLoadPlanToken, context.escapeHtml, isActive) : null;
  const persistence = context.getLoadPlanToken ? createLoadPlanApi(context.getLoadPlanToken) : null;
  const loadPlan = context.loadPlanningEnabled
    ? createLoadPlanController(context.loadPlanSeed, context.isSampleLoadPlan, persistence, render)
    : null;
  const reference = persistence ? createPlayerReference(persistence.readGpsPlayerBaseline) : null;
  const gpsHistory = persistence ? createGpsHistory(persistence.readGpsHistory, render) : null;
  const gpsRange = persistence ? createGpsRange(persistence.readGpsRange, render) : null;
  const gpsTestReport = persistence ? createGpsTestReport(persistence) : null;
  const checkins = persistence ? createPerformanceCheckins(persistence, render) : null;
  const canOpenCheckins = () => Boolean(checkins && (context.canUseCheckins?.() ?? true));
  const wellnessTest = createWellnessTest(root, context.getLoadPlanToken,
    () => isActive() && scope === getScope() && view === "checkins" && canOpenCheckins());
  const canOpenLift = () => Boolean(context.getLoadPlanToken && context.canUseLift?.());
  const lift = createLift({
    getToken: context.getLoadPlanToken, escape: context.escapeHtml, getLiftSquad: context.getLiftSquad,
    active: () => isActive() && canOpenLift() && view === "lift" && scope === getScope(),
    openDate: next => { date = next; render(); },
  });
  const minutes = createMinutesReader(context.getLoadPlanToken, render);
  let registerPlayer = "", registerKind = "test";
  const register = createRegister(context.getLoadPlanToken, (kind,id) => {
    registerKind = kind;
    registerPlayer = id;
    view = "intake";
    render();
  });
  let balance;
  let coachPlayer = "";
  const sessionTools = createSessionTools(root);
  let trend = "distance";
  let checkinPlayer = "";
  let scope;
  let date;
  let view;
  let playerId;
  let metric;
  let range;
  const emptyFilters = () => ({ status: "all", search: "", group: "" });
  let playerFilters = emptyFilters();
  let focusKey;

  function render() {
    if (!isActive()) {
      wellnessTest.reset();
      lift.reset();
      sessionTools.reset();
      meeting?.reset();
      gpsHistory?.reset();
      gpsRange?.reset();
      gpsTestReport?.reset();
      reference?.reset();
      register.reset();
      minutes.reset();
      registerPlayer = "";
      registerKind = "test";
      checkins?.reset();
      return;
    }
    const activeScope = getScope();
    if (scope !== activeScope) {
      wellnessTest.reset();
      lift.reset();
      sessionTools.reset();
      meeting?.reset();
      scope = activeScope;
      coachPlayer = "";
      const profileId = context.initialLoadPlanPlayer?.();
      view = loadPlan && (profileId || context.isSampleLoadPlan || context.openTeamWeek) ? "load-plan" : "overview";
      if (!profileId && context.openCoach?.()) view = "coach";
      if (gpsHistory && context.openGpsHistory) view = "gps-history";
      if (canOpenCheckins() && context.openCheckins) view = "checkins";
      if (canOpenLift() && context.openLift) {
        view = "lift";
        lift.selectPlayer(profileId);
      }
      checkinPlayer = view === "checkins" ? profileId || "" : "";
      const requestedDate = context.initialLoadPlanDate;
      date = isValidDate(requestedDate) ? requestedDate : getToday();
      playerId = "";
      metric = "minutes";
      balance = { metric:"distance", match:false, group:"" };
      range = "7";
      playerFilters = emptyFilters();
      focusKey = "";
      loadPlan?.reset();
      gpsHistory?.reset();
      gpsRange?.reset();
      gpsTestReport?.reset();
      reference?.reset();
      register.reset();
      minutes.reset();
      registerPlayer = "";
      registerKind = "test";
      checkins?.reset();
      if (view === "load-plan" && profileId) loadPlan.openPlayer(profileId);
    }
    if (view === "lift" && !canOpenLift()) view = "overview";
    if (["checkins","intake","exposure","gps-devices"].includes(view) && !canOpenCheckins()) {
      checkins?.reset();
      view = "overview";
    }
    const sources = adapter.read(date, { includeDrills: view === "drills" });
    const overview = createPerformanceOverview({ date, ...sources });
    const summary = view === "season" ? summarizePlannedRange({ date, range, ...sources }) : null;
    const measuredRange = summary ? gpsRange?.getRange(summary) : null;
    const team = getTeam();
    const planning = ["load-plan", "overview", "coach", "data", "players", "player", "exposure", "intake", "gps-devices", "drills", "testing", "balance"].includes(view) ? loadPlan?.getView(overview, sources) : null;
    if (planning?.phase === "ready") {
      overview.squad = planning.teamPlayers;
      overview.counts = countAvailability(planning.teamPlayers);
    }
    const history = view === "gps-history" ? gpsHistory?.getWeek(weekDates(date)[0], sources.isArchived) : null;
    const staff = staffReadScope({ view, planning, enabled: canOpenCheckins(), playerId, squad: overview.squad });
    const participation = minutes.get(staff.minutesWeek);
    const squadIds = staff.individual ? [playerId] : sources.players.map(p => p.id);
    if (view === "checkins" && !squadIds.includes(checkinPlayer)) checkinPlayer = "";
    const subject = staff.individual ? playerId : view === "checkins" ? checkinPlayer : "";
    const reports = staff.read ? checkins.getView(weekDates(date)[0], date, subject, squadIds) : null;
    const checkinView = view === "checkins" ? reports : null;
    const reviewCheckins = view === "checkins" ? null : reports;
    const active = root.ownerDocument.activeElement;
    const focus = focusKey || active?.dataset?.prFocus;
    const previousMatrix = root.querySelector(".pr-week-grid-wrap");
    const matrixScroll = previousMatrix ? { left: previousMatrix.scrollLeft, top: previousMatrix.scrollTop } : null;
    root.innerHTML = renderPerformanceRoom({
      overview, sources, summary, measuredRange, date, today: getToday(), view, metric, overviewMetric: planning?.reviewMetric || "distance", balance, trend, range, playerId, playerFilters, coachPlayer,
      canRead: context.isSampleLoadPlan ? () => false : canRead,
      escape: context.escapeHtml, teamName: getTeamName(), teamLogo: getLogo(team || {}),
      liftEnabled: canOpenLift(),
      planning, history, participation, checkinView, reviewCheckins, checkinsEnabled: canOpenCheckins(), gpsHistoryEnabled: Boolean(gpsHistory), loadPlanningEnabled: Boolean(loadPlan), isSample: context.isSampleLoadPlan,
    });
    if (view === "players") filterRoster(root, playerFilters);
    wellnessTest.mount(checkinView);
    if (view === "load-plan") sessionTools.mount({ ...planning, events: sources.events, readWeek: persistence?.read, escape: context.escapeHtml, reviewCheckins, participation });
    lift.mount(root.querySelector("[data-pr-lift]"), date, overview.days);
    mountTargetHistory(root,context.getLoadPlanToken,isActive);
    meeting?.mount(context.canUseBriefing?.() ? root.querySelector("[data-pr-meeting]") : null, planning, view === "coach");
    register.mount(root.querySelector("[data-pr-register]"), { date, today:getToday(), planning, view,
      playerId:registerPlayer, checkins:reviewCheckins, kind:({exposure:"exposure",testing:"test"})[view] || registerKind });
    reference?.mount(root.querySelector("[data-pr-reference-player]"), planning?.week);
    gpsTestReport?.mount(root.querySelector("[data-pr-gps-test-report]"), sources.isArchived);
    if (matrixScroll) root.querySelector(".pr-week-grid-wrap")?.scrollTo(matrixScroll);
    if (focus) {
      const match = Array.from(root.querySelectorAll("[data-pr-focus]")).find((element) => element.dataset.prFocus === focus);
      // Restore focus without changing the page's scroll position during central refreshes.
      match?.focus({ preventScroll: true });
      if (match && focus === "roster-search" && active?.matches("[data-pr-search]")) {
        match.setSelectionRange(active.selectionStart, active.selectionEnd);
      }
    }
    focusKey = "";
  }

  root.addEventListener("click", (event) => {
    const control = event.target.closest("[data-pr-action]");
    if (!isActive() || !control || !root.contains(control)) return;
    const { prAction, prValue, prDate } = control.dataset;
    if (view === "lift" && !(prAction === "view" && prValue === "lift") && !lift.canLeave()) return;
    if (view === "gps-devices" && !register.canLeave()) return;
    const returnToRoster = view === "player" && prAction === "view" && prValue === "players";
    switch (prAction) {
      case "source":
        openSource(prValue, isValidDate(prDate) ? prDate : undefined);
        return;
      case "player-lift":
        if (!canOpenLift() || !prValue) return;
        lift.selectPlayer(prValue);
        view = "lift";
        break;
      case "player-tests":
        if (!canOpenCheckins()) return;
        registerPlayer = prValue;
        view = "testing";
        break;
      case "view":
        registerPlayer = "";
        registerKind = "test";
        if (prValue === "gps-history" && !gpsHistory) return;
        if (prValue === "checkins" && !canOpenCheckins()) return;
        if (prValue === "lift" && !canOpenLift()) return;
        if (prValue === "load-plan" && !loadPlan?.setMode("team")) return;
        if (prValue !== "session" && !(prValue === "load-plan" && loadPlan) && !Object.hasOwn(performanceViews, prValue)) return;
        if (view === "gps-history" && prValue !== view) gpsHistory.reset();
        if (prValue === "players" && view !== "player") playerFilters = emptyFilters();
        view = prValue;
        if (view === "checkins") checkinPlayer = "";
        break;
      case "pitch-player":
        if (view !== "coach") return;
        coachPlayer = prValue;
        break;
      case "overview-metric":
        if (!["overview","coach"].includes(view) || !["distance", "hsr", "sprint"].includes(prValue)) return;
        loadPlan?.setReviewMetric(prValue);
        break;
      case "overview-activity":
        if (!["overview","coach"].includes(view) || !loadPlan?.setMode("team") || !loadPlan.selectTeamView("review") ||
          loadPlan.setReviewSelection(prValue, false) !== date) return;
        break;
      case "compare-player":
        if (prDate !== date || !loadPlan?.selectPlayer(prValue) || !loadPlan.setMode("team") || !loadPlan.selectTeamView("compare")) return;
        view = "load-plan";
        break;
      case "open-targets":
      case "open-compare":
      case "open-review":
        if (!loadPlan?.setMode("team") || !loadPlan.selectTeamView(prAction === "open-compare" ? "compare" : "review")) return;
        if (prValue) {
          if (!isValidDate(prDate)) return;
          if (view === "season" && prAction === "open-compare") {
            if (!loadPlan.requestReviewJump(prDate, prValue)) return;
          } else if (loadPlan.setReviewSelection(prValue, false) !== prDate) return;
          date = prDate;
        }
        if (prAction === "open-targets" && (!prValue || !loadPlan.setReviewEditing(prValue))) return;
        view = "load-plan";
        break;
      case "open-baselines":
        if (!loadPlan?.selectReference(view === "player" ? "player:" + playerId : "team")) return;
        view = "load-plan";
        break;
      case "player-checkins":
        if (!canOpenCheckins() || !prValue) return;
        if (view === "player" && control.dataset.prActivity) checkins.selectActivity(control.dataset.prActivity);
        checkinPlayer = prValue;
        view = "checkins";
        focusKey = "detail-title";
        render();
        return;
      case "checkins-refresh":
        if (!canOpenCheckins() || !["checkins", "load-plan","overview", "player"].includes(view)) return;
        checkins.reset({ keepActivity: true });
        break;
      case "session-checkins":
        if (!["load-plan", "overview"].includes(view) || !canOpenCheckins() || !isValidDate(prDate) || checkins.selectActivity(prValue) !== prDate) return;
        date = prDate;
        checkinPlayer = "";
        view = "checkins";
        focusKey = "checkin-activity";
        render();
        return;
      case "gps-history-retry":
        if (view !== "gps-history") return;
        gpsHistory.reset();
        break;
      case "latest-gps":
        if (view !== "season") return;
        gpsRange?.findLatest(getToday(), end => {
          date = end;
          range = "7";
          focusKey = "detail-title";
          render();
        });
        return;
      case "analysis-date":
        if (view !== "season" || !isValidDate(prValue)) return;
        date = prValue;
        break;
      case "gps-range-retry":
        if (view !== "season") return;
        gpsRange?.reset();
        break;
      case "open-week":
        if (!isValidDate(prValue) || !loadPlan?.setMode("team") || !loadPlan.selectTeamView("review")) return;
        view = "load-plan";
        date = prValue;
        break;
      case "quality-day":
        if (!isValidDate(prDate || prValue) || (prDate && !loadPlan?.requestReviewJump(prDate,prValue))) return;
        view = "data";
        date = prDate || prValue;
        break;
      case "day":
        if (!isValidDate(prValue)) return;
        date = prValue;
        if (view === "season") view = "session";
        break;
      case "week":
        date = shiftDate(date, Number(prValue) * 7);
        break;
      case "today":
        date = getToday();
        break;
      case "balance-type":
        balance.match = prValue === "match";
        break;
      case "balance-metric":
        balance.metric = prValue;
        break;
      case "metric":
        metric = prValue;
        break;
      case "range":
        if (!["7", "14", "28", "season"].includes(prValue)) return;
        range = prValue;
        break;
      case "profile-metric":
        if (view !== "player" || !["distance","hsr","sprint"].includes(prValue)) return;
        playerFilters.measure = prValue;
        break;
      case "player":
        playerId = prValue;
        view = "player";
        break;
      case "availability":
        if (view !== "players") playerFilters = emptyFilters();
        playerFilters.status = prValue;
        view = "players";
        break;
      case "reset-players":
        if (view !== "players") return;
        playerFilters = emptyFilters();
        focusKey = "roster-search";
        render();
        return;
      case "plan-reload":
        if (!loadPlan) return;
        loadPlan.reload();
        break;
      case "plan-mode":
        if (view !== "load-plan" || !loadPlan?.setMode(prValue)) return;
        break;
      case "plan-player":
        if (!loadPlan) return;
        loadPlan.openPlayer(prValue);
        view = "load-plan";
        focusKey = "plan-player";
        render();
        return;
      case "plan-review-day":
      case "plan-review-activity": {
        if (view === "player" && prDate === date && loadPlan?.requestReviewJump(date, prValue)) break;
        if (view !== "load-plan") return;
        const next = loadPlan?.setReviewSelection(prValue, prAction === "plan-review-day");
        if (!next) return;
        date = next;
        break;
      }
      case "plan-review-jump":
        if (view !== "load-plan" || !isValidDate(prDate) || prDate === date || !loadPlan?.requestReviewJump(prDate, prValue)) return;
        date = prDate;
        break;
      case "plan-review-metric":
        if (view !== "load-plan" || !loadPlan?.setReviewMetric(prValue)) return;
        break;
      case "plan-review-edit":
        if (view !== "load-plan" || !loadPlan?.setReviewEditing(prValue)) return;
        break;
      case "plan-week-goals":
        if (view !== "load-plan" || !loadPlan?.toggleGoals()) return;
        break;
      case "plan-team-gps":
        if (view !== "load-plan" || !loadPlan?.toggleGpsComparison()) return;
        break;
      case "plan-team-view":
        if (view !== "load-plan" || !loadPlan?.selectTeamView(prValue)) return;
        break;
      case "plan-team-activity":
        if (view !== "load-plan" || !loadPlan?.selectActivity(prValue)) return;
        focusKey = "team-activity-selector";
        render();
        root.querySelector(".pr-team-editor")?.scrollIntoView({ block: "start" });
        return;
      case "plan-team-fill":
      case "plan-team-fill-selected":
        if (view === "load-plan") loadPlan?.fillTeamActivity(control.closest("form"), prAction === "plan-team-fill-selected");
        return;
      case "plan-reference":
        if (view !== "load-plan" || !loadPlan?.selectReference(prValue)) return;
        focusKey = "plan-reference-scope";
        render();
        return;
      default:
        return;
    }
    focusKey = control.dataset.prFocus;
    if (view !== "season") gpsRange?.reset();
    if (!["checkins", "load-plan", "overview", "exposure", "player"].includes(view)) checkins?.reset();
    if (["availability", "player", "plan-mode", "open-review", "open-targets", "open-compare"].includes(prAction) || (prAction === "view" && !control.closest(".pr-navigation"))) {
      focusKey = "detail-title";
    }
    if (returnToRoster) focusKey = `player:${playerId}`;
    render();
    if (returnToRoster) root.querySelector(".pr-roster-row:focus")?.scrollIntoView({ block: "nearest" });
    if (prAction === "player") root.querySelector(".pr-content h2")?.scrollIntoView({ block: "nearest" });
    if (prAction === "open-targets") root.querySelector(".pr-review-editor")?.scrollIntoView({ block: "start" });
    if (view === "overview" && prAction === "day" && control.closest(".pr-agenda")) {
      root.querySelector(".pr-brief-head")?.scrollIntoView({ block: "nearest" });
    }
  });

  root.addEventListener("change", (event) => {
    if (event.target.matches("[data-pr-group]") && isActive()) return filterRoster(root, playerFilters);
    if (!isActive()) return;
    if (view === "player" && event.target.matches("[data-pr-profile-player]")) {
      playerId = event.target.value;
      render();
    } else if (view === "load-plan" && event.target.matches("[data-pr-week-measure]")) {
      loadPlan?.setReviewMetric(event.target.value);
    } else if (event.target.matches("[data-pr-date-picker]") && isValidDate(event.target.value)) {
      if ((view === "lift" && !lift.canLeave()) || (view === "gps-devices" && !register.canLeave())) {
        event.target.value = date;
        return;
      }
      date = event.target.value;
      if (view === "overview") focusKey = `day:${date}`;
      render();
    } else if (view === "season" && event.target.matches("[data-pr-trend]")) {
      trend = event.target.value;
      render();
    } else if (view === "balance" && event.target.matches("[data-pr-unit]")) {
      balance.group = event.target.value;
      render();
    } else if (view === "data" && event.target.matches("[data-pr-quality-activity]")) {
      if (loadPlan?.requestReviewJump(date, event.target.value)) render();
    } else if (view === "gps-history" && event.target.matches("[data-pr-gps-history-review]")) {
      gpsHistory.setReview(event.target.checked);
      render();
    } else if (view === "gps-history" && event.target.matches("[data-pr-gps-history-player]")) {
      gpsHistory.selectPlayer(event.target.value);
      render();
    } else if (view === "checkins" && event.target.matches("[data-pr-checkin-player]")) {
      checkinPlayer = event.target.value;
      render();
    } else if (view === "checkins" && event.target.matches("[data-pr-checkin-activity]")) {
      const next = checkins.selectActivity(event.target.value);
      if (isValidDate(next)) {
        date = next;
        loadPlan?.requestReviewJump(next, event.target.value);
        render();
      }
    } else if (view === "checkins" && event.target.matches("[data-pr-rpe-all]")) {
      for (const input of event.target.form.querySelectorAll('input[name="playerId"]')) input.checked = event.target.checked;
    } else if (view === "load-plan" && event.target.matches("[data-pr-bulk-unit]")) {
      for (const box of event.target.form.querySelectorAll(".pr-review-select-player")) {
        box.checked = !!event.target.value && box.dataset.prRole === event.target.value;
      }
    } else if (event.target.matches(".pr-review-select-player")) {
      const picker = event.target.form.querySelector("[data-pr-bulk-unit]");
      if (picker) picker.value = "";
    } else if (view === "load-plan" && loadPlan?.selectFromEvent(event)) {
      render();
    }
  });

  root.addEventListener("input", (event) => {
    if (event.target.matches("[data-pr-search]") && isActive()) return filterRoster(root, playerFilters);
    if (view !== "load-plan" || !isActive() || !event.target.matches("input[type=text]")) return;
    const change = loadPlan?.rememberTeamInput(event.target);
    if (change) {
      updateTeamWeekTotals(change.row, change.totals);
      const output = change.row.closest("form")?.querySelector("[data-pr-live-average]");
      if (output) output.innerHTML = trainingAverage(change.players, change.getTeamWeekTotals);
    }
    updateGpsDelta(event.target);
  });

  root.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || view !== "load-plan" || !isActive()) return;
    if (event.target.matches('[data-pr-load-form="team-week"] input')) {
      event.preventDefault();
      return;
    }
    if (event.target.matches('[data-pr-load-form="team-activity"] input[name^="bulk-"]')) {
      event.preventDefault();
      loadPlan?.fillTeamActivity(event.target.form);
    }
  });

  root.addEventListener("submit", (event) => {
    if (!isActive()) return;
    if (view === "checkins" && event.target.matches("[data-pr-rpe-form], [data-pr-account-form]")) {
      event.preventDefault();
      void checkins.save(event.target);
      return;
    }
    if (view !== "load-plan" || !event.target.matches("[data-pr-load-form]")) return;
    event.preventDefault();
    void loadPlan.submit(event.target);
  });

  return { render };
}
