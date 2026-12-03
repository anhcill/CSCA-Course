import { lazy } from "react";

export const CHUNK_RELOAD_STORAGE_KEY = "csca:chunk-reload-at";
export const DEFAULT_RELOAD_COOLDOWN_MS = 10_000;
const STALE_CACHE_PREFIXES = [
  "workbox-precache",
  "app-assets-cache",
  "app-shell-html-cache",
];

const CHUNK_ERROR_PATTERNS = [
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /error loading dynamically imported module/i,
  /Expected a JavaScript(?:-or-Wasm)? module script/i,
  /Failed to load module script/i,
  /Unable to preload CSS/i,
  /Loading chunk [\w-]+ failed/i,
  /Loading CSS chunk [\w-]+ failed/i,
  /The requested module .* does not provide an export/i,
  /Unexpected token ['"]?<['"]?/i,
  /^Load failed$/i,
];

export const isChunkLoadError = (error) => {
  if (!error) return false;
  const name = String(error.name || "");
  const message = String(error.message || error || "").trim();
  if (name === "ChunkLoadError") return true;
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
};

const getDefaultStorage = () => {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Clears potentially stale Service Worker registrations and shell/asset caches
 * before a recovery reload so the browser is guaranteed to fetch fresh HTML
 * and current hashed bundles from the server on the very first reload.
 */
export const clearStaleServiceWorkerState = async ({ timeoutMs = 800 } = {}) => {
  if (typeof window === "undefined") return;

  const tasks = [];

  if ("serviceWorker" in navigator) {
    tasks.push(
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => Promise.allSettled(registrations.map((reg) => reg.unregister())))
        .catch(() => {}),
    );
  }

  if ("caches" in window) {
    tasks.push(
      window.caches
        .keys()
        .then((keys) => Promise.allSettled(
          keys
            .filter((key) => STALE_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix)))
            .map((key) => window.caches.delete(key)),
        ))
        .catch(() => {}),
    );
  }

  if (tasks.length === 0) return;
  await Promise.race([Promise.allSettled(tasks), wait(timeoutMs)]);
};

export const forceFreshReload = async ({
  clearCooldown = false,
  targetUrl = null,
  storage = getDefaultStorage(),
  timeoutMs = 800,
} = {}) => {
  if (clearCooldown) {
    try {
      storage?.removeItem?.(CHUNK_RELOAD_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }

  await clearStaleServiceWorkerState({ timeoutMs });

  if (typeof window !== "undefined" && window.location) {
    if (targetUrl) {
      window.location.assign(targetUrl);
    } else {
      window.location.reload();
    }
  }
};

const getDefaultReload = () => {
  void forceFreshReload({ clearCooldown: false });
};

/**
 * Triggers a single hard reload when a stale deployment chunk is encountered.
 * Guards with sessionStorage so a genuinely missing file cannot cause an infinite reload loop.
 */
export const reloadOnceForStaleChunk = ({
  storage = getDefaultStorage(),
  reload = getDefaultReload,
  now = () => Date.now(),
  cooldownMs = DEFAULT_RELOAD_COOLDOWN_MS,
} = {}) => {
  const currentTime = now();

  try {
    const rawLastReload = storage?.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastReloadAt = rawLastReload ? Number(rawLastReload) : 0;
    if (Number.isFinite(lastReloadAt) && lastReloadAt > 0 && currentTime - lastReloadAt < cooldownMs) {
      return false;
    }
    storage?.setItem(CHUNK_RELOAD_STORAGE_KEY, String(currentTime));
  } catch {
    // If sessionStorage is blocked (e.g. strict privacy mode), avoid risking an unguarded reload loop.
    return false;
  }

  reload();
  return true;
};

const assertValidLazyModule = (mod) => {
  if (!mod || (typeof mod !== "object" && typeof mod !== "function") || !("default" in mod)) {
    const error = new Error("Loaded module chunk is empty or invalid");
    error.name = "ChunkLoadError";
    throw error;
  }
  return mod;
};

/**
 * Loads a dynamic import with one quick retry for transient network blips,
 * then falls back to a one-time cache-busting reload if the bundle hash is stale after a deploy.
 */
export const loadModuleWithRetry = async (
  importer,
  {
    retryDelayMs = 400,
    reloadOnStale = () => reloadOnceForStaleChunk(),
    hangOnReload = true,
  } = {},
) => {
  try {
    return assertValidLazyModule(await importer());
  } catch {
    if (retryDelayMs > 0) {
      await wait(retryDelayMs);
    }

    try {
      return assertValidLazyModule(await importer());
    } catch (retryError) {
      if (isChunkLoadError(retryError)) {
        const didTriggerReload = reloadOnStale();
        if (didTriggerReload && hangOnReload) {
          // Keep Suspense fallback visible while the browser clears stale caches and reloads.
          return new Promise(() => {});
        }
      }
      throw retryError;
    }
  }
};

export const lazyWithRetry = (importer, options) => (
  lazy(() => loadModuleWithRetry(importer, options))
);

let swUpdatePending = false;
let handlersInstalled = false;

export const isSwUpdatePending = () => swUpdatePending;

export const markSwUpdatePending = () => {
  swUpdatePending = true;
};

export const installChunkErrorHandlers = () => {
  if (handlersInstalled || typeof window === "undefined") return;
  handlersInstalled = true;

  // NOTE: Do NOT call event.preventDefault() on `vite:preloadError`.
  // Vite's __vitePreload swallows the rejection and resolves to `undefined` when
  // defaultPrevented is true, which breaks `loadModuleWithRetry`'s retry loop and
  // causes React.lazy to throw `Cannot read properties of undefined (reading 'default')`.
  // Letting the error propagate allows `loadModuleWithRetry` to retry once and
  // lets `unhandledrejection` catch any non-lazy dynamic import failures cleanly.
  window.addEventListener("unhandledrejection", (event) => {
    if (isChunkLoadError(event?.reason)) {
      event.preventDefault();
      reloadOnceForStaleChunk();
    }
  });

  if ("serviceWorker" in navigator) {
    try {
      const hadControllerOnBoot = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (hadControllerOnBoot) {
          swUpdatePending = true;
        }
      });

      let lastUpdateCheckAt = 0;
      const checkForSwUpdate = () => {
        if (document.visibilityState && document.visibilityState !== "visible") return;
        const now = Date.now();
        if (now - lastUpdateCheckAt < 60_000) return;
        lastUpdateCheckAt = now;
        navigator.serviceWorker
          .getRegistration()
          .then((reg) => reg?.update?.())
          .catch(() => {});
      };

      document.addEventListener("visibilitychange", checkForSwUpdate);
      window.addEventListener("online", checkForSwUpdate);
    } catch {
      // Ignore restricted serviceWorker environments
    }
  }
};
