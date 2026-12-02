import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Columns,
  Loader2,
  Maximize2,
  RefreshCw,
  Rows,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const formatBytes = (bytes) => {
  const num = Number(bytes || 0);
  if (!num) return "";
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(0)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
};

// Lightweight serialized render queue so PDF.js renders 1 page at a time
// instead of flooding the main thread and lagging scroll frames.
function createRenderQueue() {
  let chain = Promise.resolve();
  return (fn) => {
    const next = chain.then(() => new Promise((resolve) => {
      requestAnimationFrame(() => {
        Promise.resolve().then(fn).finally(resolve);
      });
    }));
    chain = next.catch(() => {});
    return next;
  };
}

const PdfPageCanvas = memo(function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  targetWidth,
  defaultAspectRatio,
  isNearViewport,
  maxDpr,
  enqueueRender,
  protectViewOnly,
  registerHolder,
}) {
  const holderRef = useRef(null);
  const canvasRef = useRef(null);
  const renderTaskRef = useRef(null);
  const renderedKeyRef = useRef("");
  const [rendered, setRendered] = useState(false);
  const [aspectRatio, setAspectRatio] = useState(defaultAspectRatio);

  useEffect(() => {
    setAspectRatio(defaultAspectRatio);
  }, [defaultAspectRatio]);

  useEffect(() => {
    registerHolder?.(pageNumber, holderRef.current);
    return () => registerHolder?.(pageNumber, null);
  }, [pageNumber, registerHolder]);

  useEffect(() => {
    if (!isNearViewport || !pdfDoc || !targetWidth || targetWidth < 120) {
      // Release far off-screen canvas memory to keep scroll 60fps
      if (!isNearViewport && canvasRef.current && renderedKeyRef.current) {
        const c = canvasRef.current;
        c.width = 0;
        c.height = 0;
        renderedKeyRef.current = "";
        setRendered(false);
      }
      return undefined;
    }

    const renderKey = `${pageNumber}-${targetWidth}-${maxDpr}`;
    if (renderedKeyRef.current === renderKey) return undefined;

    let cancelled = false;

    enqueueRender(async () => {
      if (cancelled || !pdfDoc) return;
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const ratio = baseViewport.height / Math.max(1, baseViewport.width);
        setAspectRatio((prev) => (Math.abs(prev - ratio) > 0.01 ? ratio : prev));

        const cssScale = targetWidth / Math.max(1, baseViewport.width);
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore cancelled task
          }
          renderTaskRef.current = null;
        }

        const cssW = Math.floor(targetWidth);
        const cssH = Math.floor(targetWidth * ratio);
        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;

        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;

        const task = page.render({ canvasContext: ctx, viewport: renderViewport });
        renderTaskRef.current = task;
        await task.promise;
        if (!cancelled) {
          renderedKeyRef.current = renderKey;
          setRendered(true);
        }
      } catch (err) {
        if (err?.name !== "RenderingCancelledException") {
          console.warn(`PDF page ${pageNumber} render warning:`, err);
        }
      }
    });

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }
    };
  }, [pdfDoc, pageNumber, isNearViewport, targetWidth, maxDpr, enqueueRender]);

  const estimatedHeight = Math.max(160, Math.round(targetWidth * aspectRatio));

  return (
    <div
      ref={holderRef}
      data-page={pageNumber}
      onContextMenu={protectViewOnly ? (e) => e.preventDefault() : undefined}
      className="relative mx-auto flex items-center justify-center overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-black/10"
      style={{
        width: `${Math.floor(targetWidth)}px`,
        height: `${estimatedHeight}px`,
        contain: "layout paint style",
      }}
    >
      <canvas
        ref={canvasRef}
        className={`block max-w-none ${protectViewOnly ? "select-none" : ""}`}
      />
      {!rendered && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-slate-100 text-slate-500 dark:bg-slate-900 dark:text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600 dark:text-blue-400" />
          <span className="font-mono text-[11px] font-bold">Trang {pageNumber}</span>
        </div>
      )}
    </div>
  );
});

export default function PdfCanvasViewer({
  src,
  fileName = "Tài liệu PDF",
  knownSizeBytes = 0,
  protectViewOnly = true,
  inline = false,
  onOpenFullscreen,
}) {
  const scrollRef = useRef(null);
  const pageHoldersRef = useRef(new Map());
  const enqueueRender = useMemo(() => createRenderQueue(), []);

  const [containerWidth, setContainerWidth] = useState(0);
  const [zoom, setZoom] = useState(1); // 1 = fit width
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [defaultAspectRatio, setDefaultAspectRatio] = useState(0.5625);
  const [viewMode, setViewMode] = useState("scroll"); // 'scroll' | 'slide'
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState({ percent: 0, loaded: 0, total: Number(knownSizeBytes || 0) });
  const [errorInfo, setErrorInfo] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);

  const registerHolder = useCallback((pageNum, el) => {
    if (el) pageHoldersRef.current.set(pageNum, el);
    else pageHoldersRef.current.delete(pageNum);
  }, []);

  // Measure viewport width with threshold & debounce so scrollbar toggle never triggers full re-renders
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    let timer = null;
    const measure = () => {
      const padding = window.innerWidth < 640 ? 16 : 36;
      const available = Math.max(240, Math.floor(el.clientWidth - padding));
      setContainerWidth((prev) => (prev === 0 || Math.abs(prev - available) > 24 ? available : prev));
    };
    measure();
    const ro = new ResizeObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(measure, 150);
    });
    ro.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  // Load PDF binary via authenticated same-origin fetch (zero PWA cookie loss, zero R2 CORS)
  useEffect(() => {
    if (!src) return undefined;
    const controller = new AbortController();
    let activePdf = null;
    let cancelled = false;

    const loadPdf = async () => {
      setLoading(true);
      setErrorInfo(null);
      setPdfDoc(null);
      setNumPages(0);
      setCurrentPage(1);
      setProgress({ percent: 5, loaded: 0, total: Number(knownSizeBytes || 0) });

      try {
        const res = await fetch(src, {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });

        const contentType = String(res.headers.get("content-type") || "").toLowerCase();

        if (!res.ok) {
          let serverMsg = "Không thể mở tài liệu PDF này.";
          let errorCode = "";
          if (contentType.includes("application/json")) {
            const payload = await res.json().catch(() => null);
            if (payload?.message) serverMsg = payload.message;
            if (payload?.errorCode) errorCode = payload.errorCode;
          }
          if (res.status === 401) {
            serverMsg = "Phiên đăng nhập đã hết hạn. Vui lòng tải lại trang hoặc đăng nhập lại.";
          }
          const err = new Error(serverMsg);
          err.status = res.status;
          err.code = errorCode;
          throw err;
        }

        if (contentType.includes("text/html") || contentType.includes("application/json")) {
          const payload = contentType.includes("application/json")
            ? await res.json().catch(() => null)
            : null;
          throw new Error(payload?.message || "Phản hồi tài liệu không phải định dạng PDF hợp lệ.");
        }

        const headerTotal = Number(res.headers.get("content-length") || 0);
        const total = headerTotal || Number(knownSizeBytes || 0);

        let bytes;
        if (res.body && typeof res.body.getReader === "function") {
          const reader = res.body.getReader();
          const chunks = [];
          let loaded = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (cancelled) {
              reader.cancel().catch(() => {});
              return;
            }
            chunks.push(value);
            loaded += value.byteLength;
            const percent = total > 0
              ? Math.min(96, Math.max(8, Math.round((loaded / total) * 100)))
              : Math.min(90, 20 + Math.round(loaded / (512 * 1024)) * 10);
            setProgress({ percent, loaded, total });
          }
          const combined = new Uint8Array(loaded);
          let offset = 0;
          for (const chunk of chunks) {
            combined.set(chunk, offset);
            offset += chunk.byteLength;
          }
          bytes = combined;
        } else {
          const buf = await res.arrayBuffer();
          bytes = new Uint8Array(buf);
          setProgress({ percent: 95, loaded: bytes.byteLength, total: total || bytes.byteLength });
        }

        if (cancelled) return;

        const loadingTask = pdfjsLib.getDocument({
          data: bytes,
          isEvalSupported: false,
          useSystemFonts: true,
        });
        const doc = await loadingTask.promise;
        if (cancelled) {
          doc.destroy().catch(() => {});
          return;
        }

        // Probe Page 1 aspect ratio upfront so ALL placeholders have exact height (zero layout shift / scroll jump!)
        try {
          const firstPage = await doc.getPage(1);
          const vp = firstPage.getViewport({ scale: 1 });
          if (vp.width > 0 && vp.height > 0) {
            setDefaultAspectRatio(vp.height / vp.width);
          }
        } catch {
          // keep fallback ratio
        }

        if (cancelled) {
          doc.destroy().catch(() => {});
          return;
        }

        activePdf = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setProgress({ percent: 100, loaded: bytes.byteLength, total: bytes.byteLength });
      } catch (err) {
        if (cancelled || err?.name === "AbortError") return;
        setErrorInfo({
          message: err?.message || "Không thể tải tài liệu PDF. Vui lòng thử lại.",
          status: err?.status || null,
          code: err?.code || null,
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadPdf();

    return () => {
      cancelled = true;
      controller.abort();
      if (activePdf) {
        activePdf.destroy().catch(() => {});
      }
    };
  }, [src, knownSizeBytes, reloadTick]);

  // Single rAF-throttled scroll listener to track the accurate visible page number
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || viewMode !== "scroll" || numPages <= 0) return undefined;

    let rafId = null;
    const updateCurrentPageFromScroll = () => {
      rafId = null;
      const targetY = el.scrollTop + el.clientHeight * 0.35;
      let bestPage = 1;
      let bestDist = Infinity;
      pageHoldersRef.current.forEach((node, pageNum) => {
        const center = node.offsetTop + node.offsetHeight / 2;
        const dist = Math.abs(center - targetY);
        if (dist < bestDist) {
          bestDist = dist;
          bestPage = pageNum;
        }
      });
      setCurrentPage((prev) => (prev === bestPage ? prev : bestPage));
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(updateCurrentPageFromScroll);
      }
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [viewMode, numPages]);

  const jumpToPage = useCallback((nextPage) => {
    const clamped = Math.max(1, Math.min(numPages || 1, nextPage));
    setCurrentPage(clamped);
    if (viewMode === "scroll") {
      const node = pageHoldersRef.current.get(clamped);
      const container = scrollRef.current;
      if (node && container) {
        container.scrollTo({ top: Math.max(0, node.offsetTop - 12), behavior: "auto" });
      }
    }
  }, [numPages, viewMode]);

  const baseFitWidth = Math.min(containerWidth || 340, 920);
  const pageWidth = Math.max(240, Math.round(baseFitWidth * zoom));
  const maxDpr = inline ? 1.5 : 2;

  const changeZoom = (delta) => {
    setZoom((prev) => {
      const next = Math.round((prev + delta) * 100) / 100;
      return Math.max(0.75, Math.min(2.25, next));
    });
  };

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden bg-slate-900"
      onContextMenu={protectViewOnly ? (e) => e.preventDefault() : undefined}
    >
      {/* Compact Viewer Controls Sub-bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-2 text-xs text-slate-200">
        <div className="flex items-center gap-1.5 min-w-0">
          {numPages > 0 ? (
            <>
              <button
                type="button"
                onClick={() => jumpToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                aria-label="Trang trước"
                title="Trang trước"
                className="rounded-lg border border-slate-700 bg-slate-800 p-1 text-slate-200 transition hover:bg-slate-700 disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="rounded-lg bg-slate-800 px-2.5 py-1 font-mono text-[11px] font-bold text-sky-300">
                Trang {currentPage} / {numPages}
              </span>
              <button
                type="button"
                onClick={() => jumpToPage(currentPage + 1)}
                disabled={currentPage >= numPages}
                aria-label="Trang tiếp"
                title="Trang tiếp"
                className="rounded-lg border border-slate-700 bg-slate-800 p-1 text-slate-200 transition hover:bg-slate-700 disabled:opacity-35"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>

              {/* View Mode Switch: Scroll vs Single Slide */}
              <button
                type="button"
                onClick={() => setViewMode((m) => (m === "scroll" ? "slide" : "scroll"))}
                title={viewMode === "scroll" ? "Chuyển sang chế độ lật từng trang" : "Chuyển sang chế độ cuộn dọc"}
                className="ml-1 hidden items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-300 transition hover:bg-slate-700 hover:text-white sm:inline-flex"
              >
                {viewMode === "scroll" ? (
                  <>
                    <Columns className="h-3 w-3" />
                    <span>Từng trang</span>
                  </>
                ) : (
                  <>
                    <Rows className="h-3 w-3" />
                    <span>Cuộn dọc</span>
                  </>
                )}
              </button>
            </>
          ) : (
            <span className="truncate text-[11px] font-semibold text-slate-400">
              {loading ? "Đang nạp PDF..." : fileName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => changeZoom(-0.2)}
            disabled={zoom <= 0.75 || !pdfDoc}
            title="Thu nhỏ"
            aria-label="Thu nhỏ"
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            disabled={!pdfDoc}
            title="Vừa màn hình"
            className="min-w-[46px] rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 font-mono text-[11px] font-bold text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => changeZoom(0.2)}
            disabled={zoom >= 2.25 || !pdfDoc}
            title="Phóng to"
            aria-label="Phóng to"
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          {inline && onOpenFullscreen && (
            <button
              type="button"
              onClick={onOpenFullscreen}
              className="ml-1 inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-blue-500"
            >
              <Maximize2 className="h-3 w-3" />
              <span>Toàn màn hình</span>
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Canvas Viewport (explicit scrollBehavior: auto for instant zero-lag wheel response) */}
      <div
        ref={scrollRef}
        className="relative flex-1 overflow-auto bg-slate-950/95 px-2 py-3 sm:px-4 sm:py-4"
        style={{ WebkitOverflowScrolling: "touch", scrollBehavior: "auto" }}
      >
        {loading && (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center px-4 text-center">
            <div className="w-full max-w-xs rounded-2xl border border-slate-800 bg-slate-900/95 p-5 shadow-xl">
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-sky-400" />
              <p className="mt-3 text-xs font-extrabold text-white">Đang tải tài liệu PDF...</p>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-blue-500 transition-all duration-200"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] font-bold text-slate-400">
                <span className="text-sky-400">{progress.percent}%</span>
                <span>
                  {progress.loaded > 0
                    ? `${formatBytes(progress.loaded)}${progress.total > 0 ? ` / ${formatBytes(progress.total)}` : ""}`
                    : "Đang kết nối..."}
                </span>
              </div>
            </div>
          </div>
        )}

        {!loading && errorInfo && (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center px-4 text-center">
            <div className="w-full max-w-sm rounded-2xl border border-rose-500/30 bg-slate-900/95 p-5 shadow-xl">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-rose-500/15 text-rose-400">
                <AlertCircle className="h-5 w-5" />
              </div>
              <h4 className="mt-3 text-sm font-extrabold text-white">
                Không thể mở tài liệu PDF
              </h4>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                {errorInfo.message}
              </p>
              <button
                type="button"
                onClick={() => setReloadTick((n) => n + 1)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-500"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Thử tải lại</span>
              </button>
            </div>
          </div>
        )}

        {!loading && !errorInfo && pdfDoc && numPages > 0 && (
          viewMode === "slide" ? (
            <div className="flex min-h-full flex-col items-center justify-center gap-3 py-1">
              <PdfPageCanvas
                key={`${reloadTick}-slide-${currentPage}`}
                pdfDoc={pdfDoc}
                pageNumber={currentPage}
                targetWidth={pageWidth}
                defaultAspectRatio={defaultAspectRatio}
                isNearViewport={true}
                maxDpr={maxDpr}
                enqueueRender={enqueueRender}
                protectViewOnly={protectViewOnly}
                registerHolder={registerHolder}
              />
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 pb-4">
              {Array.from({ length: numPages }, (_, idx) => {
                const pageNum = idx + 1;
                const isNearViewport = Math.abs(pageNum - currentPage) <= 3;
                return (
                  <PdfPageCanvas
                    key={`${reloadTick}-${pageNum}`}
                    pdfDoc={pdfDoc}
                    pageNumber={pageNum}
                    targetWidth={pageWidth}
                    defaultAspectRatio={defaultAspectRatio}
                    isNearViewport={isNearViewport}
                    maxDpr={maxDpr}
                    enqueueRender={enqueueRender}
                    protectViewOnly={protectViewOnly}
                    registerHolder={registerHolder}
                  />
                );
              })}
            </div>
          )
        )}
      </div>
    </div>
  );
}
