"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import {
  Check,
  Copy,
  Download,
  Link2,
  Loader2,
  Printer,
  X,
} from "lucide-react";
import { buildGauntletDuelUrl } from "@/lib/challenge";
import {
  formatExecutiveBriefText,
  renderShareCardCanvas,
  sanitizeFilenameSegment,
  type ShareCardFormat,
} from "@/lib/shareCard";
import type { StrengthDossier } from "@/lib/types";

export interface ShareDossierModalProps {
  dossier: StrengthDossier;
  onClose: () => void;
  isOpen?: boolean;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy selection copy
    }
  }

  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);
  textarea.select();

  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return copied;
}

export function ShareDossierModal({
  dossier,
  onClose,
  isOpen = true,
}: ShareDossierModalProps) {
  const [format, setFormat] = useState<ShareCardFormat>("landscape");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState<boolean>(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [briefCopied, setBriefCopied] = useState<boolean>(false);
  const [linkCopied, setLinkCopied] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const briefTimerRef = useRef<number | null>(null);
  const linkTimerRef = useRef<number | null>(null);
  const printTimerRef = useRef<number | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (briefTimerRef.current !== null) window.clearTimeout(briefTimerRef.current);
      if (linkTimerRef.current !== null) window.clearTimeout(linkTimerRef.current);
      if (printTimerRef.current !== null) window.clearTimeout(printTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    setIsRendering(true);
    setRenderError(null);
    setPreviewUrl(null);

    renderShareCardCanvas(dossier, format)
      .then((canvas) => {
        if (!active) return;
        setPreviewUrl(canvas.toDataURL("image/png"));
        setIsRendering(false);
      })
      .catch(() => {
        if (!active) return;
        setRenderError("Could not generate the share card preview on this browser.");
        setIsRendering(false);
      });

    return () => {
      active = false;
    };
  }, [dossier, format, isOpen]);

  const handleBackdropClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) {
        onClose();
      }
    },
    [onClose]
  );

  const handleDownload = useCallback(async () => {
    setActionError(null);
    try {
      let dataUrl = previewUrl;
      if (!dataUrl) {
        const canvas = await renderShareCardCanvas(dossier, format);
        dataUrl = canvas.toDataURL("image/png");
        setPreviewUrl(dataUrl);
      }

      const safeHandle = sanitizeFilenameSegment(dossier.contestantHandle);
      const link = document.createElement("a");
      link.download = `crucible-dossier-${format}-${safeHandle}.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      setActionError("Download failed. Please retry after the preview finishes rendering.");
    }
  }, [dossier, format, previewUrl]);

  const handleCopyBrief = useCallback(async () => {
    setActionError(null);
    const brief = formatExecutiveBriefText(dossier);
    const ok = await copyTextToClipboard(brief);
    if (!ok) {
      setActionError("Clipboard permission was blocked. Select and copy manually from print view.");
      return;
    }

    setBriefCopied(true);
    if (briefTimerRef.current !== null) window.clearTimeout(briefTimerRef.current);
    briefTimerRef.current = window.setTimeout(() => {
      setBriefCopied(false);
      briefTimerRef.current = null;
    }, 2000);
  }, [dossier]);

  const handleCopyDuelLink = useCallback(async () => {
    setActionError(null);
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://crucible.local";
    const duelUrl = buildGauntletDuelUrl({
      origin,
      seed: dossier.seed,
      format: dossier.seasonFormat ?? "standard",
      handle: dossier.contestantHandle,
      coreScores: dossier.coreScores,
    });

    const ok = await copyTextToClipboard(duelUrl);
    if (!ok) {
      setActionError("Could not copy the duel link. Check clipboard permissions and retry.");
      return;
    }

    setLinkCopied(true);
    if (linkTimerRef.current !== null) window.clearTimeout(linkTimerRef.current);
    linkTimerRef.current = window.setTimeout(() => {
      setLinkCopied(false);
      linkTimerRef.current = null;
    }, 2000);
  }, [dossier]);

  const handlePrint = useCallback(() => {
    onClose();
    if (printTimerRef.current !== null) window.clearTimeout(printTimerRef.current);
    printTimerRef.current = window.setTimeout(() => {
      window.print();
      printTimerRef.current = null;
    }, 80);
  }, [onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-obsidian/85 p-4 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={handleBackdropClick}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-hairline-strong bg-studio shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div>
            <div className="text-xs font-semibold tracking-wider text-brass uppercase">
              Broadcast export
            </div>
            <h2
              id="share-modal-title"
              className="mt-0.5 font-display text-xl font-bold tracking-tight text-ink sm:text-2xl"
            >
              Share performance dossier
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-hairline bg-panel text-ink-muted transition-colors duration-150 hover:border-hairline-strong hover:bg-panel-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {/* Format Segmented Toggle */}
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div
              className="inline-flex w-fit rounded-lg border border-hairline bg-obsidian p-1"
              role="group"
              aria-label="Share card format"
            >
              <button
                type="button"
                aria-pressed={format === "landscape"}
                onClick={() => setFormat("landscape")}
                className={`rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brass ${
                  format === "landscape"
                    ? "bg-brass text-obsidian"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Landscape 16:9
              </button>
              <button
                type="button"
                aria-pressed={format === "vertical"}
                onClick={() => setFormat("vertical")}
                className={`rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brass ${
                  format === "vertical"
                    ? "bg-brass text-obsidian"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Vertical 4:5
              </button>
            </div>

            <div className="text-xs font-medium text-ink-muted tabular-nums">
              {format === "landscape" ? "2400 x 1350 PNG (2x HiDPI)" : "1600 x 2000 PNG (2x HiDPI)"}
            </div>
          </div>

          {/* Preview Stage */}
          <div className="flex items-center justify-center rounded-xl border border-hairline bg-obsidian p-3 sm:p-4">
            <div
              className={`relative flex w-full items-center justify-center overflow-hidden rounded-lg bg-panel ${
                format === "landscape"
                  ? "aspect-video max-w-3xl"
                  : "aspect-[4/5] max-h-[52vh] max-w-[420px]"
              }`}
            >
              {isRendering ? (
                <div
                  role="status"
                  className="flex flex-col items-center gap-2.5 text-sm text-ink-muted"
                >
                  <Loader2 className="h-6 w-6 animate-spin text-brass" />
                  <span>Rendering 2x broadcast card...</span>
                </div>
              ) : renderError ? (
                <div className="px-6 text-center text-sm text-redzone-ink">{renderError}</div>
              ) : previewUrl ? (
                <img
                  src={previewUrl}
                  alt={`Crucible performance dossier share card for ${dossier.contestantHandle} in ${format} format`}
                  className="h-full w-full object-contain"
                />
              ) : null}
            </div>
          </div>

          {actionError ? (
            <p role="alert" className="mt-3 text-sm text-redzone-ink">
              {actionError}
            </p>
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col gap-3 border-t border-hairline bg-panel/60 px-5 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownload}
              disabled={isRendering || Boolean(renderError)}
              className="inline-flex items-center gap-2 rounded-xl bg-brass px-4 py-2.5 text-sm font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Download PNG
            </button>

            <button
              type="button"
              onClick={handleCopyBrief}
              className="inline-flex items-center gap-2 rounded-xl border border-hairline-strong bg-panel px-4 py-2.5 text-sm font-semibold text-ink transition-colors duration-150 hover:bg-panel-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
            >
              {briefCopied ? (
                <>
                  <Check className="h-4 w-4 text-verified" />
                  <span className="text-verified">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-ink-muted" />
                  Copy executive brief
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleCopyDuelLink}
              className="inline-flex items-center gap-2 rounded-xl border border-hairline-strong bg-panel px-4 py-2.5 text-sm font-semibold text-ink transition-colors duration-150 hover:bg-panel-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
            >
              {linkCopied ? (
                <>
                  <Check className="h-4 w-4 text-verified" />
                  <span className="text-verified">Link copied</span>
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4 text-ink-muted" />
                  Copy seeded duel link
                </>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-hairline bg-studio px-4 py-2.5 text-sm font-semibold text-ink-muted transition-colors duration-150 hover:border-hairline-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
          >
            <Printer className="h-4 w-4" />
            Print / Save PDF
          </button>
        </div>
      </div>
    </div>
  );
}
