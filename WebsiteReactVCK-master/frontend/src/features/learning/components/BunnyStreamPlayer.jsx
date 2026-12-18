import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { requestVideoPlaybackToken, updateVideoWatchProgress } from "../../api/lmsClient";
import { formatTimeMMSS } from "../utils/videoTime";

const REQUIRED_WATCH_PERCENT = 50;

export default function BunnyStreamPlayer({
  video,
  videos = [],
  unitId,
  unitTitle = "",
  courseId = null,
  liveClassId = null,
  videoCourseProfileId = null,
  initialProgress = {},
  userEmail = "",
  prevUnit = null,
  nextUnit = null,
  seekRequest = null,
  refreshTrigger = 0,
  showBuiltInFooter = true,
  onSelectUnit,
  onProgressChange,
  onDurationDetected,
  onQuickNoteAtTime,
  onPlayerStateChange,
}) {
  const videoRef = useRef(null);
  const iframeRef = useRef(null);
  const hlsRef = useRef(null);
  const watchedDeltaRef = useRef(0);
  const baseWatchedSecondsRef = useRef(Number(initialProgress?.watchedSeconds || 0));
  const lastPlaybackTimeRef = useRef(Number(initialProgress?.lastPositionSeconds || 0));
  const lastWallTimeRef = useRef(0);
  const isSeekingRef = useRef(false);
  const isPlayingRef = useRef(false);
  const heartbeatBusyRef = useRef(false);
  const detectedDurationRef = useRef(0);
  const initialProgressRef = useRef(initialProgress || {});
  const lastFetchedAssetIdRef = useRef(null);
  const prevRefreshTriggerRef = useRef(refreshTrigger);

  const partList = useMemo(() => (videos.length > 0 ? videos : video ? [video] : []), [video, videos]);
  const [selectedPartIndex, setSelectedPartIndex] = useState(0);
  const activeVideo = partList[selectedPartIndex] || null;
  const activeVideoProgressRef = useRef(activeVideo?.watchProgress || {});
  const assetId = activeVideo?.assetId || activeVideo?.id || null;
  const rawStatus = activeVideo?.playbackStatus || "none";
  const isPublished = activeVideo?.isPublished !== false;

  const [signedData, setSignedData] = useState(null);
  const [tokenLoading, setTokenLoading] = useState(false);
  const [tokenError, setTokenError] = useState(null);
  const [playbackMode, setPlaybackMode] = useState("resolving"); // "resolving" | "hls" | "embed"
  const [detectedDuration, setDetectedDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(Number(initialProgress?.lastPositionSeconds || 0));
  const [watchedSeconds, setWatchedSeconds] = useState(Number(initialProgress?.watchedSeconds || 0));
  const [completionPercent, setCompletionPercent] = useState(Number(initialProgress?.completionPercent || 0));
  const [unitDurationSeconds, setUnitDurationSeconds] = useState(Number(initialProgress?.durationSeconds || 0));
  const [partCompletionPercent, setPartCompletionPercent] = useState(Number(activeVideo?.watchProgress?.completionPercent || 0));
  const [isCompleted, setIsCompleted] = useState(
    Boolean(initialProgress?.isVideoCompleted ?? initialProgress?.isCompleted),
  );
  const [saveStatus, setSaveStatus] = useState("saved");

  // Parent progress updates must not recreate the current playback session.
  initialProgressRef.current = initialProgress || {};
  activeVideoProgressRef.current = activeVideo?.watchProgress || {};

  const durationSeconds = useMemo(() => (
    Math.max(
      0,
      Number(detectedDuration || signedData?.durationSeconds || activeVideo?.durationSeconds || 0),
    )
  ), [activeVideo?.durationSeconds, detectedDuration, signedData?.durationSeconds]);

  const reportDurationIfValid = useCallback((rawDuration) => {
    const clean = Math.round(Number(rawDuration || 0));
    if (clean <= 0 || !Number.isFinite(clean) || detectedDurationRef.current === clean) return;
    detectedDurationRef.current = clean;
    setDetectedDuration(clean);
    onDurationDetected?.(unitId, clean);
  }, [onDurationDetected, unitId]);

  const fetchSignedToken = useCallback(async () => {
    if (!assetId || rawStatus !== "ready" || !isPublished) {
      setSignedData(null);
      setTokenError(null);
      return;
    }

    setTokenLoading(true);
    setTokenError(null);
    try {
      const response = await requestVideoPlaybackToken(assetId, { unitId, courseId, liveClassId, videoCourseProfileId });
      if (!response?.success || !response.data?.embedUrl) {
        throw new Error("Máy chủ không trả về URL phát video hợp lệ");
      }

      const isSameAssetRefresh = lastFetchedAssetIdRef.current !== null && lastFetchedAssetIdRef.current === assetId;
      lastFetchedAssetIdRef.current = assetId;

      setSignedData(response.data);
      if (Number(response.data?.durationSeconds || 0) > 0) {
        reportDurationIfValid(response.data.durationSeconds);
      }

      const partProgress = response.data.watchProgress || activeVideoProgressRef.current || {};
      const unitProgress = response.data.unitProgress || initialProgressRef.current || {};
      const initPos = Number(partProgress?.lastPositionSeconds || 0);
      const livePos = Number(videoRef.current?.currentTime || lastPlaybackTimeRef.current || 0);
      const effectivePos = isSameAssetRefresh ? Math.max(initPos, livePos) : initPos;
      const initPartWatched = Number(partProgress?.watchedSeconds || 0);
      const initPartPercent = Number(partProgress?.completionPercent || 0);
      const initUnitWatched = Number(unitProgress?.watchedSeconds || 0);
      const initUnitPercent = Number(unitProgress?.completionPercent || 0);
      const initDone = Boolean(unitProgress?.isCompleted ?? unitProgress?.isVideoCompleted);

      setCurrentTime(effectivePos);
      setWatchedSeconds(initUnitWatched);
      setCompletionPercent(initUnitPercent);
      setUnitDurationSeconds(Number(unitProgress?.durationSeconds || initialProgressRef.current?.durationSeconds || 0));
      setPartCompletionPercent(initPartPercent);
      setIsCompleted(initDone);
      baseWatchedSecondsRef.current = Math.max(baseWatchedSecondsRef.current, initPartWatched);
      if (!isSameAssetRefresh) {
        baseWatchedSecondsRef.current = initPartWatched;
        watchedDeltaRef.current = 0;
      }
      lastPlaybackTimeRef.current = effectivePos;
      lastWallTimeRef.current = performance.now();
    } catch (error) {
      setSignedData(null);
      setTokenError({
        errorCode: error?.errorCode || "PLAYBACK_BLOCKED",
        message: error?.message || "Không thể cấp quyền phát video.",
      });
    } finally {
      setTokenLoading(false);
    }
  }, [assetId, courseId, isPublished, liveClassId, rawStatus, reportDurationIfValid, unitId, videoCourseProfileId]);

  useEffect(() => {
    setSelectedPartIndex(0);
    lastFetchedAssetIdRef.current = null;
    const unitProgress = initialProgressRef.current || {};
    setWatchedSeconds(Number(unitProgress.watchedSeconds || 0));
    setCompletionPercent(Number(unitProgress.completionPercent || 0));
    setUnitDurationSeconds(Number(unitProgress.durationSeconds || 0));
    setIsCompleted(Boolean(unitProgress.isVideoCompleted ?? unitProgress.isCompleted));
    setSaveStatus("saved");
  }, [unitId]);

  useEffect(() => {
    const partProgress = activeVideoProgressRef.current || {};
    const unitProgress = initialProgressRef.current || {};
    const initPartWatched = Number(partProgress.watchedSeconds || 0);
    const initPos = Number(partProgress.lastPositionSeconds || unitProgress.lastPositionSeconds || 0);

    setDetectedDuration(0);
    detectedDurationRef.current = 0;
    watchedDeltaRef.current = 0;
    baseWatchedSecondsRef.current = initPartWatched;
    lastPlaybackTimeRef.current = initPos;
    lastWallTimeRef.current = performance.now();
    setCurrentTime(initPos);
    setPartCompletionPercent(Number(partProgress.completionPercent || 0));
  }, [assetId]);

  useEffect(() => {
    fetchSignedToken();
  }, [fetchSignedToken]);

  useEffect(() => {
    if (refreshTrigger > 0 && refreshTrigger !== prevRefreshTriggerRef.current) {
      prevRefreshTriggerRef.current = refreshTrigger;
      fetchSignedToken();
    }
  }, [fetchSignedToken, refreshTrigger]);

  useEffect(() => {
    if (!signedData?.expiresAt) return undefined;
    const refreshIn = Math.max(30_000, new Date(signedData.expiresAt).getTime() - Date.now() - 60_000);
    const timeout = window.setTimeout(fetchSignedToken, refreshIn);
    return () => window.clearTimeout(timeout);
  }, [fetchSignedToken, signedData?.expiresAt]);

  // Report live player state to parent workspace (UnitControlBar)
  useEffect(() => {
    onPlayerStateChange?.({
      currentTime,
      watchedSeconds,
      unitDurationSeconds,
      completionPercent,
      partCompletionPercent,
      selectedPartIndex,
      partCount: partList.length,
      isCompleted,
      saveStatus,
      tokenLoading,
      hasError: Boolean(tokenError),
    });
  }, [
    completionPercent,
    currentTime,
    isCompleted,
    onPlayerStateChange,
    partCompletionPercent,
    partList.length,
    saveStatus,
    selectedPartIndex,
    tokenError,
    tokenLoading,
    unitDurationSeconds,
    watchedSeconds,
  ]);

  // Resolve playback mode cleanly: "resolving" -> "hls" or "embed" (eliminates iframe double-load flash)
  useEffect(() => {
    let cancelled = false;
    let resolved = false;
    const player = videoRef.current;

    hlsRef.current?.destroy?.();
    hlsRef.current = null;

    if (!signedData) {
      setPlaybackMode("resolving");
      return undefined;
    }

    if (!player || !signedData.hlsUrl) {
      setPlaybackMode("embed");
      return undefined;
    }

    setPlaybackMode("resolving");

    const fallbackToEmbed = () => {
      if (cancelled || resolved) return;
      resolved = true;
      hlsRef.current?.destroy?.();
      hlsRef.current = null;
      if (player) {
        player.pause();
        player.removeAttribute("src");
        player.load();
      }
      setPlaybackMode("embed");
    };

    const resolveTimeout = window.setTimeout(() => {
      if (!cancelled && !resolved && signedData.embedUrl) {
        fallbackToEmbed();
      }
    }, 8_000);

    const startAt = Math.max(
      Number(signedData.watchProgress?.lastPositionSeconds || 0),
      Number(lastPlaybackTimeRef.current || initialProgressRef.current?.lastPositionSeconds || 0),
    );

    const applyStart = () => {
      if (Number.isFinite(player.duration) && player.duration > 0) {
        reportDurationIfValid(player.duration);
        if (startAt > 0) {
          player.currentTime = Math.min(startAt, Math.max(0, player.duration - 1));
          lastPlaybackTimeRef.current = player.currentTime;
          setCurrentTime(player.currentTime);
        }
        if (isPlayingRef.current) player.play().catch(() => {});
      }
    };

    if (player.canPlayType("application/vnd.apple.mpegurl")) {
      player.src = signedData.hlsUrl;
      const handleNativeReady = () => {
        if (cancelled || resolved) return;
        resolved = true;
        window.clearTimeout(resolveTimeout);
        applyStart();
        setPlaybackMode("hls");
      };
      player.addEventListener("loadedmetadata", handleNativeReady, { once: true });
      player.addEventListener("error", fallbackToEmbed, { once: true });
      return () => {
        cancelled = true;
        window.clearTimeout(resolveTimeout);
        player.removeEventListener("loadedmetadata", handleNativeReady);
        player.removeEventListener("error", fallbackToEmbed);
      };
    }

    import("hls.js")
      .then(({ default: Hls }) => {
        if (cancelled || resolved) return;
        if (!Hls.isSupported()) {
          fallbackToEmbed();
          return;
        }
        const instance = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          capLevelToPlayerSize: true,
          backBufferLength: 60,
          maxBufferLength: 45,
        });
        let networkRecoveryAttempts = 0;
        let mediaRecoveryAttempts = 0;
        hlsRef.current = instance;
        instance.loadSource(signedData.hlsUrl);
        instance.attachMedia(player);
        instance.on(Hls.Events.MANIFEST_PARSED, () => {
          if (cancelled || resolved) return;
          resolved = true;
          window.clearTimeout(resolveTimeout);
          applyStart();
          setPlaybackMode("hls");
        });
        instance.on(Hls.Events.ERROR, (_event, data) => {
          if (!data?.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveryAttempts < 2) {
            networkRecoveryAttempts += 1;
            instance.startLoad();
            return;
          }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveryAttempts < 2) {
            mediaRecoveryAttempts += 1;
            instance.recoverMediaError();
            return;
          }
          fallbackToEmbed();
        });
      })
      .catch(() => {
        fallbackToEmbed();
      });

    return () => {
      cancelled = true;
      window.clearTimeout(resolveTimeout);
      hlsRef.current?.destroy?.();
      hlsRef.current = null;
    };
  }, [reportDurationIfValid, signedData]);

  const flushProgress = useCallback(async ({ keepalive = false } = {}) => {
    if (!assetId || heartbeatBusyRef.current) return;
    const player = videoRef.current;
    const position = playbackMode === "hls"
      ? Number(player?.currentTime || lastPlaybackTimeRef.current || 0)
      : Number(lastPlaybackTimeRef.current || 0);
    const resolvedDuration = Math.round(Number(player?.duration || durationSeconds || 0));
    const delta = Math.max(0, Math.floor(watchedDeltaRef.current));
    if (delta === 0 && position === 0) return;

    heartbeatBusyRef.current = true;
    watchedDeltaRef.current = Math.max(0, watchedDeltaRef.current - delta);
    setSaveStatus("saving");
    try {
      const response = await updateVideoWatchProgress(assetId, {
        videoCourseProfileId,
        unitId,
        currentTimeSeconds: Math.round(position),
        watchedDeltaSeconds: delta,
        durationSeconds: resolvedDuration,
      }, { keepalive });
      if (response?.success && response.data) {
        const progress = response.data;
        const unitProgress = progress.unitProgress || progress;
        const serverPartWatched = Number(progress.watchedSeconds || 0);
        const serverPartPercent = Number(progress.completionPercent || 0);
        const serverWatched = Number(unitProgress.watchedSeconds || serverPartWatched);
        const serverPercent = Number(unitProgress.completionPercent || 0);
        const serverDone = Boolean(unitProgress.isCompleted);

        baseWatchedSecondsRef.current = serverPartWatched;
        setWatchedSeconds(Math.round(serverWatched));
        setCompletionPercent(serverPercent);
        setUnitDurationSeconds(Number(unitProgress.durationSeconds || 0));
        setPartCompletionPercent(serverPartPercent);
        setIsCompleted(serverDone);
        setSaveStatus("saved");

        if (Number(progress.durationSeconds || resolvedDuration) > 0) {
          reportDurationIfValid(progress.durationSeconds || resolvedDuration);
        }

        onProgressChange?.({
          unitId,
          currentTimeSeconds: Number(progress.lastPositionSeconds || position),
          watchedSeconds: serverWatched,
          durationSeconds: Number(unitProgress.durationSeconds || progress.durationSeconds || resolvedDuration || 0),
          completionPercent: serverPercent,
          isCompleted: serverDone,
        });
      }
    } catch (error) {
      watchedDeltaRef.current += delta;
      setSaveStatus("error");
      if (error?.status === 401 || error?.status === 403) {
        videoRef.current?.pause?.();
        setTokenError({
          errorCode: error?.errorCode || "PLAYBACK_BLOCKED",
          message: error?.message || "Quyền phát video đã hết hiệu lực.",
        });
      }
    } finally {
      heartbeatBusyRef.current = false;
    }
  }, [assetId, durationSeconds, onProgressChange, playbackMode, reportDurationIfValid, unitId, videoCourseProfileId]);

  useEffect(() => {
    const interval = window.setInterval(flushProgress, 8_000);
    return () => {
      window.clearInterval(interval);
      if (watchedDeltaRef.current >= 1) flushProgress();
    };
  }, [flushProgress]);

  useEffect(() => {
    const flushBeforeLeaving = () => {
      if (watchedDeltaRef.current >= 1) flushProgress({ keepalive: true });
    };
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flushBeforeLeaving();
    };
    window.addEventListener("pagehide", flushBeforeLeaving);
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      window.removeEventListener("pagehide", flushBeforeLeaving);
      document.removeEventListener("visibilitychange", flushWhenHidden);
    };
  }, [flushProgress]);

  // Timestamp seek support for BOTH native <video> HLS AND Bunny Stream <iframe> fallback
  useEffect(() => {
    if (!seekRequest || typeof seekRequest.seconds !== "number") return undefined;

    const player = videoRef.current;
    const maxDuration = playbackMode === "hls"
      ? Number(player?.duration || durationSeconds || 0)
      : Number(durationSeconds || 0);
    const rawTarget = Math.max(0, Number(seekRequest.seconds));
    const nextTarget = maxDuration > 0 ? Math.min(rawTarget, maxDuration) : rawTarget;

    isSeekingRef.current = true;
    lastPlaybackTimeRef.current = nextTarget;
    lastWallTimeRef.current = performance.now();
    setCurrentTime(nextTarget);

    if (playbackMode === "hls" && player) {
      if (Math.abs(Number(player.currentTime || 0) - nextTarget) < 0.05) {
        isSeekingRef.current = false;
      } else {
        player.currentTime = nextTarget;
      }
      player.play().catch(() => {});
      return undefined;
    }

    if (playbackMode === "embed" && signedData?.embedUrl) {
      try {
        const iframeOrigin = new URL(signedData.embedUrl).origin;
        const win = iframeRef.current?.contentWindow;
        if (win) {
          win.postMessage(
            JSON.stringify({ context: "player.js", method: "setCurrentTime", value: nextTarget }),
            iframeOrigin,
          );
          win.postMessage(
            JSON.stringify({ context: "player.js", method: "play" }),
            iframeOrigin,
          );
        }
      } catch {
        // Ignore malformed embedUrl
      }
      const clearSeekTimer = window.setTimeout(() => {
        isSeekingRef.current = false;
      }, 1200);
      return () => window.clearTimeout(clearSeekTimer);
    }

    isSeekingRef.current = false;
    return undefined;
  }, [durationSeconds, playbackMode, seekRequest, signedData?.embedUrl]);

  // Verified anti-seek continuous playback tracker (works for both <video> and Bunny Stream Player.js <iframe>)
  const recordContinuousPlayback = useCallback((nextPositionSeconds, mediaDurationSeconds = 0, playbackRate = 1) => {
    const next = Math.max(0, Number(nextPositionSeconds || 0));
    const now = performance.now();
    const mediaDelta = next - lastPlaybackTimeRef.current;
    const wallDelta = lastWallTimeRef.current > 0 ? (now - lastWallTimeRef.current) / 1000 : 0;

    const effectiveDuration = Math.max(0, Number(mediaDurationSeconds || durationSeconds || 0));
    if (effectiveDuration > 0) {
      reportDurationIfValid(effectiveDuration);
    }

    if (!isSeekingRef.current && mediaDelta > 0 && mediaDelta <= 2.5) {
      const safeRate = Math.min(Math.max(Number(playbackRate) || 1, 0.5), 2);
      const maxWallCredit = wallDelta > 0 ? Math.min(2.5, wallDelta * safeRate * 1.25 + 0.15) : mediaDelta;
      const creditedDelta = Math.max(0, Math.min(mediaDelta, maxWallCredit));
      watchedDeltaRef.current += creditedDelta;

      const optimisticWatched = effectiveDuration > 0
        ? Math.min(effectiveDuration, baseWatchedSecondsRef.current + watchedDeltaRef.current)
        : baseWatchedSecondsRef.current + watchedDeltaRef.current;

      const optimisticPartPercent = effectiveDuration > 0
        ? Math.min(100, Number(((optimisticWatched / effectiveDuration) * 100).toFixed(2)))
        : null;

      if (optimisticPartPercent !== null) {
        setPartCompletionPercent((prev) => Math.max(prev, optimisticPartPercent));
      }
      setSaveStatus("pending");
    }

    lastPlaybackTimeRef.current = next;
    lastWallTimeRef.current = now;
    setCurrentTime(next);
  }, [durationSeconds, reportDurationIfValid]);

  const handleTimeUpdate = () => {
    const player = videoRef.current;
    if (!player) return;
    if (player.seeking || player.paused) {
      lastPlaybackTimeRef.current = Number(player.currentTime || 0);
      lastWallTimeRef.current = performance.now();
      setCurrentTime(Number(player.currentTime || 0));
      return;
    }
    recordContinuousPlayback(player.currentTime, player.duration, player.playbackRate || 1);
  };

  const handleLoadedMetadata = () => {
    const player = videoRef.current;
    if (!player) return;
    if (Number.isFinite(player.duration) && player.duration > 0) {
      reportDurationIfValid(player.duration);
    }
  };

  const handleSeeking = () => {
    isSeekingRef.current = true;
    const player = videoRef.current;
    if (player) {
      lastPlaybackTimeRef.current = Number(player.currentTime || 0);
      lastWallTimeRef.current = performance.now();
      setCurrentTime(Number(player.currentTime || 0));
    }
  };

  const handleSeeked = () => {
    const player = videoRef.current;
    if (player) {
      lastPlaybackTimeRef.current = Number(player.currentTime || 0);
      lastWallTimeRef.current = performance.now();
      setCurrentTime(Number(player.currentTime || 0));
    }
    isSeekingRef.current = false;
  };

  // Listen to Bunny Stream <iframe> Player.js postMessage events ONLY when in embed mode
  useEffect(() => {
    if (playbackMode !== "embed" || !signedData?.embedUrl) return undefined;
    let iframeOrigin = "";
    try {
      iframeOrigin = new URL(signedData.embedUrl).origin;
    } catch {
      return undefined;
    }

    const subscribeIframeEvents = () => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      ["ready", "timeupdate", "play", "pause", "ended", "seeking", "seeked"].forEach((evt) => {
        win.postMessage(JSON.stringify({ context: "player.js", method: "addEventListener", value: evt }), iframeOrigin);
      });
      win.postMessage(JSON.stringify({ context: "player.js", method: "getDuration" }), iframeOrigin);
    };

    const handleMessage = (event) => {
      if (event.source !== iframeRef.current?.contentWindow || event.origin !== iframeOrigin) return;
      if (!event?.data) return;
      let payload = event.data;
      if (typeof payload === "string") {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      if (!payload || (payload.context && payload.context !== "player.js")) return;

      const evtName = payload.event || payload.method;
      const val = payload.value;

      if (evtName === "ready") {
        subscribeIframeEvents();
        const resumeAt = Number(lastPlaybackTimeRef.current || 0);
        if (resumeAt > 0) {
          iframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ context: "player.js", method: "setCurrentTime", value: resumeAt }),
            iframeOrigin,
          );
        }
        if (isPlayingRef.current) {
          iframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ context: "player.js", method: "play" }),
            iframeOrigin,
          );
        }
        if (val && typeof val === "object" && Number(val.duration) > 0) {
          reportDurationIfValid(val.duration);
        }
      } else if (evtName === "getDuration" && Number(val) > 0) {
        reportDurationIfValid(val);
      } else if (evtName === "seeking") {
        isSeekingRef.current = true;
        if (val && typeof val === "object" && Number.isFinite(Number(val.seconds ?? val.currentTime))) {
          const sec = Number(val.seconds ?? val.currentTime);
          lastPlaybackTimeRef.current = sec;
          lastWallTimeRef.current = performance.now();
          setCurrentTime(sec);
        }
      } else if (evtName === "seeked") {
        if (val && typeof val === "object" && Number.isFinite(Number(val.seconds ?? val.currentTime))) {
          const sec = Number(val.seconds ?? val.currentTime);
          lastPlaybackTimeRef.current = sec;
          lastWallTimeRef.current = performance.now();
          setCurrentTime(sec);
        }
        isSeekingRef.current = false;
      } else if (evtName === "timeupdate" && val && typeof val === "object") {
        const sec = Number(val.seconds ?? val.currentTime ?? 0);
        const dur = Number(val.duration ?? durationSeconds ?? 0);
        recordContinuousPlayback(sec, dur, 1);
      } else if (evtName === "play") {
        isPlayingRef.current = true;
      } else if (evtName === "pause" || evtName === "ended") {
        isPlayingRef.current = false;
        flushProgress();
      }
    };

    window.addEventListener("message", handleMessage);
    const timer = window.setTimeout(subscribeIframeEvents, 1200);
    return () => {
      window.removeEventListener("message", handleMessage);
      window.clearTimeout(timer);
    };
  }, [durationSeconds, flushProgress, playbackMode, recordContinuousPlayback, reportDurationIfValid, signedData?.embedUrl]);

  const statusPanel = (icon, title, message, action = null) => (
    <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-6 text-center text-white">
      {icon}
      <h3 className="text-base font-bold sm:text-lg">{title}</h3>
      <p className="max-w-lg text-xs leading-relaxed text-slate-400">{message}</p>
      {action}
    </div>
  );

  if (!activeVideo) {
    return statusPanel(
      <Play className="h-9 w-9 text-slate-500" />,
      "Chưa có video bài giảng",
      "Bạn vẫn có thể xem lý thuyết, tài liệu và bài tập của buổi học này.",
    );
  }
  if (rawStatus === "uploading") {
    return statusPanel(
      <UploadCloud className="h-9 w-9 text-sky-400" />,
      "Video đang được tải lên",
      "Bài giảng đang được chuẩn bị, bạn vui lòng quay lại sau nhé.",
    );
  }
  if (["created", "processing"].includes(rawStatus)) {
    return statusPanel(
      <Loader2 className="h-9 w-9 animate-spin text-blue-400" />,
      "Video đang được xử lý",
      "Video sẽ tự động sẵn sàng sau khi quá trình chuẩn bị hoàn tất.",
    );
  }
  if (rawStatus === "failed") {
    return statusPanel(
      <AlertTriangle className="h-9 w-9 text-red-400" />,
      "Không thể xử lý video",
      activeVideo.processingError || "Quản trị viên cần thay thế hoặc tải lại video này.",
    );
  }
  if (!isPublished) {
    return statusPanel(
      <Lock className="h-9 w-9 text-amber-400" />,
      "Video chưa được phát hành",
      "Quản trị viên chưa mở video này cho học viên.",
    );
  }
  if (tokenLoading && !signedData) {
    return statusPanel(
      <Loader2 className="h-9 w-9 animate-spin text-blue-400" />,
      "Đang chuẩn bị bài giảng",
      "Hệ thống đang kiểm tra quyền xem và thiết bị của bạn.",
    );
  }
  if (tokenError) {
    return statusPanel(
      <Lock className="h-9 w-9 text-red-400" />,
      "Chưa thể mở video",
      tokenError.message,
      <button
        type="button"
        onClick={fetchSignedToken}
        disabled={tokenLoading}
        className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-600 disabled:opacity-50"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${tokenLoading ? "animate-spin" : ""}`} />
        <span>Thử lại</span>
      </button>,
    );
  }

  const clampedPercent = Math.min(100, Math.max(0, Math.round(completionPercent)));
  const requiredSeconds = unitDurationSeconds > 0 ? Math.ceil(unitDurationSeconds * (REQUIRED_WATCH_PERCENT / 100)) : 0;

  return (
    <div className="space-y-2.5">
      {partList.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-0.5 no-scrollbar">
          {partList.map((part, index) => (
            <button
              key={part.id || index}
              type="button"
              onClick={() => setSelectedPartIndex(index)}
              className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                selectedPartIndex === index
                  ? "border-blue-700 bg-blue-700 text-white shadow-sm dark:border-blue-500 dark:bg-blue-600"
                  : "border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-500/40"
              }`}
            >
              {part.title || `Phần ${index + 1}`}
            </button>
          ))}
        </div>
      )}

      <div className="relative aspect-video overflow-hidden rounded-2xl border border-slate-800 bg-black shadow-lg">
        <video
          ref={videoRef}
          controls
          playsInline
          preload="metadata"
          className={`h-full w-full ${playbackMode === "hls" ? "block" : "hidden"}`}
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          onSeeking={handleSeeking}
          onSeeked={handleSeeked}
          onPlay={() => {
            isPlayingRef.current = true;
            lastWallTimeRef.current = performance.now();
          }}
          onPause={() => {
            isPlayingRef.current = false;
            flushProgress();
          }}
          onEnded={() => {
            isPlayingRef.current = false;
            flushProgress();
          }}
        />

        {playbackMode === "resolving" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-950 text-white">
            <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
            <p className="text-xs font-medium text-slate-300">Đang tối ưu luồng phát video...</p>
          </div>
        )}

        {playbackMode === "embed" && signedData?.embedUrl && (
          <iframe
            ref={iframeRef}
            src={signedData.embedUrl}
            title={unitTitle || "Video bài giảng"}
            className="h-full w-full border-0"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        )}

        <div className="pointer-events-none absolute right-3 top-3 rounded bg-black/40 px-2 py-0.5 font-mono text-[10px] text-white/45">
          {signedData?.watermark?.email || userEmail}
        </div>
      </div>

      {/* Optional built-in footer (default true for backwards compatibility; disabled in VideoCourseWorkspacePage) */}
      {showBuiltInFooter && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 text-xs shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:px-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                  isCompleted
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400"
                }`}
              >
                {isCompleted ? <CheckCircle2 className="h-5 w-5" /> : <Clock className="h-5 w-5" />}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    Tiến độ xem bài: {clampedPercent}%
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      isCompleted
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
                    }`}
                  >
                    <ShieldCheck className="h-3 w-3" />
                    {isCompleted ? "Đã sẵn sàng học bài tiếp" : `Mục tiêu ${REQUIRED_WATCH_PERCENT}%`}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Đã ghi nhận:{" "}
                  <strong className="font-semibold text-slate-700 dark:text-slate-200">
                    {formatTimeMMSS(watchedSeconds)}
                  </strong>
                  {unitDurationSeconds > 0 && (
                    <>
                      {" / "}
                      <strong className="font-semibold text-slate-700 dark:text-slate-200">
                        {formatTimeMMSS(unitDurationSeconds)}
                      </strong>{" "}
                      (Mục tiêu: {formatTimeMMSS(requiredSeconds)})
                    </>
                  )}
                  {" · "}Vị trí phát: {formatTimeMMSS(currentTime)}
                </p>
                <p className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                  {partList.length > 1 && `Phần ${selectedPartIndex + 1}/${partList.length}: ${Math.round(partCompletionPercent)}% · `}
                  {saveStatus === "saving" && "Đang lưu tiến độ..."}
                  {saveStatus === "pending" && "Tiến độ mới sẽ được lưu tự động"}
                  {saveStatus === "error" && "Chưa lưu được, hệ thống sẽ thử lại"}
                  {saveStatus === "saved" && "Tiến độ đã được lưu"}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onQuickNoteAtTime && (
                <button
                  type="button"
                  onClick={() => onQuickNoteAtTime(Math.floor(videoRef.current?.currentTime || currentTime || 0))}
                  className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300"
                >
                  + Ghi chú tại {formatTimeMMSS(currentTime)}
                </button>
              )}
              <button
                type="button"
                disabled={!prevUnit}
                onClick={() => prevUnit && onSelectUnit?.(prevUnit)}
                title={prevUnit ? `Buổi trước: ${prevUnit.title}` : "Không có buổi trước"}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-600 transition hover:border-blue-300 disabled:opacity-30 dark:border-slate-700 dark:text-slate-300"
              >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden sm:inline">Bài trước</span>
              </button>
              <button
                type="button"
                disabled={!nextUnit}
                onClick={() => nextUnit && onSelectUnit?.(nextUnit)}
                title={
                  nextUnit
                    ? nextUnit.isLocked
                      ? nextUnit.lockReason || `Xem khoảng ${REQUIRED_WATCH_PERCENT}% video và hoàn thành bài trắc nghiệm để tiếp tục nhé`
                      : `Buổi tiếp theo: ${nextUnit.title}`
                    : "Đã ở buổi cuối"
                }
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-semibold transition disabled:opacity-30 ${
                  nextUnit?.isLocked
                    ? "border-slate-300 bg-slate-100 text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400"
                    : "border-slate-200 text-slate-700 hover:border-blue-300 dark:border-slate-700 dark:text-slate-200"
                }`}
              >
                {nextUnit?.isLocked && <Lock className="h-3.5 w-3.5 text-amber-500" />}
                <span className="hidden sm:inline">Bài tiếp</span>
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={fetchSignedToken}
                className="rounded-xl border border-slate-200 p-1.5 text-slate-500 transition hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:text-slate-400"
                title="Làm mới quyền phát"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-3.5 space-y-1.5">
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isCompleted ? "bg-emerald-500" : "bg-blue-600 dark:bg-blue-500"
                }`}
                style={{ width: `${clampedPercent}%` }}
              />
              <div
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-amber-500"
                style={{ left: `${REQUIRED_WATCH_PERCENT}%` }}
                title={`Mục tiêu ${REQUIRED_WATCH_PERCENT}% để tiếp tục bài tiếp theo`}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] font-medium text-slate-400 dark:text-slate-500">
              <span>0%</span>
              <span className="mx-2 truncate text-center text-slate-500 dark:text-slate-400">
                Tiến độ tự động lưu để bạn học thuận tiện
              </span>
              <span>100%</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
