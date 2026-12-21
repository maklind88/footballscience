export function createDashboardPreferences({
  appearanceStorageKey, getCurrentUser, newsSeenStorageKey, newsVersion, normalizeAppearanceConfig,
  normalizeAppearanceValue, readAppearanceRaw, readJson, tutorialPrefsStorageKey, writeAppearanceRaw,
  writeJson,
}) {
  function readAppearanceState() {
    return normalizeAppearanceConfig(readAppearanceRaw(appearanceStorageKey) || {});
  }

  function writeAppearanceState(config) {
    const currentUser = getCurrentUser();
    const normalizedValue = normalizeAppearanceValue(config, {
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.id || "",
    });
    writeAppearanceRaw(appearanceStorageKey, normalizedValue);
    return JSON.parse(normalizedValue);
  }

  function getTutorialPrefs() {
    const parsed = readJson(tutorialPrefsStorageKey, {});
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  }

  function writeTutorialPrefs(prefs) { writeJson(tutorialPrefsStorageKey, prefs); }
  function getTutorialPreference(userId) { return getTutorialPrefs()[userId] ?? null; }

  function saveTutorialPreference(userId, showOnLogin) {
    if (!userId) {
      return;
    }
    writeTutorialPrefs({
      ...getTutorialPrefs(),
      [userId]: {
        showOnLogin: Boolean(showOnLogin),
        seenAt: new Date().toISOString(),
      },
    });
  }

  function shouldShowTutorialOnLogin(user) {
    return Boolean(user?.id && getTutorialPreference(user.id)?.showOnLogin);
  }

  function getNewsSeenMap() {
    const parsed = readJson(newsSeenStorageKey, {});
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  }

  function hasSeenNews(userId) { return getNewsSeenMap()[userId] === newsVersion; }

  function markNewsSeen(userId) {
    if (!userId) {
      return;
    }
    writeJson(newsSeenStorageKey, {
      ...getNewsSeenMap(),
      [userId]: newsVersion,
    });
  }

  return {
    getNewsSeenMap, getTutorialPreference, hasSeenNews, markNewsSeen, readAppearanceState,
    saveTutorialPreference, shouldShowTutorialOnLogin, writeAppearanceState,
  };
}
