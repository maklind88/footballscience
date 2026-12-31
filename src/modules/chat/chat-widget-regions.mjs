export function createChatWidgetRegions({ documentRef, renderDashboardChatWidget }) {
  let dashboardChatMessageRegionUpdateDeferred = false;
  let dashboardChatThreadListUpdateDeferred = false;
  let dashboardChatThreadListRefreshQueued = false;

  function readOpenDashboardChatMessageMenu(root) {
    const menu = root?.querySelector?.(
      ".dashboard-chat-message-reaction-menu[open], .dashboard-chat-message-menu[open]"
    );
    const messageCard = menu?.closest?.("[data-dashboard-chat-message-id]");
    const messageId = String(messageCard?.dataset?.dashboardChatMessageId || "").trim();
    if (!menu || !messageId) {
      return null;
    }
    return {
      messageId,
      type: menu.classList.contains("dashboard-chat-message-reaction-menu") ? "reaction" : "actions",
    };
  }

  function restoreOpenDashboardChatMessageMenu(root, state) {
    if (!root || !state?.messageId) {
      return;
    }
    const messageCard = Array.from(root.querySelectorAll("[data-dashboard-chat-message-id]"))
      .find((candidate) => candidate.dataset.dashboardChatMessageId === state.messageId);
    const selector = state.type === "reaction"
      ? ".dashboard-chat-message-reaction-menu"
      : ".dashboard-chat-message-menu";
    messageCard?.querySelector(selector)?.setAttribute("open", "");
  }

  function getDashboardChatRegionKey(element = null) {
    if (!element) {
      return "";
    }
    if (element.tagName === "HEADER") {
      return "header";
    }
    const priorityClasses = [
      "dashboard-chat-widget-actions",
      "dashboard-chat-widget-body",
      "dashboard-chat-thread-list",
      "dashboard-chat-conversation",
      "dashboard-chat-inbox-head",
      "dashboard-chat-thread-scroll",
      "dashboard-chat-mobile-thread-bar",
      "dashboard-chat-status-overlay",
      "dashboard-chat-pins",
      "dashboard-chat-unread-jump",
      "dashboard-chat-list",
      "dashboard-chat-typing",
      "dashboard-chat-voice-host",
      "dashboard-chat-reply-ref",
      "dashboard-chat-attachment-draft",
      "dashboard-chat-form",
      "dashboard-chat-widget-toast",
      "dashboard-chat-confirm-overlay",
      "dashboard-chat-group-create-overlay",
      "dashboard-chat-settings-overlay",
      "dashboard-chat-details-panel",
    ];
    const classKey = priorityClasses.find((className) => element.classList?.contains(className));
    if (classKey) {
      return classKey;
    }
    return `${element.tagName || "node"}:${Array.from(element.classList || []).find((className) => className.startsWith("dashboard-chat-")) || "region"}`;
  }

  function syncDashboardChatRegionAttributes(currentElement, nextElement) {
    Array.from(currentElement?.attributes || []).forEach((attribute) => {
      if (!nextElement.hasAttribute(attribute.name)) {
        currentElement.removeAttribute(attribute.name);
      }
    });
    Array.from(nextElement?.attributes || []).forEach((attribute) => {
      if (currentElement.getAttribute(attribute.name) !== attribute.value) {
        currentElement.setAttribute(attribute.name, attribute.value);
      }
    });
  }

  function getComparableDashboardChatRegionHtml(element = null, patchDirectory = false) {
    const clone = element?.cloneNode?.(true);
    clone?.querySelectorAll?.("textarea").forEach((textarea) => textarea.removeAttribute("style"));
    // Typing swaps voice for send. The view derives these flags again from the
    // live draft after patching. Replacing the form here closes the camera menu.
    if (clone?.hasAttribute?.("data-dashboard-chat-form")) {
      // The submit handler holds the lock on the live form until the response.
      clone.removeAttribute("data-dashboard-chat-sending");
      clone.querySelector("[data-dashboard-chat-record-voice]")?.removeAttribute("hidden");
      const send = clone.querySelector('button[type="submit"]');
      send?.removeAttribute("hidden");
      send?.removeAttribute("disabled");
      if (patchDirectory) {
        clone.querySelector("[data-dashboard-chat-input]")?.removeAttribute("aria-label");
        clone.querySelector("[data-dashboard-chat-mention-picker]")?.remove();
        // The optional picker leaves indentation on either side when removed.
        const shell = clone.querySelector(".dashboard-chat-input-shell");
        while (shell?.lastChild?.nodeType === 3 && !shell.lastChild.textContent.trim()) shell.lastChild.remove();
      }
    }
    // A file chooser's transient filter must not replace the composer on a message refresh.
    clone?.querySelector?.("[data-dashboard-chat-attachment-input]")?.removeAttribute("accept");
    if (clone?.hasAttribute?.("data-dashboard-chat-menu-thread")) clone.removeAttribute("open");
    clone?.querySelectorAll?.(":is(.dashboard-chat-emoji-menu, .dashboard-chat-attachment-menu)[open]")
      .forEach((menu) => menu.removeAttribute("open"));
    return clone?.outerHTML || "";
  }

  function patchComposerDirectory(currentForm, nextForm) {
    const input = currentForm.querySelector("[data-dashboard-chat-input]");
    const label = nextForm.querySelector("[data-dashboard-chat-input]")?.getAttribute("aria-label");
    if (label && input?.getAttribute("aria-label") !== label) input?.setAttribute("aria-label", label);
    const current = currentForm.querySelector("[data-dashboard-chat-mention-picker]");
    const next = nextForm.querySelector("[data-dashboard-chat-mention-picker]");
    if (!next) current?.remove();
    else if (!current) input?.parentElement?.append(next.cloneNode(true));
    else if (!current.isEqualNode(next)) current.replaceWith(next.cloneNode(true));
  }

  function getDashboardChatMessageListItemKey(element = null, index = 0) {
    if (!element) {
      return `missing:${index}`;
    }
    const messageId = String(element.dataset?.dashboardChatMessageId || "").trim();
    if (messageId) {
      return `message:${messageId}`;
    }
    const unreadMessageId = String(element.dataset?.dashboardChatFirstUnreadMessageId || "").trim();
    if (unreadMessageId) {
      return `unread:${unreadMessageId}`;
    }
    if (element.classList?.contains("dashboard-chat-date-separator")) {
      const nextMessageId = String(
        element.nextElementSibling?.dataset?.dashboardChatMessageId ||
          element.nextElementSibling?.nextElementSibling?.dataset?.dashboardChatMessageId ||
          ""
      ).trim();
      return `date:${nextMessageId || element.textContent?.trim() || index}`;
    }
    if (element.classList?.contains("dashboard-chat-load-more")) {
      return `load-more:${element.dataset?.dashboardChatLoadEarlier || "thread"}`;
    }
    if (element.classList?.contains("dashboard-chat-empty-state")) {
      return "empty-state";
    }
    return `${getDashboardChatRegionKey(element)}:${index}`;
  }

  function getComparableDashboardChatMessageHtml(element = null) {
    const clone = element?.cloneNode?.(true);
    // The notification's temporary highlight belongs to the live node. A
    // background refresh of identical content should not interrupt its scroll.
    if (clone?.classList?.contains("is-deep-link-target")) {
      clone.classList.remove("is-deep-link-target", "is-search-match", "is-active-search-match");
    }
    clone
      ?.querySelectorAll?.(".dashboard-chat-message-menu[open], .dashboard-chat-message-reaction-menu[open], .dashboard-chat-message-menu-delete[open]")
      .forEach((menu) => menu.removeAttribute("open"));
    // The signed attachment remains comparable. Playback position belongs to the live player.
    clone?.querySelectorAll?.(".chat-voice-clip .chat-voice-player").forEach(player => player.replaceChildren());
    clone?.querySelectorAll?.(".dashboard-chat-message-menu-panel[style]").forEach((panel) => panel.removeAttribute("style"));
    return clone?.outerHTML || "";
  }

  function reconcileDashboardChatMessageList(currentList, nextList) {
    syncDashboardChatRegionAttributes(currentList, nextList);
    const nextByKey = new Map(
      Array.from(nextList.children, (child, index) => [getDashboardChatMessageListItemKey(child, index), child])
    );
    const currentByKey = new Map();

    // Remove stale separators first so the messages after them can stay in place.
    Array.from(currentList.children).forEach((child, index) => {
      const key = getDashboardChatMessageListItemKey(child, index);
      if (nextByKey.has(key) && !currentByKey.has(key)) {
        currentByKey.set(key, child);
      } else {
        child.remove();
      }
    });

    Array.from(nextByKey).forEach(([key, nextChild], index) => {
      const currentChild = currentByKey.get(key);
      let liveChild = currentChild;

      if (!currentChild) {
        liveChild = nextChild.cloneNode(true);
      } else if (
        getComparableDashboardChatMessageHtml(currentChild) !==
        getComparableDashboardChatMessageHtml(nextChild)
      ) {
        const hasOpenMessageControl = Boolean(
          currentChild.matches?.("[data-dashboard-chat-message-id]") &&
            currentChild.querySelector(
              ".dashboard-chat-message-menu[open], .dashboard-chat-message-reaction-menu[open]"
            )
        );
        if (hasOpenMessageControl) {
          dashboardChatMessageRegionUpdateDeferred = true;
        } else {
          liveChild = nextChild.cloneNode(true);
          currentChild.replaceWith(liveChild);
        }
      }

      const positionElement = currentList.children[index] || null;
      if (liveChild !== positionElement) {
        currentList.insertBefore(liveChild, positionElement);
      }
    });
  }

  function getDashboardChatActiveThreadIdFromList(threadList = null) {
    return String(
      threadList?.querySelector?.("[data-dashboard-chat-thread].is-active")?.dataset?.dashboardChatThread || ""
    ).trim();
  }

  function queueDashboardChatThreadListRefreshAfterPointerLeave(threadList = null) {
    if (!threadList?.addEventListener || dashboardChatThreadListRefreshQueued) {
      return;
    }
    dashboardChatThreadListRefreshQueued = true;
    threadList.addEventListener(
      "pointerleave",
      () => {
        dashboardChatThreadListRefreshQueued = false;
        renderDashboardChatWidget();
      },
      { once: true }
    );
  }

  function shouldDeferDashboardChatThreadListUpdate(currentList = null, nextList = null) {
    const hoveredThread = currentList?.querySelector?.("[data-dashboard-chat-thread]:hover");
    if (!hoveredThread) {
      return false;
    }
    return (
      getDashboardChatActiveThreadIdFromList(currentList) ===
      getDashboardChatActiveThreadIdFromList(nextList)
    );
  }

  function appendNewDashboardChatThreads(currentList, nextList) {
    const selector = "[data-dashboard-chat-thread]";
    const currentThreadIds = new Set(
      Array.from(currentList.querySelectorAll(selector), (thread) => thread.dataset.dashboardChatThread)
    );
    // Preserve pointer targets, but never hide a newly discovered conversation.
    nextList.querySelectorAll(selector).forEach((thread) => {
      if (!currentThreadIds.has(thread.dataset.dashboardChatThread)) {
        currentList.appendChild(thread.cloneNode(true));
      }
    });
  }

  function reconcileDashboardChatRegions(currentParent, nextParent) {
    const currentChildren = Array.from(currentParent?.children || []);
    const currentByKey = new Map(currentChildren.map((child) => [getDashboardChatRegionKey(child), child]));
    const retainedChildren = new Set();

    Array.from(nextParent?.children || []).forEach((nextChild, index) => {
      const key = getDashboardChatRegionKey(nextChild);
      const currentChild = currentByKey.get(key);
      let liveChild = currentChild;
      if (!currentChild) {
        liveChild = nextChild.cloneNode(true);
      } else if (["header", "dashboard-chat-widget-actions", "dashboard-chat-widget-body", "dashboard-chat-thread-list", "dashboard-chat-conversation"].includes(key)) {
        syncDashboardChatRegionAttributes(currentChild, nextChild);
        reconcileDashboardChatRegions(currentChild, nextChild);
      } else if (
        key === "dashboard-chat-thread-scroll" &&
        shouldDeferDashboardChatThreadListUpdate(currentChild, nextChild)
      ) {
        appendNewDashboardChatThreads(currentChild, nextChild);
        dashboardChatThreadListUpdateDeferred = true;
        queueDashboardChatThreadListRefreshAfterPointerLeave(currentChild);
      } else if (key === "dashboard-chat-list") {
        reconcileDashboardChatMessageList(currentChild, nextChild);
      } else if (key === "dashboard-chat-form" || currentChild.hasAttribute?.("data-dashboard-chat-menu-thread")) {
        // Keep focus during refresh. A different thread or permission set still replaces the menu.
        const patchDirectory = key === "dashboard-chat-form" && (
          currentChild.hasAttribute("data-dashboard-chat-sending") ||
          Boolean(currentChild.querySelector(".dashboard-chat-attachment-menu[open]"))
        );
        const currentHtml = getComparableDashboardChatRegionHtml(currentChild, patchDirectory);
        if (currentHtml !== getComparableDashboardChatRegionHtml(nextChild, patchDirectory)) {
          liveChild = nextChild.cloneNode(true);
          currentChild.replaceWith(liveChild);
        } else if (patchDirectory) {
          patchComposerDirectory(currentChild, nextChild);
        }
      } else if (key === "dashboard-chat-unread-jump") {
        // Visibility and count are controlled by the viewport. Keep the focus target stable.
        currentChild.dataset.dashboardChatJumpUnread = nextChild.dataset.dashboardChatJumpUnread;
      } else if (key !== "dashboard-chat-typing" && key !== "dashboard-chat-voice-host" && currentChild.outerHTML !== nextChild.outerHTML) {
        liveChild = nextChild.cloneNode(true);
        currentChild.replaceWith(liveChild);
      }

      const positionElement = currentParent.children[index] || null;
      if (liveChild !== positionElement) {
        currentParent.insertBefore(liveChild, positionElement);
      }
      retainedChildren.add(liveChild);
    });

    Array.from(currentParent?.children || []).forEach((child) => {
      if (!retainedChildren.has(child)) {
        child.remove();
      }
    });
  }

  function patchDashboardChatStableShell(root, html) {
    if (!documentRef?.createElement) {
      return false;
    }
    const currentWidget = root.querySelector(".dashboard-chat-widget.is-open");
    if (!currentWidget) {
      return false;
    }
    const template = documentRef.createElement("template");
    template.innerHTML = String(html || "").trim();
    const nextWidget = template.content?.firstElementChild || null;
    if (!nextWidget?.classList?.contains("is-open")) {
      return false;
    }
    syncDashboardChatRegionAttributes(currentWidget, nextWidget);
    dashboardChatMessageRegionUpdateDeferred = false;
    dashboardChatThreadListUpdateDeferred = false;
    reconcileDashboardChatRegions(currentWidget, nextWidget);
    return true;
  }

  function getDashboardChatMessageRegionUpdateDeferred() {
    return dashboardChatMessageRegionUpdateDeferred;
  }

  function getDashboardChatThreadListUpdateDeferred() {
    return dashboardChatThreadListUpdateDeferred;
  }

  return {
    getDashboardChatMessageRegionUpdateDeferred, getDashboardChatThreadListUpdateDeferred,
    readOpenDashboardChatMessageMenu, restoreOpenDashboardChatMessageMenu,
    patchDashboardChatStableShell,
  };
}
