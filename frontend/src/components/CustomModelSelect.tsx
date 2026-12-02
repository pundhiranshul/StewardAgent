"use client";

import React, { useState, useRef, useEffect } from "react";
import { ChevronDown, Sparkles, Zap, Cpu, Check, ShieldCheck, RefreshCw } from "lucide-react";

export interface ModelOption {
  id: string;
  label: string;
  desc: string;
}

export interface ModelTierGroup {
  tier: string;
  badge: string;
  badgeColor: string;
  icon: React.ComponentType<{ className?: string }>;
  models: ModelOption[];
}

export const AVAILABLE_AI_MODELS = [
  // Lowest Cost / Ultra Fast
  "gpt-5.4-nano-2026-03-17",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.5-flash-lite",

  // Medium Cost / Balanced
  "gemini-3.6-flash",
  "gemini-3-flash-preview",

  // Higher Cost / Powerful
  "gpt-oss-120b",

  // Highest Cost / Reasoning & Pro
  "claude-sonnet-5@default",
];

const TIER_VISUAL_STYLES: Record<
  string,
  { badge: string; badgeColor: string; icon: React.ComponentType<{ className?: string }> }
> = {
  "Lowest Cost / Ultra Fast": {
    badge: "Lowest Cost",
    badgeColor: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
    icon: Zap,
  },
  "Medium Cost / Balanced": {
    badge: "Recommended",
    badgeColor: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    icon: Sparkles,
  },
  "Higher Cost / Powerful": {
    badge: "High Capability",
    badgeColor: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20",
    icon: Cpu,
  },
  "Highest Cost / Reasoning & Pro": {
    badge: "Maximum Depth",
    badgeColor: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    icon: ShieldCheck,
  },
};

export const MODEL_TIER_CONFIG: ModelTierGroup[] = [
  {
    tier: "Lowest Cost / Ultra Fast",
    ...TIER_VISUAL_STYLES["Lowest Cost / Ultra Fast"],
    models: [
      { id: "gpt-5.4-nano-2026-03-17", label: "GPT-5.4 Nano", desc: "Lowest token latency, minimal credit usage" },
      { id: "gemini-3.1-flash-lite-preview", label: "Gemini 3.1 Flash-Lite", desc: "Ultra-fast lightweight preview" },
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", desc: "Optimized lightweight inference" },
    ],
  },
  {
    tier: "Medium Cost / Balanced",
    ...TIER_VISUAL_STYLES["Medium Cost / Balanced"],
    models: [
      { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash", desc: "Default balanced model for deep analysis & citations" },
      { id: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview", desc: "Fast general-purpose preview model" },
    ],
  },
  {
    tier: "Higher Cost / Powerful",
    ...TIER_VISUAL_STYLES["Higher Cost / Powerful"],
    models: [
      { id: "gpt-oss-120b", label: "GPT-OSS 120B", desc: "Open-architecture 120B reasoning & synthesis model" },
    ],
  },
  {
    tier: "Highest Cost / Reasoning & Pro",
    ...TIER_VISUAL_STYLES["Highest Cost / Reasoning & Pro"],
    models: [
      { id: "claude-sonnet-5@default", label: "Claude Sonnet 5", desc: "Frontier Anthropic reasoning, nuanced writing & structured logic" },
    ],
  },
];

interface ApiCatalogTierConfig {
  tier: string;
  badge?: string;
  models?: ModelOption[];
}

interface ApiModelsResponse {
  default?: string;
  tier_configs?: ApiCatalogTierConfig[];
  source?: string;
}

let cachedLiveTiers: ModelTierGroup[] | null = null;
let cachedCatalogSource: string | null = null;
let inFlightCatalogPromise: Promise<ModelTierGroup[] | null> | null = null;
const catalogSubscribers = new Set<() => void>();

function mapApiTiersToGroups(tierConfigs: ApiCatalogTierConfig[]): ModelTierGroup[] {
  return tierConfigs
    .filter((group) => Array.isArray(group.models) && group.models.length > 0)
    .map((group) => {
      const style = TIER_VISUAL_STYLES[group.tier] || TIER_VISUAL_STYLES["Medium Cost / Balanced"];
      return {
        tier: group.tier,
        badge: group.badge || style.badge,
        badgeColor: style.badgeColor,
        icon: style.icon,
        models: group.models!,
      };
    });
}

async function fetchLiveModelCatalog(forceRefresh = false): Promise<ModelTierGroup[] | null> {
  if (!forceRefresh && cachedLiveTiers) {
    return cachedLiveTiers;
  }
  if (!forceRefresh && inFlightCatalogPromise) {
    return inFlightCatalogPromise;
  }

  const req = fetch(forceRefresh ? "/api/models?refresh=true" : "/api/models")
    .then(async (res) => {
      if (!res.ok) return null;
      const data: ApiModelsResponse = await res.json();
      if (!Array.isArray(data.tier_configs) || data.tier_configs.length === 0) {
        return null;
      }
      const mapped = mapApiTiersToGroups(data.tier_configs);
      if (mapped.length > 0) {
        cachedLiveTiers = mapped;
        cachedCatalogSource = data.source || "live_probe";
        catalogSubscribers.forEach((cb) => cb());
        return mapped;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inFlightCatalogPromise = null;
    });

  if (!forceRefresh) {
    inFlightCatalogPromise = req;
  }
  return req;
}

export function getDefaultModel(deleted: string[] = []): string {
  const sourceTiers = cachedLiveTiers || MODEL_TIER_CONFIG;
  const preferred = "gemini-3.6-flash";
  const preferredExists = sourceTiers.some((g) => g.models.some((m) => m.id === preferred));
  if (preferredExists && !deleted.includes(preferred)) return preferred;
  for (const group of sourceTiers) {
    for (const m of group.models) {
      if (!deleted.includes(m.id)) return m.id;
    }
  }
  return preferred;
}

interface CustomModelSelectProps {
  value: string;
  onChange: (modelId: string) => void;
  reasoningEffort?: string;
  onReasoningEffortChange?: (effort: string) => void;
  disabled?: boolean;
  deletedModels?: string[];
  onDeleteModel?: (modelId: string) => void;
  onRestoreModels?: () => void;
}

export function CustomModelSelect({
  value,
  onChange,
  reasoningEffort = "high",
  onReasoningEffortChange,
  disabled,
  deletedModels = [],
  onDeleteModel,
  onRestoreModels
}: CustomModelSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [tierConfigs, setTierConfigs] = useState<ModelTierGroup[]>(() => cachedLiveTiers || MODEL_TIER_CONFIG);
  const [catalogSource, setCatalogSource] = useState<string | null>(() => cachedCatalogSource);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const syncFromCache = () => {
      if (cachedLiveTiers) {
        setTierConfigs(cachedLiveTiers);
        setCatalogSource(cachedCatalogSource);
      }
    };
    catalogSubscribers.add(syncFromCache);
    if (!cachedLiveTiers) {
      void fetchLiveModelCatalog(false);
    }
    return () => {
      catalogSubscribers.delete(syncFromCache);
    };
  }, []);

  const handleRefreshCatalog = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await fetchLiveModelCatalog(true);
    } finally {
      setIsRefreshing(false);
    }
  };

  const activeTiers = tierConfigs.map((group) => ({
    ...group,
    models: group.models.filter((m) => !deletedModels.includes(m.id))
  })).filter((group) => group.models.length > 0);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Format current model label
  const getSelectedLabel = () => {
    for (const group of tierConfigs) {
      const match = group.models.find(m => m.id === value);
      if (match) return match.label;
    }
    return value.split("/").pop() || value;
  };

  return (
    <div className="relative inline-block text-left" ref={containerRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className="h-9 shrink-0 flex items-center gap-2 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white/80 dark:bg-neutral-900/80 hover:bg-neutral-100 dark:hover:bg-neutral-800/80 backdrop-blur-sm transition-all text-xs text-neutral-800 dark:text-neutral-200 font-medium shadow-xs focus:outline-none focus:ring-2 focus:ring-neutral-400 dark:focus:ring-neutral-600 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        title="Select AI Model"
      >
        <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
          <Sparkles className="w-3.5 h-3.5" />
          <span className="text-[11px] font-semibold uppercase tracking-wider">AI Model</span>
        </span>
        <span className="text-neutral-300 dark:text-neutral-700">|</span>
        <span className="font-mono text-xs max-w-[140px] sm:max-w-[180px] truncate">{getSelectedLabel()}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-neutral-400 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-84 sm:w-104 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-2xl z-50 overflow-hidden backdrop-blur-md animate-in fade-in-0 zoom-in-95 duration-150">

          {/* AI Models Header */}
          <div className="px-3.5 py-2 border-b border-neutral-100 dark:border-neutral-800/80 bg-neutral-50/50 dark:bg-neutral-950/30">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">AI Models (Lowest to Highest Cost)</span>
              <div className="flex items-center gap-2">
                {deletedModels.length > 0 && (
                  <span className="flex items-center gap-1 text-[10px] text-rose-500 font-mono">
                    {deletedModels.length} removed
                    {onRestoreModels && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRestoreModels();
                        }}
                        className="underline hover:text-rose-400 cursor-pointer"
                        title="Restore hidden models"
                      >
                        Restore
                      </button>
                    )}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleRefreshCatalog}
                  disabled={isRefreshing}
                  className="p-1 rounded hover:bg-neutral-200/70 dark:hover:bg-neutral-800 text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 transition-colors cursor-pointer disabled:opacity-50"
                  title="Refresh live available models"
                >
                  <RefreshCw className={`w-3 h-3 ${isRefreshing ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
              {catalogSource === "live_probe"
                ? "Verified live on gateway. Default: Gemini 3.6 Flash."
                : "Select model for evidence analysis. Default: Gemini 3.6 Flash."}
            </p>
          </div>

          {/* Models List */}
          <div className="max-h-80 overflow-y-auto p-1.5 divide-y divide-neutral-100 dark:divide-neutral-800/60 scrollbar-thin">
            {activeTiers.length === 0 && (
              <div className="py-6 px-4 text-center text-xs text-neutral-500 dark:text-neutral-400 space-y-2">
                <p>No active models available (all models hidden).</p>
                {onRestoreModels && (
                  <button
                    type="button"
                    onClick={onRestoreModels}
                    className="px-3 py-1 rounded-md bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 font-medium cursor-pointer"
                  >
                    Restore Hidden Models
                  </button>
                )}
              </div>
            )}
            {activeTiers.map((group) => {
              const Icon = group.icon;
              return (
                <div key={group.tier} className="py-2 first:pt-1 last:pb-1">
                  <div className="flex items-center justify-between px-2.5 py-1 mb-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                      <Icon className="w-3 h-3 text-neutral-400" />
                      {group.tier}
                    </span>
                    <span className={`text-[9px] px-1.5 py-0.2 rounded border font-mono ${group.badgeColor}`}>
                      {group.badge}
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    {group.models.map((m) => {
                      const isSelected = value === m.id;
                      return (
                        <div
                          key={m.id}
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer text-xs ${
                            isSelected
                              ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 font-medium shadow-xs"
                              : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800/70"
                          }`}
                          onClick={() => {
                            onChange(m.id);
                            setIsOpen(false);
                          }}
                        >
                          <div className="flex-1 pr-2 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate">{m.label}</span>
                              {m.id === "gemini-3.6-flash" && (
                                <span className={`text-[9px] px-1 py-0.2 rounded font-mono ${
                                  isSelected
                                    ? "bg-white/20 text-white dark:bg-neutral-900/20 dark:text-neutral-900"
                                    : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                }`}>
                                  Default
                                </span>
                              )}
                            </div>
                            <p className={`text-[10px] truncate mt-0.5 ${
                              isSelected
                                ? "text-neutral-300 dark:text-neutral-600"
                                : "text-neutral-400 dark:text-neutral-500"
                            }`}>
                              {m.desc}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isSelected && <Check className="w-4 h-4 text-emerald-500" />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
