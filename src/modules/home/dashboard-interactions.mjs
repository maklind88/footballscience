export function createDashboardInteractions({
  canEditHome = () => true, canAccessSchedule, canAccessWorkspace, closeModal, confirm, createSessionDate, createTask, documentRef,
  getActiveWorkspaceId, getCurrentUser, getElement, getFormValues, getHomeDate, getTodayValue, getUi, homeDay,
  markNewsSeen, openPeriodizationDate, openPresentationMode, openScheduleDate, openSessionDate,
  openTacticalBoardDate, previewState, readTasks, refreshSurfaces, removeTask, renderCards,
  renderSchedulePreview, saveTutorialPreference, scheduleMonthRenderer, seasonPicker, setActiveWorkspace,
  showBirthdayCalendarModal, showTutorialModal, syncTeamSeasons, updateTask, win,
}) {
  function handleDashboardGridClick(event) {
    const ui = getUi();
    if (homeDay.handleClick(event.target)) return true;
    const readReceipt = event.target.closest("[data-dashboard-read-receipt]");
    if (readReceipt) {
      ui.dashboardGrid?.querySelectorAll("[data-dashboard-read-receipt][open]").forEach((receipt) => {
        if (receipt !== readReceipt) {
          receipt.removeAttribute("open");
        }
      });
      return true;
    }
    if (event.target.closest("[data-dashboard-action='open-tutorial']")) {
      showTutorialModal();
      return true;
    }
    const birthdayButton = event.target.closest("[data-dashboard-open-birthday-calendar]");
    if (birthdayButton) {
      showBirthdayCalendarModal(birthdayButton);
      return true;
    }
    const schedulePreviousButton = event.target.closest("[data-dashboard-schedule-prev]");
    if (schedulePreviousButton && !schedulePreviousButton.disabled) {
      previewState.monthValue = scheduleMonthRenderer?.shiftMonthValue?.(
        schedulePreviousButton.dataset.dashboardScheduleMonth,
        -1
      ) || "";
      previewState.selectedDate = "";
      renderSchedulePreview({ focusSelector: "[data-dashboard-schedule-prev]" });
      return true;
    }
    const scheduleNextButton = event.target.closest("[data-dashboard-schedule-next]");
    if (scheduleNextButton && !scheduleNextButton.disabled) {
      previewState.monthValue = scheduleMonthRenderer?.shiftMonthValue?.(
        scheduleNextButton.dataset.dashboardScheduleMonth,
        1
      ) || "";
      previewState.selectedDate = "";
      renderSchedulePreview({ focusSelector: "[data-dashboard-schedule-next]" });
      return true;
    }
    const scheduleTodayButton = event.target.closest("[data-dashboard-schedule-today]");
    if (scheduleTodayButton && !scheduleTodayButton.disabled) {
      previewState.monthValue = "";
      previewState.selectedDate = getTodayValue();
      renderSchedulePreview({ focusSelector: "[data-dashboard-schedule-today]" });
      return true;
    }
    const selectedScheduleDateButton = event.target.closest("[data-dashboard-select-schedule-date]");
    if (selectedScheduleDateButton) {
      previewState.selectedDate = selectedScheduleDateButton.dataset.dashboardSelectScheduleDate;
      renderSchedulePreview({
        focusSelector: `[data-dashboard-select-schedule-date="${previewState.selectedDate}"]`,
      });
      return true;
    }
    const toggleTaskButton = event.target.closest("[data-dashboard-toggle-task]");
    if (toggleTaskButton) {
      if (!canEditHome()) return true;
      const task = readTasks().find((candidate) => candidate.id === toggleTaskButton.dataset.dashboardToggleTask);
      if (!task) {
        return true;
      }
      updateTask(task.id, { status: task.status === "done" ? "open" : "done" });
      refreshSurfaces();
      return true;
    }
    const removeTaskButton = event.target.closest("[data-dashboard-remove-task]");
    if (removeTaskButton) {
      if (!canEditHome()) return true;
      Promise.resolve(confirm({
        eyebrow: "Home",
        title: "Remove task?",
        message: "Remove this task?",
        confirmLabel: "Remove",
        tone: "danger",
      })).then((confirmed) => {
        if (!confirmed) return;
        removeTask(removeTaskButton.dataset.dashboardRemoveTask);
        refreshSurfaces();
      });
      return true;
    }
    const scheduleDateButton = event.target.closest("[data-dashboard-open-schedule-date]");
    if (scheduleDateButton) {
      if (!canAccessSchedule()) return true;
      setActiveWorkspace("schedule");
      openScheduleDate(scheduleDateButton.dataset.dashboardOpenScheduleDate);
      return true;
    }
    const periodizationDateButton = event.target.closest("[data-dashboard-open-periodization-date]");
    if (periodizationDateButton) {
      if (!canAccessWorkspace("periodization")) return true;
      openPeriodizationDate(periodizationDateButton.dataset.dashboardOpenPeriodizationDate);
      setActiveWorkspace("periodization");
      return true;
    }
    const openSessionDateButton = event.target.closest("[data-dashboard-open-session-date]");
    if (openSessionDateButton) {
      if (!canAccessWorkspace("session-planner")) return true;
      setActiveWorkspace("session-planner");
      openSessionDate(openSessionDateButton.dataset.dashboardOpenSessionDate);
      return true;
    }
    const presentationButton = event.target.closest("[data-dashboard-open-presentation]");
    if (presentationButton) {
      const card = presentationButton.closest("[data-dashboard-presentation-card]");
      const dateValue = getHomeDate();
      const meetingType = card?.dataset.dashboardPresentationType || "team";
      openPresentationMode(dateValue, meetingType);
      return true;
    }
    const matchSelectionButton = event.target.closest("[data-dashboard-open-match-selection]");
    if (matchSelectionButton) {
      const dateValue = matchSelectionButton.dataset.matchSelectionDate || getTodayValue();
      const meetingType = matchSelectionButton.dataset.matchSelectionMeetingType || "team";
      openPresentationMode(dateValue, meetingType, {
        slideType: matchSelectionButton.dataset.matchSelectionTarget || "",
        createIfMissing: matchSelectionButton.dataset.matchSelectionCreate === "true",
      });
      return true;
    }
    const createSessionDateButton = event.target.closest("[data-dashboard-create-session-date]");
    if (createSessionDateButton) {
      createSessionDate(createSessionDateButton.dataset.dashboardCreateSessionDate || getTodayValue());
      setActiveWorkspace("session-planner");
      return true;
    }
    const tacticalboardButton = event.target.closest("[data-dashboard-open-tacticalboard]");
    if (tacticalboardButton) {
      openTacticalBoardDate(tacticalboardButton.dataset.dashboardOpenTacticalboard || getTodayValue());
      return true;
    }
    const focusButton = event.target.closest("[data-dashboard-focus]");
    if (focusButton) {
      const target =
        focusButton.dataset.dashboardFocus === "task"
          ? ui.dashboardGrid?.querySelector("#dashboardTaskForm input[name='title']")
          : null;
      target?.focus();
      return true;
    }
    if (event.target.closest("[data-dashboard-open-top-tasks]")) {
      const taskTitleInput = ui.dashboardGrid?.querySelector("#dashboardTaskForm input[name='title']");
      if (!taskTitleInput) {
        return true;
      }
      taskTitleInput.scrollIntoView({ behavior: "smooth", block: "center" });
      taskTitleInput.focus();
      return true;
    }
    const trigger = event.target.closest("[data-open-workspace]");
    if (!trigger) {
      return false;
    }
    setActiveWorkspace(trigger.dataset.openWorkspace);
    return true;
  }

  function handleDashboardGridSubmit(event) {
    const personalTodoForm = event.target.closest("#dashboardPersonalTodoForm");
    if (personalTodoForm) {
      event.preventDefault();
      const user = getCurrentUser();
      const values = getFormValues(personalTodoForm);
      if (!user || !values.title) {
        return true;
      }
      createTask({ title: values.title, assignedTo: user.id, scope: "personal" });
      refreshSurfaces();
      return true;
    }
    const taskForm = event.target.closest("#dashboardTaskForm");
    if (taskForm) {
      event.preventDefault();
      if (!canEditHome()) return true;
      const values = getFormValues(taskForm);
      createTask({ title: values.title, note: values.note, assignedTo: values.assignedTo, scope: "team" });
      renderCards();
      return true;
    }
    return false;
  }

  function handleModalClick(event) {
    const modalRoot = getElement("dashboardModalRoot");
    if (!modalRoot || modalRoot.hidden) {
      return false;
    }
    const user = getCurrentUser();
    if (modalRoot.querySelector("[data-dashboard-birthday-modal]") && event.target.closest("[data-dashboard-modal-close]")) {
      closeModal();
      return true;
    }
    if (event.target.closest("[data-dashboard-tutorial-never]")) {
      saveTutorialPreference(user?.id, false);
      closeModal();
      return true;
    }
    if (event.target.closest("[data-dashboard-tutorial-save]") || event.target.matches("[data-dashboard-modal-close]")) {
      saveTutorialPreference(user?.id, Boolean(modalRoot.querySelector("#dashboardTutorialShowNext")?.checked));
      closeModal();
      return true;
    }
    if (event.target.closest("[data-dashboard-news-dismiss]")) {
      markNewsSeen(user?.id);
      closeModal();
      return true;
    }
    return false;
  }

  function handleModalKeydown(event) {
    if (event.key !== "Escape") {
      return false;
    }
    const modalRoot = getElement("dashboardModalRoot");
    if (!modalRoot || modalRoot.hidden) {
      const schedulePreview = event.target?.closest?.("#dashboardSchedulePreview");
      if (!previewState.selectedDate || !schedulePreview) return false;
      const selectedDate = previewState.selectedDate;
      previewState.selectedDate = "";
      renderSchedulePreview({
        preview: schedulePreview,
        focusSelector: `[data-dashboard-select-schedule-date="${selectedDate}"]`,
      });
      return true;
    }
    const user = getCurrentUser();
    if (modalRoot.querySelector("#dashboardTutorialShowNext")) {
      saveTutorialPreference(user?.id, Boolean(modalRoot.querySelector("#dashboardTutorialShowNext")?.checked));
    } else if (modalRoot.querySelector("[data-dashboard-birthday-modal]")) {
      closeModal();
      return true;
    } else {
      markNewsSeen(user?.id);
    }
    closeModal();
    return true;
  }

  function bindInteractions() {
    const ui = getUi();
    homeDay.bind();
    win?.addEventListener?.("platform:user-change", () => {
      if (["home", "admin"].includes(getActiveWorkspaceId())) syncTeamSeasons();
      else seasonPicker.reset();
    });
    ui.dashboardGrid?.addEventListener("click", handleDashboardGridClick);
    ui.dashboardGrid?.addEventListener("submit", handleDashboardGridSubmit);
    documentRef.addEventListener("click", handleModalClick);
    documentRef.addEventListener("keydown", handleModalKeydown);
  }

  return { bindInteractions };
}
