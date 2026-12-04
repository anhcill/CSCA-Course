/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  useEffect,
  useRef,
} from "react";
import { useLocation } from "react-router-dom";
import Loading, { preloadStudyLottie } from "../components/Loading";
import { useAuthContext } from "./AuthContext.jsx";
import {
  LoadingOverlayStateContext,
  isWorkspaceLoadingPath,
} from "./loadingOverlayState.js";

const LoadingContext = createContext(null);

// Public website (Home & related pages): deliberate, silky-smooth Lottie loading (~1.45s boot)
const PUBLIC_BOOT_MIN_VISIBLE_MS = 1450;
const PUBLIC_BOOT_READY_CAP_MS = 2600;
const PUBLIC_ROUTE_HOLD_MIN_MS = 850;
const PUBLIC_ACTION_HOLD_MIN_MS = 450;
const PUBLIC_RELEASE_HYSTERESIS_MS = 180;

// Workspace routes (LMS student, teacher, admin): fast, crisp, lightweight traditional spinner
const WORKSPACE_ROUTE_HOLD_MIN_MS = 180;
const WORKSPACE_ACTION_HOLD_MIN_MS = 180;
const WORKSPACE_RELEASE_HYSTERESIS_MS = 100;

// Singleton ref to support calling globalLoading outside React components
let globalShowLoading = null;
let globalHideLoading = null;
let globalRegisterBootTask = null;

export const globalLoading = {
  show: (text) => {
    if (globalShowLoading) globalShowLoading(text);
  },
  hide: () => {
    if (globalHideLoading) globalHideLoading();
  },
  registerBootTask: (promise) => {
    if (globalRegisterBootTask) globalRegisterBootTask(promise);
  },
};

const nowMs = () =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

const withTimeout = (promise, ms) =>
  new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = window.setTimeout(finish, ms);
    Promise.resolve(promise)
      .catch(() => {})
      .finally(() => {
        window.clearTimeout(timer);
        finish();
      });
  });

const waitTwoPaintFrames = (cb) => {
  let raf1 = 0;
  let raf2 = 0;
  raf1 = window.requestAnimationFrame(() => {
    raf2 = window.requestAnimationFrame(() => {
      cb();
    });
  });
  return () => {
    if (raf1) window.cancelAnimationFrame(raf1);
    if (raf2) window.cancelAnimationFrame(raf2);
  };
};

export const LoadingProvider = ({ children }) => {
  const { pathname } = useLocation();
  const isWorkspace = isWorkspaceLoadingPath(pathname);
  const isWorkspaceRef = useRef(isWorkspace);
  isWorkspaceRef.current = isWorkspace;

  const auth = useAuthContext();
  const authLoading = Boolean(auth?.loading);

  // Only public routes run the ~1.45s full-screen Lottie boot splash.
  // Workspace routes (LMS / Teacher / Admin) start ready immediately and only
  // display the compact traditional spinner while actual auth/chunk/data holds are active.
  const [bootPending, setBootPending] = useState(() => !isWorkspace);
  const [hasCompletedBoot, setHasCompletedBoot] = useState(() => isWorkspace);

  // Active holds (route Suspense, auth guards, initial page data, manual actions)
  const holdsRef = useRef(new Map());
  const manualStackRef = useRef([]);
  const [holdCount, setHoldCount] = useState(0);
  const [loadingText, setLoadingText] = useState("");
  const [slowFooter, setSlowFooter] = useState(null);

  // Actual rendered visibility with minimum duration + release hysteresis
  const [overlayVisible, setOverlayVisible] = useState(() => !isWorkspace);
  const overlayVisibleRef = useRef(!isWorkspace);
  const visibleSinceRef = useRef(nowMs());
  const requiredMinMsRef = useRef(isWorkspace ? 0 : PUBLIC_BOOT_MIN_VISIBLE_MS);
  const releaseTimerRef = useRef(null);
  const cancelPaintRef = useRef(null);

  // Boot readiness tracking
  const bootTasksRef = useRef([]);
  const authSettledRef = useRef(!authLoading);
  const authResolversRef = useRef([]);

  useEffect(() => {
    if (!authLoading && !authSettledRef.current) {
      authSettledRef.current = true;
      const resolvers = authResolversRef.current.splice(0);
      resolvers.forEach((resolve) => resolve());
    }
  }, [authLoading]);

  const registerBootTask = useCallback((promise) => {
    if (!promise || typeof promise.then !== "function") return;
    bootTasksRef.current.push(promise);
  }, []);

  // Run initial boot readiness gate once on mount for public website routes
  useEffect(() => {
    if (isWorkspaceRef.current) return undefined;

    let cancelled = false;
    const bootStartedAt = nowMs();

    const waitForWindowLoad =
      document.readyState === "complete"
        ? Promise.resolve()
        : new Promise((resolve) => {
            window.addEventListener("load", resolve, { once: true });
          });

    const waitForFonts =
      document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();

    const waitForAuth = authSettledRef.current
      ? Promise.resolve()
      : new Promise((resolve) => {
          authResolversRef.current.push(resolve);
        });

    const runBootGate = async () => {
      // Allow children's mount effects to register any initial boot tasks (e.g. Hero image)
      await new Promise((resolve) => window.setTimeout(resolve, 60));

      const tasks = [
        withTimeout(preloadStudyLottie(), 900),
        withTimeout(waitForFonts, 1500),
        withTimeout(waitForWindowLoad, 2000),
        withTimeout(waitForAuth, 2000),
        ...bootTasksRef.current.map((task) => withTimeout(task, 1800)),
      ];

      await withTimeout(Promise.all(tasks), PUBLIC_BOOT_READY_CAP_MS);
      if (cancelled) return;

      const elapsed = nowMs() - bootStartedAt;
      const remaining = Math.max(0, PUBLIC_BOOT_MIN_VISIBLE_MS - elapsed);

      const finishBoot = () => {
        if (cancelled) return;
        setBootPending(false);
      };

      if (remaining > 0) {
        window.setTimeout(finishBoot, remaining);
      } else {
        finishBoot();
      }
    };

    void runBootGate();

    return () => {
      cancelled = true;
    };
  }, []);

  const syncHoldState = useCallback(() => {
    const map = holdsRef.current;
    setHoldCount(map.size);
    let latestText = "";
    for (const entry of map.values()) {
      if (entry.text && entry.text !== "Đang tải...") {
        latestText = entry.text;
      }
    }
    setLoadingText(latestText);
  }, []);

  const acquireHold = useCallback(
    ({ text = "", kind = "route", minMs } = {}) => {
      const id = Symbol(kind);
      const workspaceNow = isWorkspaceRef.current;
      const effectiveMinMs =
        typeof minMs === "number"
          ? minMs
          : kind === "action"
          ? workspaceNow
            ? WORKSPACE_ACTION_HOLD_MIN_MS
            : PUBLIC_ACTION_HOLD_MIN_MS
          : workspaceNow
          ? WORKSPACE_ROUTE_HOLD_MIN_MS
          : PUBLIC_ROUTE_HOLD_MIN_MS;

      holdsRef.current.set(id, { text, kind, minMs: effectiveMinMs });

      if (holdsRef.current.size === 1 && !overlayVisibleRef.current) {
        visibleSinceRef.current = nowMs();
        requiredMinMsRef.current = effectiveMinMs;
      } else {
        requiredMinMsRef.current = Math.max(requiredMinMsRef.current, effectiveMinMs);
      }

      syncHoldState();

      let released = false;
      return () => {
        if (released) return;
        released = true;
        if (holdsRef.current.delete(id)) {
          syncHoldState();
        }
      };
    },
    [syncHoldState]
  );

  const showLoading = useCallback(
    (text = "Đang tải...") => {
      const release = acquireHold({ text, kind: "action" });
      manualStackRef.current.push(release);
    },
    [acquireHold]
  );

  const hideLoading = useCallback(() => {
    const release = manualStackRef.current.pop();
    if (release) release();
  }, []);

  const resetLoading = useCallback(() => {
    while (manualStackRef.current.length > 0) {
      const release = manualStackRef.current.pop();
      if (release) release();
    }
    holdsRef.current.clear();
    syncHoldState();
  }, [syncHoldState]);

  const withLoading = useCallback(
    async (asyncFn, text = "Đang tải...") => {
      const release = acquireHold({ text, kind: "action" });
      try {
        return await asyncFn();
      } finally {
        release();
      }
    },
    [acquireHold]
  );

  // Orchestrate smooth showing and hysteresis-protected hiding of the single overlay
  const isActive = bootPending || holdCount > 0;

  useEffect(() => {
    if (releaseTimerRef.current) {
      window.clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = null;
    }
    if (cancelPaintRef.current) {
      cancelPaintRef.current();
      cancelPaintRef.current = null;
    }

    if (isActive) {
      if (!overlayVisibleRef.current) {
        visibleSinceRef.current = nowMs();
        overlayVisibleRef.current = true;
        setOverlayVisible(true);
      }
      return undefined;
    }

    if (!overlayVisibleRef.current) {
      return undefined;
    }

    const hysteresis = isWorkspaceRef.current
      ? WORKSPACE_RELEASE_HYSTERESIS_MS
      : PUBLIC_RELEASE_HYSTERESIS_MS;
    const elapsed = nowMs() - visibleSinceRef.current;
    const minWait = Math.max(hysteresis, requiredMinMsRef.current - elapsed);

    releaseTimerRef.current = window.setTimeout(() => {
      releaseTimerRef.current = null;
      cancelPaintRef.current = waitTwoPaintFrames(() => {
        cancelPaintRef.current = null;
        overlayVisibleRef.current = false;
        setOverlayVisible(false);
        requiredMinMsRef.current = 0;
        setHasCompletedBoot(true);
      });
    }, minWait);

    return () => {
      if (releaseTimerRef.current) {
        window.clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = null;
      }
      if (cancelPaintRef.current) {
        cancelPaintRef.current();
        cancelPaintRef.current = null;
      }
    };
  }, [isActive]);

  // Assign singleton methods
  globalShowLoading = showLoading;
  globalHideLoading = hideLoading;
  globalRegisterBootTask = registerBootTask;

  const value = useMemo(
    () => ({
      isLoading: overlayVisible,
      isBooting: !hasCompletedBoot && overlayVisible,
      isWorkspace,
      loadingText,
      showLoading,
      hideLoading,
      resetLoading,
      withLoading,
      acquireHold,
      registerBootTask,
      setSlowFooter,
    }),
    [
      overlayVisible,
      hasCompletedBoot,
      isWorkspace,
      loadingText,
      showLoading,
      hideLoading,
      resetLoading,
      withLoading,
      acquireHold,
      registerBootTask,
    ]
  );

  const overlayState = useMemo(
    () => ({ visible: overlayVisible, isWorkspace }),
    [overlayVisible, isWorkspace]
  );

  return (
    <LoadingContext.Provider value={value}>
      <LoadingOverlayStateContext.Provider value={overlayState}>
        {children}
      </LoadingOverlayStateContext.Provider>
      <Loading
        loading={overlayVisible}
        text={loadingText}
        fullScreen={true}
        variant={isWorkspace ? "simple" : "lottie"}
        backdropVariant={hasCompletedBoot ? "frosted" : "boot"}
        animateInitial={hasCompletedBoot}
        footer={slowFooter}
      />
    </LoadingContext.Provider>
  );
};

export const useLoading = () => {
  const context = useContext(LoadingContext);
  if (!context) {
    throw new Error("useLoading must be used within a LoadingProvider");
  }
  return context;
};

/**
 * Convenience hook for pages/guards to hold the single unified loading overlay
 * while an async condition is active (merges seamlessly with boot & Suspense).
 */
export const useLoadingHold = (active, text = "", options = {}) => {
  const context = useContext(LoadingContext);
  const acquireHold = context?.acquireHold;
  const kind = options.kind || "route";
  const minMs = options.minMs;

  useEffect(() => {
    if (!active || !acquireHold) return undefined;
    const release = acquireHold({ text, kind, minMs });
    return () => release();
  }, [active, text, kind, minMs, acquireHold]);
};

export default LoadingContext;
