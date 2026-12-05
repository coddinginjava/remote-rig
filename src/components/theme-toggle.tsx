"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme-provider";

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
      className="inline-flex items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-mono-tech uppercase tracking-wider text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] cursor-pointer"
    >
      {isDark ? (
        <>
          <Sun className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>Light</span>
        </>
      ) : (
        <>
          <Moon className="h-3.5 w-3.5" strokeWidth={1.5} />
          <span>Dark</span>
        </>
      )}
    </button>
  );
}
