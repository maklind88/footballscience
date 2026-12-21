import { birthdaysOn } from "./home-birthdays.mjs";

export function createDashboardDialogs({
  canAccessSchedule, documentRef, getCurrentUser, getElement, getHomeDate, getNewsSeenMap, getTodayValue,
  getTutorialPreference, hasSeenNews, homeCardsRenderer, homeContextSelectors, markNewsSeen, newsVersion,
  shouldShowTutorialOnLogin, win,
}) {
  let modalAfterClose = null;
  let popupsScheduledForUserId = null;

  function getModalRoot() {
    let root = getElement("dashboardModalRoot");
    if (!root) {
      root = documentRef.createElement("div");
      root.id = "dashboardModalRoot";
      root.className = "dashboard-modal-root";
      root.hidden = true;
      documentRef.body.appendChild(root);
    }
    return root;
  }

  function closeModal(runAfterClose = true) {
    const root = getModalRoot();
    root.hidden = true;
    root.innerHTML = "";
    const afterClose = modalAfterClose;
    modalAfterClose = null;
    if (runAfterClose && typeof afterClose === "function") {
      afterClose();
    }
  }

  function showTutorialModal(options = {}) {
    if (documentRef.body?.dataset.activeWorkspace && documentRef.body.dataset.activeWorkspace !== "home") {
      return;
    }
    const user = getCurrentUser();
    if (!user) {
      return;
    }
    const shouldShowNext = Boolean(getTutorialPreference(user.id)?.showOnLogin);
    const root = getModalRoot();
    modalAfterClose = options.afterClose ?? null;
    root.innerHTML = homeCardsRenderer.renderTutorialModal({ shouldShowNext });
    root.hidden = false;
    root.querySelector(".dashboard-modal-actions [data-dashboard-tutorial-save]")?.focus();
  }

  function showNewsModal() {
    modalAfterClose = null;
    if (documentRef.body?.dataset.activeWorkspace && documentRef.body.dataset.activeWorkspace !== "home") {
      return;
    }
    const root = getElement("dashboardModalRoot");
    if (!root || root.hidden) {
      closeModal(false);
    }
    const newsSeenMap = getNewsSeenMap();
    const user = getCurrentUser();
    if (user?.id && newsSeenMap[user.id] !== newsVersion) {
      markNewsSeen(user.id);
    }
  }

  function showBirthdayCalendarModal(trigger) {
    if (documentRef.body?.dataset.activeWorkspace && documentRef.body.dataset.activeWorkspace !== "home") {
      return;
    }
    const currentUser = getCurrentUser();
    if (!currentUser || !canAccessSchedule()) {
      return;
    }
    const root = getModalRoot();
    const today = getTodayValue();
    const birthdayDate = trigger?.dataset.dashboardOpenBirthdayCalendar === "day" ? getHomeDate(today) : "";
    const calendar = homeContextSelectors.getBirthdayCalendar(birthdayDate || today);
    const birthdayCalendar = birthdayDate ? {
      items: birthdaysOn(calendar, birthdayDate).map((item) => ({
        ...item, relativeLabel: birthdayDate === today ? "Today" : "",
      })),
    } : calendar;
    root.innerHTML = homeCardsRenderer.renderBirthdayCalendarModal({ birthdayCalendar, birthdayDate });
    modalAfterClose = () => trigger?.focus({ preventScroll: true });
    root.hidden = false;
    root.querySelector("[data-dashboard-modal-close]")?.focus();
  }

  function maybeShowNewsModal() {
    const user = getCurrentUser();
    if (!user || hasSeenNews(user.id)) {
      return;
    }
    showNewsModal();
  }

  function scheduleLoginPopups() {
    const user = getCurrentUser();
    if (!user) {
      popupsScheduledForUserId = null;
      closeModal(false);
      return;
    }
    if (popupsScheduledForUserId === user.id) {
      return;
    }
    popupsScheduledForUserId = user.id;
    win.setTimeout(() => {
      const activeUser = getCurrentUser();
      if (!activeUser || activeUser.id !== user.id) {
        return;
      }
      if (shouldShowTutorialOnLogin(activeUser)) {
        showTutorialModal({ afterClose: maybeShowNewsModal });
        return;
      }
      maybeShowNewsModal();
    }, 350);
  }

  return { closeModal, scheduleLoginPopups, showBirthdayCalendarModal, showTutorialModal };
}
