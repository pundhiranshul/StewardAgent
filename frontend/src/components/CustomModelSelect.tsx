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
      { id: "gpt-oss-120b", label: "GPT-OSS 120B", desc: "120B reasoning and synthesis" },
    ],
  },
  {
    tier: "Highest Cost / Reasoning & Pro",
    shortTier: "Flagship",
    models: [
      { id: "claude-sonnet-5@default", label: "Claude Sonnet 5", desc: "Deep reasoning and writing" },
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
  effortLabel?: string;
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
  effortLabel,
  align = "right",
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

  const selectedMeta = (() => {
    for (const group of tierConfigs) {
      const match = group.models.find((m) => m.id === value);
      if (match) return { label: match.label, tier: group.shortTier };
    }
    return { label: value.split("/").pop() || value, tier: "Balanced" };
  })();

  return (
    <div className="relative inline-block text-left" ref={containerRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className="pressable h-9 ps-3 pe-2.5 rounded-[10px] text-[15px] font-medium text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] flex items-center gap-1.5 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer min-w-0"
      >
        <span className="truncate max-w-[180px]">{selectedMeta.label}</span>
        {effortLabel && (
          <span className="hidden sm:inline text-[var(--color-ink-3)] font-normal">
            ({effortLabel})
          </span>
        )}
        <ChevronDown
          className={`w-4 h-4 text-[var(--color-ink-3)] transition-transform duration-150 ease-out ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {/* Concentric radii: outer rounded-[16px] with p-1.5 (6px) -> inner items rounded-[10px] */}
      {isOpen && (
        <div
          className={`menu-surface absolute ${align === "left" ? "left-0" : "right-0"} ${
            dropUp ? "bottom-full mb-2" : "top-full mt-2"
          } w-80 rounded-[16px] z-50 overflow-hidden p-1.5`}
        >
          <div className="px-3 py-2 flex items-center justify-between border-b border-[var(--color-rule)] mb-1">
            <span className="text-[13px] font-medium text-[var(--color-ink-3)]">
              Model
            </span>
            <div className="flex items-center gap-2.5">
              {deletedModels.length > 0 && onRestoreModels && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRestoreModels();
                  }}
                  className="text-[13px] text-[var(--color-signal)] hover:underline cursor-pointer"
                >
                  Restore ({deletedModels.length})
                </button>
              )}
              <button
                type="button"
                onClick={handleRefreshCatalog}
                disabled={isRefreshing}
                className="p-1 rounded-md text-[var(--color-ink-3)] hover:text-[var(--color-ink)] cursor-pointer"
                title="Refresh models"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-[var(--color-signal)]" : ""}`}
                />
              </button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto space-y-2 py-0.5">
            {activeTiers.map((group) => (
              <div key={group.tier} className="space-y-0.5">
                <div className="px-3 py-1 text-[13px] font-medium text-[var(--color-ink-3)]">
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
                      className={`group/row flex items-center justify-between px-3 py-2 rounded-[10px] text-[15px] transition-colors duration-100 ease-out cursor-pointer ${
                        isSelected
                          ? "bg-[var(--color-paper-3)] text-[var(--color-ink)] font-medium"
                          : "text-[var(--color-ink)] hover:bg-[var(--color-paper-3)]/60"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="truncate">{m.label}</div>
                        <div className="text-[13px] text-[var(--color-ink-3)] truncate">
                          {m.desc}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onDeleteModel && !isSelected && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteModel(m.id);
                            }}
                            title="Hide model"
                            className="opacity-0 group-hover/row:opacity-100 p-1 text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
                          >
                            <EyeOff className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isSelected && <Check className="w-4 h-4 text-[var(--color-signal)]" />}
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
