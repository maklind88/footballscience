function getDefaultAssetVersion() {
  return globalThis.window?.__assetVersion || "";
}

function normalizeAssetHref(href, assetVersion = getDefaultAssetVersion()) {
  const value = String(href || "").trim();
  if (!value || !assetVersion || /(?:\?|&)v=/.test(value)) {
    return value;
  }

  const separator = value.includes("?") ? "&" : "?";
  return `${value}${separator}v=${encodeURIComponent(assetVersion)}`;
}

function createLoadError(kind, key, href) {
  return new Error(`Failed to load ${kind} "${key}" from ${href}`);
}

function resolveExistingElement(documentRef, id) {
  if (!id || typeof documentRef?.getElementById !== "function") {
    return null;
  }

  return documentRef.getElementById(id);
}

export function createPlatformModuleLoader(options = {}) {
  const documentRef = options.documentRef ?? globalThis.document;
  const assetVersion = options.assetVersion ?? getDefaultAssetVersion();
  const stylesheets = new Map();
  const scripts = new Map();
  const modules = new Map();

  function versionedHref(href) {
    return normalizeAssetHref(href, assetVersion);
  }

  function loadAsset(cache, kind, key, href, attributes) {
    const resourceKey = String(key || href || "").trim();
    if (!resourceKey) return Promise.resolve(null);
    if (cache.has(resourceKey)) return cache.get(resourceKey);

    const existing = resolveExistingElement(documentRef, attributes.id);
    if (existing) {
      const promise = Promise.resolve(existing);
      cache.set(resourceKey, promise);
      return promise;
    }
    if (!documentRef?.createElement || !documentRef?.head?.appendChild) return Promise.resolve(null);

    const url = versionedHref(href);
    const isScript = kind === "script";
    const element = documentRef.createElement(isScript ? "script" : "link");
    if (attributes.id) element.id = attributes.id;
    if (isScript) {
      element.src = url;
      element.async = attributes.async !== false;
      if (attributes.type) element.type = attributes.type;
    } else {
      element.rel = "stylesheet";
      element.href = url;
      if (attributes.media) element.media = attributes.media;
    }

    const promise = new Promise((resolve, reject) => {
      element.onload = () => {
        element.onload = element.onerror = null;
        resolve(element);
      };
      element.onerror = () => {
        element.onload = element.onerror = null;
        if (cache.get(resourceKey) === promise) cache.delete(resourceKey);
        element.remove();
        if (attributes.required) reject(createLoadError(kind, resourceKey, url));
        else resolve(null);
      };
    });
    cache.set(resourceKey, promise);
    try {
      documentRef.head.appendChild(element);
    } catch (error) {
      cache.delete(resourceKey);
      throw error;
    }
    return promise;
  }

  function loadStylesheet(key, href, attributes = {}) {
    return loadAsset(stylesheets, "stylesheet", key, href, attributes);
  }

  function loadScript(key, src, attributes = {}) {
    return loadAsset(scripts, "script", key, src, attributes);
  }

  function loadModule(key, importer) {
    const moduleKey = String(key || "").trim();
    if (!moduleKey || typeof importer !== "function") {
      return Promise.reject(new Error("A module key and importer are required."));
    }

    if (!modules.has(moduleKey)) {
      modules.set(
        moduleKey,
        Promise.resolve()
          .then(importer)
          .catch((error) => {
            modules.delete(moduleKey);
            throw error;
          })
      );
    }

    return modules.get(moduleKey);
  }

  function preloadModule(key, importer) {
    return loadModule(key, importer).catch(() => null);
  }

  return {
    versionedHref,
    loadStylesheet,
    loadScript,
    loadModule,
    preloadModule,
    hasStylesheet: (key) => stylesheets.has(key),
    hasScript: (key) => scripts.has(key),
    hasModule: (key) => modules.has(key),
  };
}

export { normalizeAssetHref };
