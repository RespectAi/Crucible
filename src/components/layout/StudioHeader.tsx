"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { studioAudio } from "@/lib/audio";
import { loadProfile, setSoundPreference } from "@/lib/storage";

interface StudioHeaderProps {
  transparentOverHero?: boolean;
  locked?: boolean;
}

export function StudioHeader({
  transparentOverHero = false,
  locked = false,
}: StudioHeaderProps) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [handle, setHandle] = useState("Contestant");

  useEffect(() => {
    const profile = loadProfile();
    setHandle(profile.handle);
    setSoundOn(profile.soundEnabled);
    studioAudio.setEnabled(profile.soundEnabled);

    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [pathname]);

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    studioAudio.setEnabled(next);
    setSoundPreference(next);
    if (next) studioAudio.play("tick");
  }

  const navItems = [
    { href: "/", label: "Home" },
    { href: "/gauntlet", label: "Gauntlet" },
    { href: "/arena", label: "Arena" },
    { href: "/dossier", label: "Dossier" },
  ];

  const solidHeader = !transparentOverHero || scrolled;

  return (
    <header
      className={`no-print sticky top-0 z-40 w-full transition-colors duration-200 ${
        solidHeader
          ? "border-b border-hairline bg-obsidian/92 backdrop-blur-md"
          : "border-b border-transparent bg-transparent"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-8">
        {locked ? (
          <span className="shrink-0 font-display text-lg font-bold tracking-tight text-ink sm:text-xl">
            CRUCIBLE
          </span>
        ) : (
          <Link
            href="/"
            className="shrink-0 font-display text-lg font-bold tracking-tight text-ink transition-colors duration-150 hover:text-brass sm:text-xl"
          >
            CRUCIBLE
          </Link>
        )}

        {locked ? (
          <div className="text-sm font-medium text-brass">
            Season in progress
          </div>
        ) : (
          <nav aria-label="Primary" className="flex items-center gap-3 sm:gap-6">
            {navItems.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`whitespace-nowrap text-sm font-medium transition-colors duration-150 ${
                    active ? "text-brass" : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}

        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-ink-muted sm:inline">{handle}</span>
          <button
            type="button"
            onClick={toggleSound}
            aria-label={soundOn ? "Mute studio audio" : "Enable studio audio"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-hairline bg-panel text-ink-muted transition-colors duration-150 hover:border-brass hover:text-ink"
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}
