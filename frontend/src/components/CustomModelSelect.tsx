"use client";

import React, { useState, useRef, useEffect } from "react";
import { ChevronDown, Sparkles, Zap, Cpu, Check, ShieldCheck, RefreshCw, EyeOff } from "lucide-react";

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
  "gpt-5.4-nano-2026-03-17",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3-flash-preview",
  "gpt-oss-120b",
  "claude-sonnet-5@default",
];

const TIER_VISUAL_STYLES: Record<
  string,
  { badge: string; badgeColor: string; icon: React.ComponentType<{ className?: string }> }
> = {
  "Lowest Cost / Ultra Fast": {
    badge: "Fast",
    badgeColor: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
    icon: Zap,
  },
  "Medium Cost / Balanced": {
    badge: "Recommended",
    badgeColor: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    icon: Sparkles,
  },
  "Higher Cost / Powerful": {
    badge: "High Cap",
    badgeColor: "bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20",
    icon: Cpu,
  },
  "Highest Cost / Reasoning & Pro": {
    badge: "Flagship",
    badgeColor: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    icon: ShieldCheck,
  },
};

export const MODEL_TIER_CONFIG: ModelTierGroup[] = [
  {
    tier: "Lowest Cost / Ultra Fast",
    ...TIER_VISUAL_STYLES["Lowest Cost / Ultra Fast"],
    models: [
      { id: "gpt-5.4-nano-2026-03-17", label: "GPT-5.4 Nano", desc: "Lowest latency, minimal credit usage" },
      { id: "gemini-3.1-flash-lite-preview", label: "Gemini 3.1 Flash-Lite", desc: "Ultra-fast lightweight preview" },
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", desc: "Optimized lightweight inference" },
    ],
  },
  {
    tier: "Medium Cost / Balanced",
    ...TIER_VISUAL_STYLES["Medium Cost / Balanced"],
    models: [
      { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash", desc: "Default multimodal engine for deep audits & citations" },
      { id: "gemini-3-flash-preview", label: "Gemini 3 Flash Preview", desc: "High-speed general analysis model" },
    ],
  },
  {
    tier: "Higher Cost / Powerful",
    ...TIER_VISUAL_STYLES["Higher Cost / Powerful"],
    models: [
      { id: "gpt-oss-120b", label: "GPT-OSS 120B", desc: "Open-architecture 120B reasoning & synthesis" },
    ],
  },
  {
    tier: "Highest Cost / Reasoning & Pro",
    ...TIER_VISUAL_STYLES["Highest Cost / Reasoning & Pro"],
    models: [
      { id: "claude-sonnet-5@default", label: "Claude Sonnet 5", desc: "Frontier Anthropic prose & executive synthesis" },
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
  align?: "left" | "right";
  dropUp?: boolean;
}

export function CustomModelSelect({
  value,
  onChange,
  disabled,
  deletedModels = [],
  onDeleteModel,
  onRestoreModels,
  align = "right",
  dropUp = false,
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

  const activeTiers = tierConfigs
    .map((group) => ({
      ...group,
      models: group.models.filter((m) => !deletedModels.includes(m.id)),
    }))
    .filter((group) => group.models.length > 0);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const getSelectedLabel = () => {
    for (const group of tierConfigs) {
      const match = group.models.find((m) => m.id === value);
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
        className="h-8 shrink-0 flex items-center gap-2 px-2.5 rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800/80 transition-all text-xs text-zinc-800 dark:text-zinc-200 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        title="Select Frontier Model"
      >
        <Cpu className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        <span className="font-medium text-xs max-w-[150px] sm:max-w-[190px] truncate">
          {getSelectedLabel()}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-150 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div
          className={`absolute ${align === "left" ? "left-0" : "right-0"} ${
            dropUp ? "bottom-full mb-2" : "top-full mt-2"
          } w-80 sm:w-96 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl z-50 overflow-hidden`}
        >
          <div className="px-3.5 py-2.5 border-b border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-zinc-900/50">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Synthesis Engine
                </span>
                {catalogSource === "live_probe" && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Live
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {deletedModels.length > 0 && (
                  <span className="flex items-center gap-1 text-[10px] text-rose-500 font-mono">
                    {deletedModels.length} hidden
                    {onRestoreModels && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRestoreModels();
                        }}
                        className="underline hover:text-rose-400 cursor-pointer ml-0.5"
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
                  className="p-1 rounded-md hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-50"
                  title="Probe live gateway models"
                >
                  <RefreshCw className={`w-3 h-3 ${isRefreshing ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto p-1.5 divide-y divide-zinc-100 dark:divide-zinc-900">
            {activeTiers.length === 0 && (
              <div className="py-6 px-4 text-center text-xs text-zinc-500 space-y-2">
                <p>All models are currently hidden.</p>
                {onRestoreModels && (
                  <button
                    type="button"
                    onClick={onRestoreModels}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-medium cursor-pointer"
                  >
                    Restore Models
                  </button>
                )}
              </div>
            )}

            {activeTiers.map((group) => {
              const Icon = group.icon;
              return (
                <div key={group.tier} className="py-1.5 first:pt-0.5 last:pb-0.5">
                  <div className="flex items-center justify-between px-2.5 py-1">
                    <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-semibold text-zinc-500 dark:text-zinc-400">
                      <Icon className="w-3 h-3" />
                      {group.tier}
                    </span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded border font-mono ${group.badgeColor}`}>
                      {group.badge}
                    </span>
                  </div>

                  <div className="space-y-0.5 mt-0.5">
                    {group.models.map((m) => {
                      const isSelected = value === m.id;
                      return (
                        <div
                          key={m.id}
                          className={`group/item w-full flex items-center justify-between px-2.5 py-2 rounded-lg transition-colors cursor-pointer text-xs ${
                            isSelected
                              ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 font-medium"
                              : "text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                          }`}
                          onClick={() => {
                            onChange(m.id);
                            setIsOpen(false);
                          }}
                        >
                          <div className="flex-1 pr-2 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-medium">{m.label}</span>
                              {m.id === "gemini-3.6-flash" && (
                                <span
                                  className={`text-[9px] px-1.5 py-0.2 rounded font-mono ${
                                    isSelected
                                      ? "bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-900"
                                      : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                  }`}
                                >
                                  Default
                                </span>
                              )}
                            </div>
                            <p
                              className={`text-[11px] truncate mt-0.5 ${
                                isSelected
                                  ? "text-zinc-300 dark:text-zinc-600"
                                  : "text-zinc-400 dark:text-zinc-500"
                              }`}
                            >
                              {m.desc}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {onDeleteModel && !isSelected && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteModel(m.id);
                                }}
                                title="Hide model from menu"
                                className="opacity-0 group-hover/item:opacity-100 p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-400 hover:text-rose-500 transition-all"
                              >
                                <EyeOff className="w-3 h-3" />
                              </button>
                            )}
                            {isSelected && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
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
