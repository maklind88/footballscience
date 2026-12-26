function alertTitle(value) {
  if (value?.level === "critical") return value.ratio >= .95 ? "Storage nearly full" : "Storage filling fast";
  if (value?.level === "warning") return value.ratio >= .8 ? "Storage running low" : "Storage growing quickly";
  return "";
}
const formatSize = bytes => {
  if (bytes < 1024) return bytes + " B";
  const unit = bytes >= 1073741824 ? 3 : bytes >= 1048576 ? 2 : 1;
  return (bytes / 1024 ** unit).toLocaleString("en-GB", { maximumFractionDigits: 1 }) + " " +
    ["B", "KiB", "MiB", "GiB"][unit];
};
const usageLabel = ratio => ratio > 0 && ratio < 0.01 ? "<1%" : Math.floor(100 * ratio + 1e-10) + "%";
const riskText = value => value.remaining === 0 ? "No space left in the current browser estimate."
  : value.daysLeft !== null && value.daysLeft <= 30 ? horizon(value.daysLeft)
  : usageLabel(value.ratio) + " of this site’s browser storage is in use.";

function horizon(days) {
  if (days < 1) return "At this pace, space could run out in less than a day.";
  if (days > 365) return "More than a year of space at this pace.";
  const count = Math.ceil(days);
  return "About " + count + (count === 1 ? " day" : " days") + " left at this pace.";
}

function element(doc, tag, text) {
  const node = doc.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function styles(doc) {
  if (doc.querySelector("link[data-storage-forecast-style]")) return;
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  link.dataset.storageForecastStyle = "";
  link.href = new URL("./storage-forecast.css", import.meta.url).href;
  doc.head.append(link);
}

export function renderStorageForecast(host, value) {
  const doc = host.ownerDocument;
  styles(doc);
  const { level, ratio, usage, quota, remaining, bytesPerDay, daysLeft } = value;
  host.dataset.storageForecast = "";
  host.dataset.level = level;
  host.setAttribute("aria-label", "Storage forecast");
  const header = element(doc, "header");
  header.append(element(doc, "h3", "Browser storage"));
  host.replaceChildren(header);
  if (level === "unknown") {
    host.append(element(doc, "p", "Browser storage estimate unavailable. Remaining space and time are unknown."));
    return;
  }
  header.append(element(doc, "strong", alertTitle(value) || usageLabel(ratio) + " used"));
  const meter = element(doc, "meter");
  meter.min = 0;
  meter.max = 1;
  meter.value = ratio;
  meter.setAttribute("aria-label", "Browser storage used by this site");
  meter.setAttribute("aria-valuetext", usageLabel(ratio) + " used");
  const amount = element(doc, "div");
  amount.append(element(doc, "strong", formatSize(remaining) + " left"),
    element(doc, "span", formatSize(usage) + " of " + formatSize(quota) + " used"));
  host.append(amount, meter);
  let trend;
  if (remaining === 0) trend = riskText(value);
  else if (value.trendUnavailable) trend = "Daily readings unavailable. Only the current estimate can be checked.";
  else if (bytesPerDay === null) trend = "";
  else if (daysLeft === null) trend = "No sustained increase across the last " + value.count + " readings.";
  else trend = horizon(daysLeft) + " Recent growth is about " + formatSize(Math.ceil(bytesPerDay)) + " per day.";
  if (trend) host.append(element(doc, "p", trend));
  if (alertTitle(value)) host.append(element(doc, "p",
    "Check pending saves and back up your work. Keep this site’s data and offline copies intact."));
  const details = element(doc, "details");
  details.append(element(doc, "summary", trend ? "About this estimate" : "When will I see a forecast?"));
  if (!trend) details.append(element(doc, "small", "A forecast needs readings on 3 days over at least 48 hours."));
  if (value.lastSample != null) {
    const when = new Date(value.lastSample).toLocaleString("en-GB", {
      day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    });
    details.append(element(doc, "small", "Last automatic reading · " + when));
  }
  details.append(element(doc, "small",
    "Estimated for Football Science in this browser across all accounts. Device free space and localStorage have separate limits."));
  host.append(details);
}

// One persistent indicator, independent of sync failures and unread messages.
// A change in severity updates the same controls without moving keyboard focus.
const warningCleanup = new WeakMap();
export function showStorageWarning(doc, value, review) {
  const profile = doc.getElementById("profileMenuButton");
  const button = doc.getElementById("dataSafetyHealthButton");
  if (!profile || !button) return;
  const level = value?.level;
  const title = alertTitle(value);
  let note = button.querySelector("[data-storage-note]");
  let banner = doc.querySelector("[data-storage-warning]");
  if (!title) {
    warningCleanup.get(doc)?.();
    warningCleanup.delete(doc);
    if (!note && !banner && !profile.hasAttribute("data-storage-level")) return;
    note?.remove();
    banner?.remove();
    delete profile.dataset.storageLevel;
    for (const item of [profile, button]) {
      const ids = (item.getAttribute("aria-describedby") || "").split(/\s+/)
        .filter(id => id && id !== "storageForecastNote");
      if (ids.length) item.setAttribute("aria-describedby", ids.join(" "));
      else item.removeAttribute("aria-describedby");
    }
    return;
  }
  styles(doc);
  if (!note) {
    note = element(doc, "span");
    note.id = "storageForecastNote";
    note.dataset.storageNote = "";
    button.querySelector("#dataSafetyStatus")?.after(note);
    for (const item of [profile, button]) {
      item.setAttribute("aria-describedby", ((item.getAttribute("aria-describedby") || "") + " " + note.id).trim());
    }
  }
  profile.dataset.storageLevel = level;
  note.dataset.level = level;
  if (note.textContent !== title) note.textContent = title;
  if (!banner) {
    // The dialog may measure storage before the periodic monitor has started.
    // Drop its shortcuts immediately when the verified team changes.
    const win = doc.defaultView;
    const scope = win?.platformAuthStore?.getStorageHealthScope?.();
    const revoke = () => {
      if (!scope || scope !== win.platformAuthStore?.getStorageHealthScope?.()) showStorageWarning(doc, null);
    };
    win?.addEventListener("platform:user-change", revoke);
    warningCleanup.set(doc, () => win?.removeEventListener("platform:user-change", revoke));
    banner = element(doc, "aside");
    banner.dataset.storageWarning = "";
    banner.setAttribute("aria-label", "Storage warning");
    const copy = element(doc, "div");
    copy.setAttribute("aria-live", "polite");
    copy.append(element(doc, "strong"), element(doc, "span"));
    const open = element(doc, "button", "Review storage");
    open.type = "button";
    open.setAttribute("aria-haspopup", "dialog");
    open.addEventListener("click", review);
    banner.append(copy, open);
    doc.querySelector(".platform-home-hero")?.after(banner);
  }
  banner.dataset.level = level;
  const text = riskText(value);
  if (banner.querySelector("strong").textContent !== title) banner.querySelector("strong").textContent = title;
  if (banner.querySelector("span").textContent !== text) banner.querySelector("span").textContent = text;
}
