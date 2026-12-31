importScripts("/src/core/sessions-offline-code-worker.js");

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Give a fixed, local hint for finding remaining windows. Never return
// its address, free text, query values, user identity or client identifier.
function reviewWindowHint(page) {
  try {
    const url = new URL(page.url);
    if (url.origin !== self.location.origin || page.frameType === "nested") return {};
    const modules = new Map([
      ["home", "Home"], ["scouting", "Scouting"], ["schedule", "Schedule"], ["idp", "IDP"],
      ["periodization", "Period"], ["session-planner", "Sessions"], ["player-profiles", "Squad Room"],
      ["analysis-room", "Analysis"], ["medical-team", "Medical Room"], ["transfer-room", "Transfers"],
      ["set-pieces-room", "Set Pieces"], ["staff", "Team"], ["admin", "Admin"],
    ]);
    const label = ["/", "/index.html"].includes(url.pathname) ?
      modules.get(url.searchParams.get("workspace")) || "Football Science" : "another Football Science page";
    return { label, background: page.visibilityState === "hidden" };
  } catch { return {}; }
}

// Older tabs do not participate in Web Locks. Include uncontrolled pages
// before allowing the library to retire an already archived native mirror.
self.addEventListener("message", event => {
  if (event.data?.type !== "library-storage-exclusive" || event.source?.type !== "window" ||
      !event.ports?.[0] || new URL(event.source.url).origin !== self.location.origin) return;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(
    pages => {
      const exclusive = pages.length === 1 && pages[0].id === event.source.id;
      // Only report counts to the requesting page. Never send window IDs or URLs.
      const counts = {};
      if (event.data.includeCounts && pages.some(page => page.id === event.source.id)) {
        const others = pages.filter(page => page.id !== event.source.id);
        counts.windows = others.length;
        counts.embedded = others.filter(page => page.frameType === "nested").length;
        if (event.data.reviewHint === true && others.length === 1) {
          Object.assign(counts, reviewWindowHint(others[0]));
        }
        if (event.data.archiveHints === true && others.length > 1) {
          counts.labels = others.slice(0, 12).map(reviewWindowHint)
            .filter(hint => hint.label)
            .map(hint => hint.label + (hint.background ? " (background)" : "")).sort();
        }
      }
      event.ports[0].postMessage({ exclusive, ...counts });
    },
    () => event.ports[0].postMessage({ exclusive: false })
  ));
});

function parsePushPayload(event) {
  try {
    const payload = event.data?.json();
    return payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  } catch {
    return {};
  }
}

function notificationUrl(rawUrl) {
  const homeUrl = `${self.location.origin}/?workspace=home`;
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return homeUrl;
  try {
    const target = new URL(rawUrl, self.location.origin);
    if (target.origin === self.location.origin && target.pathname === "/" && !target.username && !target.password) {
      return target.href;
    }
  } catch {}
  return homeUrl;
}

// The worker must be self-contained for cold starts. Parity with the Staff
// banner is checked in QA. Keep the subject in the title even if the OS
// replaces the branded topic icon with the browser's own icon.
const reminderCopy = new Map([
  ["schedule", ["📅 Schedule", "Team calendar updated"]],
  ["task", ["☑️ Tasks", "New assignment for you"]],
  ["training", ["📋 Training", "Training reflection reminder"]],
  ["idp", ["🎯 IDP", "New item to review in IDP"]],
]);
const bellPath = "/?workspace=home&staffNotices=1";
const supportPath = bellPath + "&supportReport=";
const incidentPath = "/?workspace=admin&incidents=1";

function describeNotification(payload) {
  if (payload.schema === "footballscience-chat-push-v1") {
    const body = [payload.test === true ? "" : payload.title, payload.body]
      .map((line) => String(line || "").trim())
      .filter(Boolean)
      .join(" · ");
    return {
      title: payload.test === true ? "Football Science · 🔔 Test" : "Football Science · 💬 Chat",
      icon: payload.test === true ? "/assets/staff-alerts/reminder.png" : "/assets/staff-alerts/chat.png",
      body: body || "New chat activity",
      tag: String(payload.tag || payload.threadId || "footballscience-chat"),
      data: {
        url: notificationUrl(payload.url),
        threadId: payload.threadId || "",
        messageId: payload.messageId || "",
      },
    };
  }
  if (payload.schema === "footballscience-staff-push-v1" && payload.kind === "support") {
    const report = typeof payload.tag === "string" && /^footballscience-support-([0-9a-f]{32})$/.exec(payload.tag)?.[1];
    return {
      title: "Football Science · 🛟 Support",
      icon: "/assets/pwa/icon-192.png",
      body: payload.test === true ? "Test report received" : "New support report",
      tag: report ? payload.tag : "footballscience-support",
      data: { url: notificationUrl(report ? supportPath + report : bellPath) },
    };
  }
  if (payload.schema === "footballscience-staff-push-v1" && payload.kind === "reminder") {
    if (payload.category === "incident" && ["high", "critical"].includes(payload.priority) &&
        typeof payload.tag === "string" && /^footballscience-incident-[0-9a-f]{32}$/.test(payload.tag)) {
      const priority = payload.priority === "critical" ? "Critical" : "High";
      return {
        title: payload.test === true ? "Football Science · 🔔 Incident test" : "Football Science · ⚠️ Incidents",
        body: payload.test === true ? "Test alert received" : priority + " priority · Technical action needed",
        icon: "/assets/pwa/icon-192.png",
        tag: payload.tag,
        data: { url: notificationUrl(incidentPath), incident: true },
      };
    }
    const category = reminderCopy.has(payload.category) ? payload.category : "reminder";
    const [topic, body] = reminderCopy.get(category) || ["🔔 Reminders", "New reminders and updates"];
    return {
      title: "Football Science · " + topic,
      icon: "/assets/staff-alerts/" + category + ".png",
      body,
      tag: /^footballscience-reminder-[0-9a-f]{32}$/.test(payload.tag) ? payload.tag : "footballscience-reminder",
      data: { url: notificationUrl(bellPath) },
    };
  }
  const isPlayerFeedback = payload.schema === "footballscience-staff-push-v1" && payload.kind === "player-feedback";
  return {
    title: isPlayerFeedback ? "Football Science · 📝 Feedback" : "Football Science · 🔔 Staff",
    icon: isPlayerFeedback ? "/assets/staff-alerts/feedback.png" : "/assets/staff-alerts/reminder.png",
    body: isPlayerFeedback ? "New player feedback in IDP" : "New activity is available.",
    tag: isPlayerFeedback ? String(payload.tag || "footballscience-staff-player-feedback") : "footballscience-staff",
    data: { url: notificationUrl(isPlayerFeedback ? "/?workspace=idp" : "/?workspace=home") },
  };
}

// Only the initiating test listens on this random, short-lived channel.
// Neither account data nor notification contents are sent to windows.
function reportTestResult(payload, result) {
  if (payload.schema !== "footballscience-chat-push-v1" || payload.test !== true ||
      !/^footballscience-chat-push-test-[a-f0-9-]{36}$/i.test(payload.tag)) return;
  try {
    const channel = new BroadcastChannel(payload.tag);
    channel.postMessage(result);
    channel.close();
  } catch {} // A receipt is optional and must never block a notification.
}

async function displayPush(payload) {
  const { title, ...notification } = describeNotification(payload);
  try {
    await self.registration.showNotification(title, {
      ...notification,
      renotify: false,
      badge: "/assets/football-science-mark.png",
    });
  } catch (error) {
    reportTestResult(payload, "rejected");
    throw error;
  }
  reportTestResult(payload, "accepted");
  if (payload.schema === "footballscience-staff-push-v1" && ["player-feedback", "reminder", "support"].includes(payload.kind)) {
    // A hint only. Each open Staff page reads its own authorized bell feed.
    try {
      const windows = await self.clients.matchAll({ type: "window" });
      for (const page of windows) {
        const url = new URL(page.url);
        if (page.visibilityState === "visible" && page.frameType !== "nested" &&
            url.origin === self.location.origin && ["/", "/index.html"].includes(url.pathname)) {
          page.postMessage({ type: notification.data.incident ? "staff-incidents-changed" :
            payload.kind === "support" ? "staff-support-changed" : "staff-notices-changed" });
        }
      }
    } catch {}
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil(displayPush(parsePushPayload(event)));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = notificationUrl(event.notification.data?.url);
  event.waitUntil((async () => {
    if (event.notification.data?.incident === true && targetUrl === self.location.origin + incidentPath) {
      return self.clients.openWindow(targetUrl);
    }
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const prefix = self.location.origin + supportPath;
    const report = targetUrl.startsWith(prefix) ? targetUrl.slice(prefix.length) : "";
    const destinationWindow = windows.find((client) => client.url === targetUrl && (!report || client.frameType !== "nested"));
    if (destinationWindow) {
      try {
        const focused = await destinationWindow.focus();
        if (/^[0-9a-f]{32}$/.test(report)) {
          destinationWindow.postMessage({ type: "staff-support-open", report });
        }
        return focused;
      } catch {}
    }
    return self.clients.openWindow(targetUrl);
  })());
});
