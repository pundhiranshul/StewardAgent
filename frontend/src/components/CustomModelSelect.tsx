"use client";

import React, { useState, useRef, useEffect } from "react";
import { ChevronDown, Check, RefreshCw, EyeOff } from "lucide-react";

export interface ModelOption {
  id: string;
  label: string;
  desc: string;
}

export interface ModelTierGroup {
  tier: string;
  shortTier: string;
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

const SHORT_TIER_LABELS: Record<string, string> = {
  "Lowest Cost / Ultra Fast": "Fast",
  "Medium Cost / Balanced": "Balanced",
  "Higher Cost / Powerful": "Powerful",
  "Highest Cost / Reasoning & Pro": "Flagship",
};

export const MODEL_TIER_CONFIG: ModelTierGroup[] = [
  {
    tier: "Lowest Cost / Ultra Fast",
    shortTier: "Fast",
    models: [
      { id: "gpt-5.4-nano-2026-03-17", label: "GPT-5.4 Nano", desc: "Fastest response, lowest cost" },
      { id: "gemini-3.1-flash-lite-preview", label: "Gemini 3.1 Flash-Lite", desc: "Lightweight preview" },
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", desc: "Lightweight inference" },
    ],
  },
  {
    tier: "Medium Cost / Balanced",
    shortTier: "Balanced",
    models: [
      { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash", desc: "Recommended default" },
      { id: "gemini-3-flash-preview", label: "Gemini 3 Flash", desc: "General analysis" },
    ],
  },
  {
    tier: "Higher Cost / Powerful",
    shortTier: "Powerful",
    models: [
      { id: "gpt-oss-120b", label: "GPT-OSS 120B", desc: "120B reasoning & synthesis" },
    ],
  },
  {
    tier: "Highest Cost / Reasoning & Pro",
    shortTier: "Flagship",
    models: [
      { id: "claude-sonnet-5@default", label: "Claude Sonnet 5", desc: "Deep reasoning & writing" },
    ],
  },
];

interface ApiCatalogTierConfig {
  tier: string;
  models?: ModelOption[];
}

interface ApiModelsResponse {
  default?: string;
  tier_configs?: ApiCatalogTierConfig[];
  source?: string;
}

let cachedLiveTiers: ModelTierGroup[] | null = null;
let inFlightCatalogPromise: Promise<ModelTierGroup[] | null> | null = null;
const catalogSubscribers = new Set<() => void>();

function mapApiTiersToGroups(tierConfigs: ApiCatalogTierConfig[]): ModelTierGroup[] {
  return tierConfigs
    .filter((group) => Array.isArray(group.models) && group.models.length > 0)
    .map((group) => ({
      tier: group.tier,
      shortTier: SHORT_TIER_LABELS[group.tier] || group.tier,
      models: group.models!,
    }));
}

async function fetchLiveModelCatalog(forceRefresh = false): Promise<ModelTierGroup[] | null> {
  if (!forceRefresh && cachedLiveTiers) return cachedLiveTiers;
  if (!forceRefresh && inFlightCatalogPromise) return inFlightCatalogPromise;

  const req = fetch(forceRefresh ? "/api/models?refresh=true" : "/api/models")
    .then(async (res) => {
      if (!res.ok) return null;
      const data: ApiModelsResponse = await res.json();
      if (!Array.isArray(data.tier_configs) || data.tier_configs.length === 0) return null;
      const mapped = mapApiTiersToGroups(data.tier_configs);
      if (mapped.length > 0) {
        cachedLiveTiers = mapped;
        catalogSubscribers.forEach((cb) => cb());
        return mapped;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inFlightCatalogPromise = null;
    });

  if (!forceRefresh) inFlightCatalogPromise = req;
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
  align = "left",
  dropUp = false,
}: CustomModelSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [tierConfigs, setTierConfigs] = useState<ModelTierGroup[]>(
    () => cachedLiveTiers || MODEL_TIER_CONFIG
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const syncFromCache = () => {
      if (cachedLiveTiers) setTierConfigs(cachedLiveTiers);
    };
    catalogSubscribers.add(syncFromCache);
    if (!cachedLiveTiers) void fetchLiveModelCatalog(false);
    return () => {
      catalogSubscribers.delete(syncFromCache);
    };
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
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
        className="h-8 px-2.5 rounded-lg text-xs font-medium text-neutral-600 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800/70 transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
      >
        <span className="truncate max-w-[160px]">{getSelectedLabel()}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-neutral-400 transition-transform duration-150 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div
          className={`absolute ${align === "left" ? "left-0" : "right-0"} ${
            dropUp ? "bottom-full mb-2" : "top-full mt-1.5"
          } w-72 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-white dark:bg-[#1c1c1a] shadow-lg z-50 overflow-hidden py-1`}
        >
          <div className="px-3 py-1.5 flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800/80">
            <span className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
              Model
            </span>
            <div className="flex items-center gap-2">
              {deletedModels.length > 0 && onRestoreModels && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRestoreModels();
                  }}
                  className="text-[11px] text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200 underline cursor-pointer"
                >
                  Restore ({deletedModels.length})
                </button>
              )}
              <button
                type="button"
                onClick={handleRefreshCatalog}
                disabled={isRefreshing}
                className="p-1 text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 transition-colors cursor-pointer"
                title="Refresh available models"
              >
                <RefreshCw className={`w-3 h-3 ${isRefreshing ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto p-1">
            {activeTiers.map((group) => (
              <div key={group.tier} className="py-1">
                <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider font-medium text-neutral-400 dark:text-neutral-500">
                  {group.shortTier}
                </div>
                {group.models.map((m) => {
                  const isSelected = value === m.id;
                  return (
                    <div
                      key={m.id}
                      onClick={() => {
                        onChange(m.id);
                        setIsOpen(false);
                      }}
                      className={`group/row flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-neutral-100 dark:bg-neutral-800 text-neutral-950 dark:text-neutral-50 font-medium"
                          : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="truncate">{m.label}</div>
                        <div className="text-[11px] text-neutral-400 dark:text-neutral-500 truncate">
                          {m.desc}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {onDeleteModel && !isSelected && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteModel(m.id);
                            }}
                            title="Hide model"
                            className="opacity-0 group-hover/row:opacity-100 p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                          >
                            <EyeOff className="w-3 h-3" />
                          </button>
                        )}
                        {isSelected && <Check className="w-3.5 h-3.5 text-neutral-900 dark:text-neutral-100" />}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
