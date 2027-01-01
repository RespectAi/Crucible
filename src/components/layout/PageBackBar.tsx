"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Home } from "lucide-react";

interface PageBackBarProps {
  fallbackHref?: string;
  backLabel?: string;
  showHomeLink?: boolean;
}

export function PageBackBar({
  fallbackHref = "/",
  backLabel = "Back",
  showHomeLink = true,
}: PageBackBarProps) {
  const router = useRouter();

  function handleBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      try {
        if (document.referrer && new URL(document.referrer).origin === window.location.origin) {
          router.back();
          return;
        }
      } catch {
        // Fall through to fallbackHref
      }
    }
    router.push(fallbackHref);
  }

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <button
        type="button"
        onClick={handleBack}
        className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-studio px-3.5 py-2 text-sm font-medium text-ink-muted transition-colors duration-150 hover:border-brass hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>{backLabel}</span>
      </button>

      {showHomeLink ? (
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted transition-colors duration-150 hover:text-brass"
        >
          <Home className="h-4 w-4" />
          <span>Main menu</span>
        </Link>
      ) : null}
    </div>
  );
}
