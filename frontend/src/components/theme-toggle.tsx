"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

export function ThemeToggle() {
  const { setTheme, resolvedTheme } = useTheme();

  return (
    <button
      type="button"
      aria-label="Switch light and dark theme"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      className="pressable relative inline-flex h-8 w-14 shrink-0 items-center rounded-full bg-[var(--color-paper-2)] border border-[var(--color-rule-strong)] p-1 cursor-pointer"
    >
      <span className="sr-only">Switch theme</span>
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--color-ink)] text-[var(--color-paper)] transition-transform duration-200 ease-out translate-x-6 dark:translate-x-0">
        <Moon className="h-3.5 w-3.5 hidden dark:block" />
        <Sun className="h-3.5 w-3.5 block dark:hidden" />
      </span>
      <Sun className="h-3.5 w-3.5 ml-auto mr-1 text-[var(--color-ink-3)] hidden dark:block" />
      <Moon className="h-3.5 w-3.5 mr-auto ml-1 text-[var(--color-ink-3)] block dark:hidden" />
    </button>
  );
}
