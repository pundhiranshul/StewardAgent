"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  ArrowRight,
  Bot,
  Loader2,
  Globe,
  Terminal,
  FileText,
  CheckCircle2,
  Square,
  MessageSquare,
  X,
  Send,
  Copy,
  Check,
  Pencil,
  Eye,
  EyeOff,
  Sparkles,
  RotateCcw,
  AlertTriangle,
  Trash2,
  ShieldCheck,
  Plus,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  Lock,
  Unlock,
  Download,
  ExternalLink,
  Layers,
  Camera,
  BookOpen,
  SlidersHorizontal,
  ChevronRight,
  ChevronDown,
  Maximize2,
  Smartphone,
  Activity,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { ThemeToggle } from "@/components/theme-toggle";
import { CustomModelSelect, getDefaultModel } from "@/components/CustomModelSelect";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type PastReportItem = {
  job_id: string;
  domain: string;
  created_at: number;
  has_final_report?: boolean;
  has_site_audit?: boolean;
};

type SiteAuditPayload = {
  available: boolean;
  resolved?: { brand_name?: string; canonical_url?: string; root_domain?: string };
  detected_martech_stack?: string[];
  automated_friction_flags?: string[];
  pages?: {
    role?: string;
    url?: string;
    status_code?: number;
    latency_ms?: number;
    title?: string;
    cta_count?: number;
    form_count?: number;
    waf_gated?: boolean;
  }[];
  visual_ux_critique?: string;
  screenshots?: {
    label: string;
    filename: string;
    data_url: string;
  }[];
};

type TocItem = {
  id: string;
  numLabel: string;
  shortTitle: string;
  fullTitle: string;
};

const QUICK_TARGETS = [
  { label: "cal.com", value: "https://cal.com" },
  { label: "linear.app", value: "https://linear.app" },
  { label: "loom.com", value: "https://www.loom.com" },
  { label: "stripe.com", value: "https://stripe.com" },
];

const COPILOT_STARTER_PROMPTS = [
  "Give me a crisp 5-bullet CEO executive summary.",
  "Turn Growth Signal #1 into an actionable A/B experiment spec.",
  "Stress-test the revenue leak assumptions in Section 4.",
  "Write a punchier 45-word cold email hook for Signal #1.",
];

function formatDomainTitle(raw: string): string {
  if (!raw) return "Untitled Audit";
  return raw
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split("/")[0]
    .replace(/_/g, ".");
}

function derivePipelineTelemetry(logs: string, status: string, hasReport: boolean) {
  const lower = logs || "";
  const secMatches = [...lower.matchAll(/Target:\s*(?:Section|SECTION)\s*(\d+)/g)];
  const draftedMatches = [...lower.matchAll(/\[SECTION WRITING\]\s*Drafted\s*(?:Section|SECTION)\s*(\d+)/g)];
  const currentSec = secMatches.length > 0 ? Number(secMatches[secMatches.length - 1][1]) : 0;
  const completedSecs = draftedMatches.length;

  const hasSite = /\[SITE INSPECTOR\]/.test(lower);
  const hasVoc = /\[MOBILE INTEL\]|\[VOC REVIEW INTEL\]|\[APP REVIEWS\]/.test(lower);
  const hasHyp = /\[HYPOTHESIS PLANNING\]|\[RAG KNOWLEDGE VAULT\]/.test(lower);
  const hasAudit = /\[AUDIT & VERIFICATION\]|\[REPORT COMPLETE\]/.test(lower);

  let activeStep = 0;
  if (status === "completed") {
    activeStep = 5;
  } else if (hasAudit) {
    activeStep = 4;
  } else if (currentSec >= 1 || hasReport) {
    activeStep = 3;
  } else if (hasHyp) {
    activeStep = 2;
  } else if (hasVoc) {
    activeStep = 1;
  } else if (hasSite) {
    activeStep = 0;
  }

  let pct = 8;
  if (status === "completed") {
    pct = 100;
  } else if (hasAudit) {
    pct = 94;
  } else if (completedSecs > 0 || currentSec > 0) {
    pct = Math.min(90, 26 + Math.max(completedSecs, Math.max(0, currentSec - 1)) * 9);
  } else if (hasHyp) {
    pct = 22;
  } else if (hasVoc) {
    pct = 15;
  }

  return {
    activeStep,
    currentSec: Math.min(7, currentSec || completedSecs),
    completedSecs: Math.min(7, completedSecs),
    pct,
  };
}

export default function Home() {
  // Core Form & Auth State
  const [url, setUrl] = useState("");
  const [playStore, setPlayStore] = useState("");
  const [appStore, setAppStore] = useState("");
  const [context, setContext] = useState("");
  const [showAdvancedInputs, setShowAdvancedInputs] = useState(false);

  const [accessCode, setAccessCode] = useState("");
  const [showAccessCode, setShowAccessCode] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [isVerifyingKey, setIsVerifyingKey] = useState(false);
  const [accessCodeError, setAccessCodeError] = useState(false);

  const [aiModel, setAiModel] = useState("gemini-3.6-flash");
  const [reasoningEffort, setReasoningEffort] = useState<"low" | "medium" | "high">("high");
  const [deletedModels, setDeletedModels] = useState<string[]>([]);
  const [failedModel, setFailedModel] = useState<string | null>(null);
  const [isModelNotFoundError, setIsModelNotFoundError] = useState(false);
  const [connectionErrorDetail, setConnectionErrorDetail] = useState<string | null>(null);

  // Shell & Navigation State
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isCopilotOpen, setIsCopilotOpen] = useState(true);
  const [historyFilter, setHistoryFilter] = useState("");
  const [pastReports, setPastReports] = useState<PastReportItem[]>([]);
  const [activeTocId, setActiveTocId] = useState<string>("sec-1");

  // Job & Telemetry State
  const [status, setStatus] = useState<"idle" | "running" | "completed" | "error" | "failed">("idle");
  const [isStartingAnalysis, setIsStartingAnalysis] = useState(false);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [activeTargetLabel, setActiveTargetLabel] = useState<string>("");
  const [liveLogs, setLiveLogs] = useState<string>("");
  const [report, setReport] = useState<string>("");
  const [isLogsOpen, setIsLogsOpen] = useState(false);
  const [isSiteAuditOpen, setIsSiteAuditOpen] = useState(true);
  const [siteAudit, setSiteAudit] = useState<SiteAuditPayload | null>(null);
  const [lightboxShot, setLightboxShot] = useState<{ label: string; data_url: string } | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);

  // Credits State
  const [aiCredits, setAiCredits] = useState<{
    remaining: number;
    total: number;
    formatted: string;
    formatted_detailed?: string;
    daily?: { used: number; total: number; remaining: number };
    monthly?: { used: number; total: number; remaining: number };
  } | null>(null);
  const [isAiCallActive, setIsAiCallActive] = useState(false);
  const [isUpdatingCredits, setIsUpdatingCredits] = useState(false);
  const [creditsConsumed, setCreditsConsumed] = useState<number | null>(null);
  const [formattedConsumed, setFormattedConsumed] = useState<string | null>(null);

  // Copilot Chat & Selection State
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatContext, setChatContext] = useState("");
  const [selectedTextSnippet, setSelectedTextSnippet] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [selectionRect, setSelectionRect] = useState<{ top: number; left: number } | null>(null);
  const [selectedText, setSelectedText] = useState("");

  const logsEndRef = useRef<HTMLDivElement>(null);
  const reportRef = useRef<HTMLDivElement>(null);
  const reportScrollRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const triggerAccessCodeError = useCallback(() => {
    setIsUnlocked(false);
    setAccessCodeError(false);
    setTimeout(() => setAccessCodeError(true), 10);
  }, []);

  const fetchAiCredits = useCallback(async (codeToUse?: string) => {
    const code = (codeToUse ?? accessCode).trim();
    if (!code) return false;
    setIsUpdatingCredits(true);
    try {
      const res = await fetch("/api/aiCredits", {
        headers: { "x-access-code": code },
      });
      if (res.status === 401) {
        return false;
      }
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && data.success) {
          setAiCredits(data);
        }
        return true;
      }
      return res.status !== 401;
    } catch {
      return false;
    } finally {
      setIsUpdatingCredits(false);
    }
  }, [accessCode]);

  const fetchPastReports = useCallback(async (codeToUse?: string, silent = true) => {
    const code = (codeToUse ?? accessCode).trim();
    if (!code) return;
    try {
      const res = await fetch("/api/reports", {
        headers: { "x-access-code": code },
      });
      if (res.status === 401) {
        if (!silent) triggerAccessCodeError();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setPastReports(data);
        }
        setIsUnlocked(true);
        localStorage.setItem("steward_access_code", code);
      }
    } catch (e) {
      console.error("Failed fetching reports:", e);
    }
  }, [accessCode, triggerAccessCodeError]);

  const fetchSiteAudit = useCallback(async (targetJobId: string, codeToUse?: string) => {
    const code = (codeToUse ?? accessCode).trim();
    if (!code || !targetJobId) return;
    try {
      const res = await fetch(`/api/reports/${targetJobId}/site-audit`, {
        headers: { "x-access-code": code },
      });
      if (res.ok) {
        const data: SiteAuditPayload = await res.json();
        setSiteAudit(data.available ? data : null);
      }
    } catch {
      setSiteAudit(null);
    }
  }, [accessCode]);

  // Initial Hydrate
  useEffect(() => {
    const savedDeleted = localStorage.getItem("steward_deleted_models");
    let localDeleted: string[] = [];
    if (savedDeleted) {
      try {
        localDeleted = JSON.parse(savedDeleted);
        setDeletedModels(localDeleted);
      } catch {}
    }

    fetch("/api/deletedModels")
      .then((res) => res.json())
      .then((serverDeleted: string[]) => {
        if (Array.isArray(serverDeleted) && serverDeleted.length > 0) {
          const merged = Array.from(new Set([...localDeleted, ...serverDeleted]));
          setDeletedModels(merged);
          localStorage.setItem("steward_deleted_models", JSON.stringify(merged));
        }
      })
      .catch(() => {});

    const savedModel = localStorage.getItem("steward_ai_model");
    if (savedModel) {
      const cleanModel = savedModel.includes("/") ? savedModel.split("/").pop()! : savedModel;
      if (!localDeleted.includes(cleanModel)) {
        setAiModel(cleanModel);
      } else {
        setAiModel(getDefaultModel(localDeleted));
      }
    }

    const savedCode = localStorage.getItem("steward_access_code");
    if (savedCode) {
      setAccessCode(savedCode);
      void (async () => {
        const ok = await fetchAiCredits(savedCode);
        if (ok) {
          setIsUnlocked(true);
          void fetchPastReports(savedCode, true);
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-open logs while running and no report sections yet
  useEffect(() => {
    if (status === "running" && !report) {
      setIsLogsOpen(true);
    } else if (status === "completed") {
      setIsLogsOpen(false);
    }
  }, [status, report]);

  // Auto-scroll live logs
  useEffect(() => {
    if (isLogsOpen && logsEndRef.current?.parentElement) {
      const container = logsEndRef.current.parentElement;
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    }
  }, [liveLogs, isLogsOpen]);

  // Auto-scroll chat
  useEffect(() => {
    if (chatEndRef.current?.parentElement) {
      const container = chatEndRef.current.parentElement;
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    }
  }, [chatMessages]);

  const handleModelChange = (model: string) => {
    setAiModel(model);
    localStorage.setItem("steward_ai_model", model);
  };

  const handleUnlockWorkspace = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = accessCode.trim();
    if (!trimmed) {
      triggerAccessCodeError();
      return false;
    }
    setIsVerifyingKey(true);
    setAccessCodeError(false);
    try {
      const res = await fetch("/api/aiCredits", {
        headers: { "x-access-code": trimmed },
      });
      if (res.status === 401) {
        triggerAccessCodeError();
        return false;
      }
      const data = await res.json().catch(() => null);
      if (data && data.success) {
        setAiCredits(data);
      }
      localStorage.setItem("steward_access_code", trimmed);
      setIsUnlocked(true);
      await fetchPastReports(trimmed, true);
      return true;
    } catch {
      triggerAccessCodeError();
      return false;
    } finally {
      setIsVerifyingKey(false);
    }
  };

  const startAnalysis = async (modelOverride?: string) => {
    if (!url.trim()) return;
    const code = accessCode.trim();
    if (!code) {
      triggerAccessCodeError();
      return;
    }

    const chosenModel = modelOverride || aiModel;
    setIsStartingAnalysis(true);
    setLiveLogs("");
    setReport("");
    setSiteAudit(null);
    setChatMessages([]);
    setChatContext("");
    setIsAiCallActive(false);
    setFailedModel(null);
    setIsModelNotFoundError(false);
    setConnectionErrorDetail(null);
    setActiveTargetLabel(formatDomainTitle(url));

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-access-code": code,
        },
        body: JSON.stringify({
          url: url.trim(),
          play_store_url: playStore.trim(),
          app_store_url: appStore.trim(),
          additional_info: context.trim(),
          model: chosenModel,
          reasoning_effort: reasoningEffort,
        }),
      });

      setIsStartingAnalysis(false);

      if (res.status === 401) {
        triggerAccessCodeError();
        return;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        setConnectionErrorDetail(
          errText ? `HTTP ${res.status}: ${errText.slice(0, 180)}` : `Backend returned HTTP ${res.status}`
        );
        setStatus("error");
        return;
      }

      localStorage.setItem("steward_access_code", code);
      setIsUnlocked(true);

      const data = await res.json();
      if (!data?.job_id) {
        setConnectionErrorDetail("Invalid response from analysis engine (missing job ID).");
        setStatus("error");
        return;
      }

      setIsGeneratingReport(true);
      setStatus("running");
      setJobId(data.job_id);
      setCreditsConsumed(null);
      setFormattedConsumed(null);

      if (data.ai_credits && data.ai_credits.success) {
        setAiCredits(data.ai_credits);
      } else {
        void fetchAiCredits(code);
      }
      void fetchPastReports(code, true);
    } catch (error) {
      setIsStartingAnalysis(false);
      setConnectionErrorDetail(
        error instanceof Error ? error.message : "Network error reaching analysis engine."
      );
      setStatus("error");
    }
  };

  // Poll Running Audit Status
  useEffect(() => {
    if (status !== "running" || !jobId) return;

    let siteAuditFetchedDuringRun = false;
    const checkStatus = async () => {
      try {
        const res = await fetch(`/api/status/${jobId}`, {
          headers: { "x-access-code": accessCode },
        });
        if (res.status === 401) {
          setStatus("error");
          return;
        }
        const data = await res.json();
        if (data.live_logs) {
          setLiveLogs(data.live_logs);
          if (!siteAuditFetchedDuringRun && data.live_logs.includes("[SITE INSPECTOR] Audited")) {
            siteAuditFetchedDuringRun = true;
            void fetchSiteAudit(jobId);
          }
        }
        if (data.final_report) setReport(data.final_report);
        if (data.credits_consumed !== undefined && data.credits_consumed !== null) {
          setCreditsConsumed(data.credits_consumed);
        }
        if (data.formatted_consumed) {
          setFormattedConsumed(data.formatted_consumed);
        }
        if (data.ai_call_made) {
          setIsAiCallActive(true);
        }

        if (data.status === "failed") {
          setStatus("failed");
          setIsAiCallActive(false);
          const failed = data.failed_model || aiModel;
          setFailedModel(failed);
          const isNotFound =
            data.error_type === "model_not_found" ||
            Boolean(
              data.live_logs &&
                /not found|does not exist|404|model_not_found|unsupported model/i.test(data.live_logs)
            );
          setIsModelNotFoundError(isNotFound);
          return;
        }

        if (data.status === "completed" || data.status === "stopped") {
          setStatus("completed");
          setIsAiCallActive(false);
          void fetchSiteAudit(jobId);
          void fetchAiCredits(accessCode);
          void fetchPastReports(accessCode, true);
          setTimeout(() => void fetchAiCredits(accessCode), 1500);
        }
      } catch (e) {
        console.error(e);
      }
    };

    void checkStatus();
    const interval = setInterval(checkStatus, 2800);
    return () => clearInterval(interval);
  }, [jobId, status, accessCode, aiModel, fetchAiCredits, fetchPastReports, fetchSiteAudit]);

  const stopAnalysis = async () => {
    if (!jobId) return;
    try {
      await fetch(`/api/stop/${jobId}`, {
        method: "POST",
        headers: { "x-access-code": accessCode },
      });
      setStatus("completed");
      setIsAiCallActive(false);
      void fetchAiCredits(accessCode);
      void fetchPastReports(accessCode, true);
    } catch (e) {
      console.error(e);
    }
  };

  const resetToComposer = () => {
    setStatus("idle");
    setJobId(null);
    setReport("");
    setLiveLogs("");
    setSiteAudit(null);
    setIsGeneratingReport(false);
    setIsAiCallActive(false);
    setCreditsConsumed(null);
    setFormattedConsumed(null);
    setFailedModel(null);
    setIsModelNotFoundError(false);
    setConnectionErrorDetail(null);
    setChatMessages([]);
    setChatContext("");
    setIsMobileSidebarOpen(false);
  };

  const viewPastReport = async (item: PastReportItem) => {
    setIsMobileSidebarOpen(false);
    setIsGeneratingReport(false);
    setIsAiCallActive(false);
    setCreditsConsumed(null);
    setFormattedConsumed(null);
    setJobId(item.job_id);
    setActiveTargetLabel(formatDomainTitle(item.domain || item.job_id));
    setStatus("running");
    setLiveLogs("");
    setReport("");
    setSiteAudit(null);
    setChatMessages([]);
    setChatContext("");

    try {
      const [statusRes] = await Promise.all([
        fetch(`/api/status/${item.job_id}`, {
          headers: { "x-access-code": accessCode },
        }),
        fetchSiteAudit(item.job_id),
      ]);

      if (statusRes.status === 401) {
        triggerAccessCodeError();
        setStatus("idle");
        return;
      }
      const data = await statusRes.json();
      if (data.live_logs) setLiveLogs(data.live_logs);
      if (data.final_report) setReport(data.final_report);
      if (data.credits_consumed !== undefined && data.credits_consumed !== null) {
        setCreditsConsumed(data.credits_consumed);
      }
      if (data.formatted_consumed) {
        setFormattedConsumed(data.formatted_consumed);
      }
      setStatus(data.status === "running" ? "running" : "completed");
    } catch {
      setStatus("error");
    }
  };

  const deleteReport = async (e: React.MouseEvent, jobIdToDelete: string) => {
    e.stopPropagation();
    if (!confirm("Delete this saved growth audit permanently?")) return;
    try {
      const res = await fetch(`/api/reports/${jobIdToDelete}`, {
        method: "DELETE",
        headers: { "x-access-code": accessCode },
      });
      if (res.ok) {
        setPastReports((prev) => prev.filter((r) => r.job_id !== jobIdToDelete));
        if (jobId === jobIdToDelete) {
          resetToComposer();
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteModel = async (modelId: string) => {
    const updated = Array.from(new Set([...deletedModels, modelId]));
    setDeletedModels(updated);
    localStorage.setItem("steward_deleted_models", JSON.stringify(updated));
    fetch("/api/deleteModel", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-access-code": accessCode,
      },
      body: JSON.stringify({ model: modelId }),
    }).catch(() => {});

    if (aiModel === modelId || failedModel === modelId) {
      const fallback = getDefaultModel(updated);
      setAiModel(fallback);
      localStorage.setItem("steward_ai_model", fallback);
    }
  };

  const handleRestoreModels = async () => {
    setDeletedModels([]);
    localStorage.removeItem("steward_deleted_models");
    fetch("/api/restoreModels", {
      method: "POST",
      headers: { "x-access-code": accessCode },
    }).catch(() => {});
  };

  // Extract Table of Contents + Report Metrics + Rendered Markdown
  const { renderedReport, tocItems, wordCount, citationCount } = useMemo(() => {
    if (!report) {
      return { renderedReport: null, tocItems: [] as TocItem[], wordCount: 0, citationCount: 0 };
    }

    const footnoteRegex = /<span class="footnote" data-source-id="([^"]+)">(.*?)<\/span>/g;
    const allCites = report.match(footnoteRegex) || [];
    const plainWords = report
      .replace(/<[^>]+>/g, " ")
      .split(/\s+/)
      .filter(Boolean).length;

    const hasMultipleH1 = (report.match(/^#\s+/gm) || []).length >= 3;
    const rawSections = hasMultipleH1 ? report.split(/(?=\n#\s)/) : report.split(/(?=\n#{1,2}\s)/);

    const extractedToc: TocItem[] = [];
    let finalMarkdown = "";

    rawSections.forEach((sec, idx) => {
      const headingMatch = sec.match(/^\s*#{1,2}\s+(.+)$/m);
      const secId = `sec-${idx + 1}`;
      if (headingMatch) {
        const rawHeading = headingMatch[1].replace(/\*+/g, "").trim();
        const secNumMatch = rawHeading.match(/SECTION\s*(\d+)\s*:\s*(.*)/i);
        const isAppendix = /APPENDIX/i.test(rawHeading);
        const numLabel = secNumMatch
          ? String(secNumMatch[1]).padStart(2, "0")
          : isAppendix
          ? "APX"
          : String(idx + 1).padStart(2, "0");
        const cleanLabel = secNumMatch
          ? secNumMatch[2].split("(")[0].trim()
          : isAppendix
          ? "Verified Evidence Ledger"
          : rawHeading;

        extractedToc.push({
          id: secId,
          numLabel,
          shortTitle: cleanLabel.length > 34 ? cleanLabel.slice(0, 34) + "…" : cleanLabel,
          fullTitle: rawHeading,
        });
      }

      const sectionFootnotes: { id: string; content: string; num: number }[] = [];
      let lastSourceId: string | null = null;
      let localCounter = 1;

      const anchoredSection = headingMatch
        ? sec.replace(
            /^\s*(#{1,2})\s+(.+)$/m,
            (_, hashes, titleTxt) => `<div id="${secId}" class="scroll-mt-6"></div>\n\n${hashes} ${titleTxt}`
          )
        : sec;

      const processedSection = anchoredSection.replace(footnoteRegex, (_match, id, content) => {
        let displayContent = content;
        if (id === lastSourceId) {
          displayContent = "<i>Ibid.</i>";
        } else {
          lastSourceId = id;
        }
        const currentNum = localCounter;
        sectionFootnotes.push({ id, content: displayContent, num: currentNum });
        localCounter++;
        return `<sup class="text-emerald-600 dark:text-emerald-400 font-mono text-[10px] font-semibold ml-0.5 select-none">[${currentNum}]</sup>`;
      });

      finalMarkdown += processedSection;

      if (sectionFootnotes.length > 0) {
        finalMarkdown +=
          '\n\n<div class="not-prose mt-6 mb-10 rounded-xl border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-zinc-900/50 p-4 print:bg-transparent print:border-t print:border-x-0 print:border-b-0 print:rounded-none print:px-0">\n';
        finalMarkdown +=
          '<div class="text-[10px] font-mono uppercase tracking-widest font-semibold text-zinc-400 dark:text-zinc-500 mb-2">Section Grounded Sources</div>\n';
        finalMarkdown += '<div class="space-y-1 text-xs text-zinc-600 dark:text-zinc-400">\n';
        sectionFootnotes.forEach((fn) => {
          finalMarkdown += `<div><span class="font-mono font-semibold text-emerald-700 dark:text-emerald-400 mr-1.5">[${fn.num}]</span>${fn.content} <span class="font-mono text-[10px] text-zinc-400 dark:text-zinc-600">(${fn.id})</span></div>\n`;
        });
        finalMarkdown += "</div></div>\n\n";
      }
    });

    const node = (
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        components={{
          table: ({ ...props }) => (
            <div className="not-prose w-full overflow-x-auto my-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 shadow-2xs print:overflow-visible print:border-zinc-300">
              <table className="w-full text-left border-collapse text-xs md:text-[13px] leading-relaxed" {...props} />
            </div>
          ),
          th: ({ ...props }) => (
            <th
              className="bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 font-semibold text-zinc-900 dark:text-zinc-100 border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider print:bg-zinc-100 print:text-black"
              {...props}
            />
          ),
          td: ({ ...props }) => (
            <td
              className="px-3.5 py-2.5 border-b border-zinc-100 dark:border-zinc-800/70 text-zinc-700 dark:text-zinc-300 align-top print:text-black print:border-zinc-200"
              {...props}
            />
          ),
          pre: ({ ...props }) => (
            <pre
              className="not-prose my-5 p-4 rounded-xl bg-zinc-950 text-zinc-200 border border-zinc-800 overflow-x-auto text-xs leading-relaxed font-mono shadow-inner print:bg-zinc-100 print:text-zinc-900 print:border-zinc-300"
              {...props}
            />
          ),
          h1: ({ ...props }) => (
            <h1
              className="text-xl md:text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 mt-10 first:mt-1 mb-4 pb-3 border-b border-zinc-200 dark:border-zinc-800 print:break-before-page first:print:break-before-auto"
              {...props}
            />
          ),
          blockquote: ({ ...props }) => (
            <blockquote
              className="border-l-2 border-emerald-500 pl-4 py-1 my-4 bg-emerald-500/5 rounded-r-lg text-zinc-700 dark:text-zinc-300 not-italic"
              {...props}
            />
          ),
        }}
      >
        {finalMarkdown}
      </ReactMarkdown>
    );

    return {
      renderedReport: node,
      tocItems: extractedToc,
      wordCount: plainWords,
      citationCount: allCites.length,
    };
  }, [report]);

  const scrollToSection = (secId: string) => {
    setActiveTocId(secId);
    const el = document.getElementById(secId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // Text Selection Tooltip for Highlight-to-Chat
  const handleMouseUp = () => {
    setTimeout(() => {
      const selection = window.getSelection();
      const text = selection?.toString().trim();
      if (selection && text && text.length > 8 && reportRef.current?.contains(selection.anchorNode)) {
        const range = selection.getRangeAt(0);
        let rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0 && range.startContainer.parentElement) {
          rect = range.startContainer.parentElement.getBoundingClientRect();
        }
        let left = rect.left + rect.width / 2;
        const top = Math.max(56, rect.top - 42);
        if (reportRef.current) {
          const rRect = reportRef.current.getBoundingClientRect();
          left = Math.max(rRect.left + 90, Math.min(rRect.right - 90, left));
        }
        setSelectionRect({ top, left });
        setSelectedText(text);
      } else {
        setSelectionRect(null);
        setSelectedText("");
      }
    }, 10);
  };

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest(".steward-selection-tooltip")) return;
      if (!window.getSelection()?.toString().trim()) {
        setSelectionRect(null);
      }
    };
    window.addEventListener("mousedown", handleClick);
    return () => window.removeEventListener("mousedown", handleClick);
  }, []);

  const extractSectionForContext = (selectedStr: string) => {
    if (!report) return selectedStr;
    const idx = report.indexOf(selectedStr.slice(0, 40));
    if (idx === -1) return selectedStr;
    const start = Math.max(0, idx - 1200);
    const end = Math.min(report.length, idx + 1800);
    return report.slice(start, end);
  };

  const handleAskFollowUp = () => {
    if (!selectedText) return;
    setIsCopilotOpen(true);
    setChatContext(extractSectionForContext(selectedText));
    setSelectedTextSnippet(
      selectedText.length > 90 ? selectedText.slice(0, 90) + "…" : selectedText
    );
    setSelectionRect(null);
    window.getSelection()?.removeAllRanges();
    setSelectedText("");
    setTimeout(() => document.getElementById("steward-chat-input")?.focus(), 80);
  };

  const editMessage = (index: number) => {
    const msgToEdit = chatMessages[index];
    if (msgToEdit.role !== "user") return;
    setChatMessages(chatMessages.slice(0, index));
    let originalText = msgToEdit.content;
    if (originalText.startsWith("> ")) {
      const parts = originalText.split("\n\n");
      if (parts.length > 1) {
        const snippet = parts[0].slice(2);
        setChatContext(snippet);
        setSelectedTextSnippet(snippet.length > 90 ? snippet.slice(0, 90) + "…" : snippet);
        originalText = parts.slice(1).join("\n\n");
      }
    }
    setChatInput(originalText);
    setTimeout(() => document.getElementById("steward-chat-input")?.focus(), 20);
  };

  const sendChatMessage = async (e?: React.FormEvent, promptOverride?: string) => {
    e?.preventDefault();
    const rawPrompt = (promptOverride ?? chatInput).trim();
    if (!rawPrompt && !chatContext) return;

    const userMsgContent = rawPrompt || "Explain the commercial impact and next steps for this.";
    const displayMsgContent = chatContext
      ? `> ${selectedTextSnippet}\n\n${userMsgContent}`
      : userMsgContent;

    // Fallback to smart condensed report context when no text is explicitly highlighted
    const effectiveContext =
      chatContext ||
      (report
        ? report.length > 18000
          ? `${report.slice(0, 10000)}\n\n...[MIDDLE CONDENSED]...\n\n${report.slice(-8000)}`
          : report
        : "");

    const newMessages: ChatMessage[] = [
      ...chatMessages,
      { role: "user", content: displayMsgContent },
    ];
    setChatMessages(newMessages);
    setChatInput("");
    setIsChatLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-access-code": accessCode,
        },
        body: JSON.stringify({
          messages: newMessages,
          context: effectiveContext,
          model: aiModel,
          reasoning_effort: reasoningEffort,
        }),
      });

      if (res.status === 401) {
        setChatMessages((prev) => [
          ...prev,
          { role: "assistant", content: "Session locked. Please verify your Access Code." },
        ]);
        setIsChatLoading(false);
        return;
      }

      if (!res.body) throw new Error("No response stream");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();

      setIsChatLoading(false);
      setChatMessages((prev) => [...prev, { role: "assistant", content: "" }]);

      let done = false;
      while (!done) {
        const { value, done: doneReading } = await reader.read();
        done = doneReading;
        const chunk = decoder.decode(value);
        if (chunk) {
          setChatMessages((prev) => {
            const updated = [...prev];
            const lastIdx = updated.length - 1;
            updated[lastIdx] = {
              ...updated[lastIdx],
              content: updated[lastIdx].content + chunk,
            };
            return updated;
          });
        }
      }
    } catch {
      setChatMessages((prev) => [
        ...prev,
        { role: "assistant", content: "Unable to complete response. Please retry." },
      ]);
    } finally {
      setIsChatLoading(false);
      setChatContext("");
      setSelectedTextSnippet("");
    }
  };

  const handleCopyMarkdown = () => {
    if (!report) return;
    navigator.clipboard.writeText(report);
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 2000);
  };

  const filteredHistory = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    if (!q) return pastReports;
    return pastReports.filter(
      (r) =>
        (r.domain || "").toLowerCase().includes(q) ||
        (r.job_id || "").toLowerCase().includes(q)
    );
  }, [pastReports, historyFilter]);

  const pipeline = useMemo(
    () => derivePipelineTelemetry(liveLogs, status, Boolean(report)),
    [liveLogs, status, report]
  );

  const PIPELINE_STEPS = [
    { label: "Site & Vision", sub: "DOM + Viewports" },
    { label: "Reviews & VoC", sub: "Entity-Matched" },
    { label: "RAG Vault", sub: "100 Cases • 14 PDFs" },
    {
      label: "Synthesis",
      sub: pipeline.currentSec > 0 ? `Section ${pipeline.currentSec}/7` : "7 Sections",
    },
    { label: "Citation Audit", sub: "Code-Verified" },
  ];

  // Shared Sidebar Content (Desktop Rail & Mobile Drawer)
  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-zinc-50/90 dark:bg-zinc-950 border-r border-zinc-200/80 dark:border-zinc-800/80 select-none">
      {/* Brand Bar */}
      <div className="h-13 px-3.5 flex items-center justify-between border-b border-zinc-200/70 dark:border-zinc-800/70 shrink-0">
        <button
          type="button"
          onClick={resetToComposer}
          className="flex items-center gap-2.5 cursor-pointer group"
        >
          <div className="w-7 h-7 rounded-lg bg-zinc-900 dark:bg-zinc-100 flex items-center justify-center shadow-2xs">
            <img
              src="/logo.png"
              alt="Steward"
              className="w-4 h-4 object-contain invert dark:invert-0"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-bold tracking-tight text-sm text-zinc-950 dark:text-zinc-50">
              STEWARD
            </span>
            <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
              v5.0
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setIsSidebarOpen(false);
            setIsMobileSidebarOpen(false);
          }}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70 transition-colors cursor-pointer"
          title="Collapse sidebar"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* Primary New Audit CTA */}
      <div className="p-3 shrink-0">
        <button
          type="button"
          onClick={resetToComposer}
          className="w-full h-9 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 font-semibold text-xs flex items-center justify-between transition-all shadow-2xs cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Plus className="w-3.5 h-3.5" />
            New Forensic Audit
          </span>
          <span className="text-[10px] font-mono opacity-60">v5</span>
        </button>
      </div>

      {/* Scrollable Middle: Active Report TOC + Past Audits */}
      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-5">
        {/* Live Document Outline when viewing a report */}
        {(status === "running" || status === "completed") && tocItems.length > 0 && (
          <div className="space-y-1">
            <div className="px-2 py-1 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-zinc-400 dark:text-zinc-500 font-semibold">
              <span>Report Outline</span>
              <span>{tocItems.length} sec</span>
            </div>
            <div className="space-y-0.5">
              {tocItems.map((item) => {
                const isActive = activeTocId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => scrollToSection(item.id)}
                    title={item.fullTitle}
                    className={`w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center gap-2 transition-colors cursor-pointer ${
                      isActive
                        ? "bg-zinc-200/80 dark:bg-zinc-800/90 text-zinc-950 dark:text-zinc-100 font-medium"
                        : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/40 dark:hover:bg-zinc-900 hover:text-zinc-900 dark:hover:text-zinc-200"
                    }`}
                  >
                    <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400 shrink-0 w-6">
                      {item.numLabel}
                    </span>
                    <span className="truncate">{item.shortTitle}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Audit Archive */}
        <div className="space-y-2">
          <div className="px-2 flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 dark:text-zinc-500 font-semibold">
              Audit Archive
            </span>
            {isUnlocked && (
              <span className="text-[10px] font-mono text-zinc-400 dark:text-zinc-600">
                {pastReports.length}
              </span>
            )}
          </div>

          {!isUnlocked ? (
            <form
              onSubmit={handleUnlockWorkspace}
              className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 space-y-2"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                <Lock className="w-3 h-3 text-zinc-400" />
                <span>Unlock History &amp; Credits</span>
              </div>
              <input
                type="password"
                placeholder="Enter Access Code"
                value={accessCode}
                onChange={(e) => {
                  setAccessCode(e.target.value);
                  setAccessCodeError(false);
                }}
                className="w-full h-8 px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={isVerifyingKey || !accessCode.trim()}
                className="w-full h-7 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isVerifyingKey ? "Verifying..." : "Unlock Workspace"}
              </button>
            </form>
          ) : (
            <>
              {pastReports.length > 4 && (
                <div className="relative px-1">
                  <Search className="w-3 h-3 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Filter audits..."
                    value={historyFilter}
                    onChange={(e) => setHistoryFilter(e.target.value)}
                    className="w-full h-7 pl-7 pr-2 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs text-zinc-800 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
                  />
                </div>
              )}

              {filteredHistory.length === 0 ? (
                <div className="px-2 py-6 text-center text-xs text-zinc-400 dark:text-zinc-600">
                  No saved audits found.
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filteredHistory.map((r) => {
                    const isCurrent = jobId === r.job_id;
                    const cleanName = formatDomainTitle(r.domain || r.job_id);
                    return (
                      <div
                        key={r.job_id}
                        onClick={() => viewPastReport(r)}
                        className={`group flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                          isCurrent
                            ? "bg-zinc-200/90 dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 font-medium"
                            : "text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/50 dark:hover:bg-zinc-900"
                        }`}
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate">{cleanName}</span>
                            {r.has_site_audit && (
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                                title="Includes Live Site & Vision Audit"
                              />
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500 mt-0.5">
                            {new Date(r.created_at * 1000).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                            })}{" "}
                            · {r.job_id}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => deleteReport(e, r.job_id)}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/10 text-zinc-400 hover:text-rose-500 transition-all cursor-pointer"
                          title="Delete report"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Sidebar Footer: Gateway Credit Telemetry & Theme */}
      <div className="p-3 border-t border-zinc-200/70 dark:border-zinc-800/70 flex items-center justify-between gap-2 shrink-0">
        {isUnlocked ? (
          <div
            className="flex items-center gap-2 min-w-0 flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs"
            title={
              aiCredits?.monthly
                ? `Daily: $${aiCredits.daily?.remaining.toFixed(2)} / $${aiCredits.daily?.total.toFixed(2)}\nMonthly: $${aiCredits.monthly?.remaining.toFixed(2)} / $${aiCredits.monthly?.total.toFixed(2)}`
                : "Gateway Quota Balance"
            }
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isAiCallActive || isUpdatingCredits ? "bg-emerald-500 animate-ping" : "bg-emerald-500"
              }`}
            />
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">Credits</span>
            <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 ml-auto">
              {aiCredits?.formatted ||
                (aiCredits?.remaining !== undefined ? `$${aiCredits.remaining.toFixed(2)}` : "—")}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsUnlocked(false);
                localStorage.removeItem("steward_access_code");
              }}
              title="Lock session / change access code"
              className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer ml-0.5"
            >
              <Unlock className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <div className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 px-1 truncate">
            Session Locked
          </div>
        )}
        <ThemeToggle />
      </div>
    </div>
  );

  return (
    <main className="h-screen max-h-screen w-full overflow-hidden flex bg-studio-canvas text-zinc-900 dark:text-zinc-100 selection:bg-emerald-500/20 print:h-auto print:max-h-none print:overflow-visible print:block">
      {/* Floating Highlight-to-Copilot Action Pill */}
      <div
        className={`steward-selection-tooltip fixed z-50 -translate-x-1/2 transition-all duration-150 print:hidden ${
          selectionRect ? "opacity-100 scale-100" : "opacity-0 scale-95 pointer-events-none"
        }`}
        style={{
          top: selectionRect?.top ?? 0,
          left: selectionRect?.left ?? 0,
        }}
      >
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            handleAskFollowUp();
          }}
          className="flex items-center gap-1.5 bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold text-xs px-3 py-1.5 rounded-full shadow-xl border border-zinc-800 dark:border-zinc-200 cursor-pointer hover:scale-[1.02] transition-transform"
        >
          <Sparkles className="w-3 h-3 text-emerald-400 dark:text-emerald-600" />
          Ask Steward
        </button>
      </div>

      {/* Screenshot Lightbox Modal */}
      <AnimatePresence>
        {lightboxShot && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightboxShot(null)}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-10 print:hidden"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="max-w-5xl w-full bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
            >
              <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-mono text-zinc-200">
                  <Camera className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{lightboxShot.label}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLightboxShot(null)}
                  className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-auto p-4 bg-zinc-900/60 flex justify-center">
                <img
                  src={lightboxShot.data_url}
                  alt={lightboxShot.label}
                  className="max-h-[78vh] w-auto rounded-lg border border-zinc-800 shadow-lg"
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden md:block shrink-0 h-full transition-all duration-200 print:hidden ${
          isSidebarOpen ? "w-66" : "w-0 overflow-hidden"
        }`}
      >
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      <AnimatePresence>
        {isMobileSidebarOpen && (
          <div className="fixed inset-0 z-40 md:hidden flex print:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileSidebarOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            />
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: "spring", damping: 28, stiffness: 320 }}
              className="relative w-72 max-w-[85vw] h-full z-10"
            >
              {renderSidebarContent()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Central Workspace Column */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden print:h-auto print:overflow-visible">
        {/* Top Workspace Header */}
        <header className="h-13 px-4 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/75 dark:bg-zinc-950/75 backdrop-blur-md flex items-center justify-between gap-3 shrink-0 print:hidden z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            {!isSidebarOpen && (
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className="hidden md:flex p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer"
                title="Expand sidebar"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="md:hidden p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
              title="Open menu"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>

            {status === "idle" ? (
              <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Growth Forensics Studio
                </span>
                <span className="hidden sm:inline text-zinc-300 dark:text-zinc-700">/</span>
                <span className="hidden sm:inline font-mono text-[11px]">
                  Autonomous Live-Site &amp; Multimodal RAG Engine
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-semibold text-sm text-zinc-950 dark:text-zinc-50 truncate">
                  {activeTargetLabel || formatDomainTitle(url)}
                </span>

                {status === "running" ? (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>
                      {pipeline.currentSec > 0
                        ? `Drafting Sec ${pipeline.currentSec}/7`
                        : "Investigating"}
                    </span>
                  </span>
                ) : status === "completed" ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 shrink-0">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    <span>Verified Audit</span>
                  </span>
                ) : null}

                {jobId && (
                  <span className="hidden lg:inline font-mono text-[11px] text-zinc-400 dark:text-zinc-500">
                    #{jobId}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-2 shrink-0">
            {(status === "running" || status === "completed") && (
              <>
                {wordCount > 0 && (
                  <div className="hidden xl:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-zinc-100/80 dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                    <span>{wordCount.toLocaleString()} words</span>
                    <span className="text-zinc-300 dark:text-zinc-700">·</span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {citationCount} cites
                    </span>
                  </div>
                )}

                {(status === "completed" || creditsConsumed !== null) &&
                  (formattedConsumed || creditsConsumed !== null) && (
                    <div
                      className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100/80 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-[11px] font-mono"
                      title="AI Gateway Spend for this Audit"
                    >
                      <span className="text-zinc-500">Spend</span>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {formattedConsumed ||
                          (creditsConsumed !== null ? `$${Number(creditsConsumed).toFixed(2)}` : "$0.00")}
                      </span>
                    </div>
                  )}

                {status === "running" && (
                  <button
                    type="button"
                    onClick={stopAnalysis}
                    className="h-8 px-2.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/25 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Stop</span>
                  </button>
                )}

                {report && (
                  <button
                    type="button"
                    onClick={handleCopyMarkdown}
                    className="h-8 px-2.5 rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Copy raw Markdown"
                  >
                    {copiedMd ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span className="hidden sm:inline">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-zinc-400" />
                        <span className="hidden sm:inline">Markdown</span>
                      </>
                    )}
                  </button>
                )}

                {status === "completed" && report && (
                  <button
                    type="button"
                    onClick={() => {
                      const oldTitle = document.title;
                      document.title = `Steward Growth Audit — ${activeTargetLabel || url || "Report"}`;
                      window.print();
                      document.title = oldTitle;
                    }}
                    className="h-8 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                )}

                <CustomModelSelect
                  value={aiModel}
                  onChange={handleModelChange}
                  deletedModels={deletedModels}
                  onDeleteModel={handleDeleteModel}
                  onRestoreModels={handleRestoreModels}
                />

                <button
                  type="button"
                  onClick={() => setIsCopilotOpen(!isCopilotOpen)}
                  className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isCopilotOpen
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
                      : "bg-white dark:bg-zinc-900 border-zinc-200/80 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  }`}
                  title="Toggle Ask Steward Copilot"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Copilot</span>
                </button>
              </>
            )}

            {!isSidebarOpen && <ThemeToggle />}
          </div>
        </header>

        {/* IDLE MODE: Single-Step Command Deck Composer */}
        {status === "idle" && (
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-8 md:py-12 print:hidden">
            <div className="max-w-3xl mx-auto space-y-8">
              {/* Editorial Header */}
              <div className="space-y-3 text-center sm:text-left">
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-zinc-900/5 dark:bg-white/5 border border-zinc-200 dark:border-zinc-800 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>Live Product Crawler · Vision UX · 100+ RAG Cases · 14 Playbooks</span>
                </div>
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 leading-[1.15]">
                  Uncover hidden revenue leaks across any live product.
                </h1>
                <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
                  Enter a product URL or brand name. Steward crawls key funnel &amp; pricing pages,
                  inspects desktop and mobile viewports via Vision AI, and synthesizes a
                  code-verified 7-section executive growth audit.
                </p>
              </div>

              {/* Unified Command Deck Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void startAnalysis();
                }}
                className="rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 shadow-xl shadow-zinc-950/5 dark:shadow-black/30 overflow-visible transition-all"
              >
                {/* URL Input Area */}
                <div className="p-4 sm:p-5 space-y-3">
                  <label className="block text-[11px] font-mono uppercase tracking-wider font-semibold text-zinc-400 dark:text-zinc-500">
                    Target Product URL or Brand
                  </label>
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800/90 border border-zinc-200/70 dark:border-zinc-700/70 flex items-center justify-center shrink-0">
                      <Globe className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <input
                      required
                      type="text"
                      placeholder="https://cal.com, https://linear.app, or Brand Name..."
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      className="w-full bg-transparent text-base sm:text-lg font-medium text-zinc-950 dark:text-zinc-50 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none"
                    />
                  </div>

                  {/* Quick Sample Pills + Advanced Toggle */}
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800/70">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-zinc-400 dark:text-zinc-500 mr-1">Try:</span>
                      {QUICK_TARGETS.map((qt) => (
                        <button
                          key={qt.value}
                          type="button"
                          onClick={() => setUrl(qt.value)}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-mono border transition-colors cursor-pointer ${
                            url === qt.value
                              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
                              : "bg-zinc-50 dark:bg-zinc-950/60 border-zinc-200/80 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700"
                          }`}
                        >
                          {qt.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowAdvancedInputs(!showAdvancedInputs)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>App Links &amp; Focus Context</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          showAdvancedInputs ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  </div>

                  {/* Collapsible Optional Inputs */}
                  <AnimatePresence initial={false}>
                    {showAdvancedInputs && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18 }}
                        className="overflow-hidden"
                      >
                        <div className="pt-3 space-y-3 border-t border-zinc-100 dark:border-zinc-800/70">
                          <div className="grid sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400 flex items-center justify-between">
                                <span>Google Play Store URL</span>
                                <span className="text-[10px] font-mono text-zinc-400">
                                  Auto-detected if blank
                                </span>
                              </label>
                              <input
                                type="url"
                                placeholder="https://play.google.com/store/apps/..."
                                value={playStore}
                                onChange={(e) => setPlayStore(e.target.value)}
                                className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400 flex items-center justify-between">
                                <span>Apple App Store URL</span>
                                <span className="text-[10px] font-mono text-zinc-400">
                                  Auto-detected if blank
                                </span>
                              </label>
                              <input
                                type="url"
                                placeholder="https://apps.apple.com/us/app/..."
                                value={appStore}
                                onChange={(e) => setAppStore(e.target.value)}
                                className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                              Strategic Context / Hypothesis Focus (Optional)
                            </label>
                            <textarea
                              rows={2}
                              placeholder="e.g., Focus on self-serve PLG activation, enterprise demo conversion, or annual plan upgrade mix..."
                              value={context}
                              onChange={(e) => setContext(e.target.value)}
                              className="w-full p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500 resize-none"
                            />
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Bottom Action & Engine Bar */}
                <div className="px-4 sm:px-5 py-3 bg-zinc-50/90 dark:bg-zinc-950/70 border-t border-zinc-200/80 dark:border-zinc-800 rounded-b-2xl flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <CustomModelSelect
                      value={aiModel}
                      onChange={handleModelChange}
                      deletedModels={deletedModels}
                      onDeleteModel={handleDeleteModel}
                      onRestoreModels={handleRestoreModels}
                      align="left"
                    />

                    {/* Reasoning Depth Selector */}
                    <div
                      className="h-8 p-0.5 rounded-lg bg-zinc-200/70 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center text-[11px] font-mono"
                      title="Model Reasoning Effort"
                    >
                      {(["low", "medium", "high"] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setReasoningEffort(lvl)}
                          className={`px-2 py-1 rounded-md capitalize transition-all cursor-pointer ${
                            reasoningEffort === lvl
                              ? "bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-100 font-semibold shadow-2xs"
                              : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300"
                          }`}
                        >
                          {lvl === "medium" ? "Med" : lvl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    {!isUnlocked ? (
                      <div className="relative flex-1 sm:w-44">
                        <input
                          required
                          type={showAccessCode ? "text" : "password"}
                          placeholder="Access Code *"
                          value={accessCode}
                          onChange={(e) => {
                            setAccessCode(e.target.value);
                            setAccessCodeError(false);
                          }}
                          className={`w-full h-9 pl-3 pr-8 rounded-lg bg-white dark:bg-zinc-900 border text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none transition-all ${
                            accessCodeError
                              ? "border-rose-500 text-rose-500 animate-shake"
                              : "border-zinc-200 dark:border-zinc-800 focus:border-emerald-500"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowAccessCode(!showAccessCode)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                        >
                          {showAccessCode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    ) : (
                      <span className="hidden md:inline-flex items-center gap-1 text-[11px] font-mono text-emerald-600 dark:text-emerald-400 mr-1">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Authorized
                      </span>
                    )}

                    <button
                      type="submit"
                      disabled={isStartingAnalysis || !url.trim()}
                      className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center gap-2 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    >
                      {isStartingAnalysis ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Launching...</span>
                        </>
                      ) : (
                        <>
                          <span>Run Forensic Audit</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>

              {accessCodeError && (
                <p className="text-xs text-rose-500 font-medium -mt-5 px-1">
                  Invalid Access Code. Please verify your workspace access key and retry.
                </p>
              )}

              {/* 4-Card Architectural Capability Grid */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  {
                    icon: Globe,
                    title: "Live Funnel Crawl",
                    desc: "Audits homepage, /pricing, /signup & /enterprise DOM, forms, SSO, CTAs, and Martech tags.",
                  },
                  {
                    icon: Camera,
                    title: "Desktop & Mobile Vision",
                    desc: "Captures 1440px & 390px Chromium viewports to detect hierarchy clutter and mobile clipping.",
                  },
                  {
                    icon: BookOpen,
                    title: "Multimodal RAG Vault",
                    desc: "100 Growth.Design/Reforge/CRO cases + 14 institutional benchmark playbooks (12k+ chunks).",
                  },
                  {
                    icon: ShieldCheck,
                    title: "Verified Citations",
                    desc: "Code-validated inline footnotes & deterministic Evidence Ledger with zero signal drift.",
                  },
                ].map((card) => {
                  const Icon = card.icon;
                  return (
                    <div
                      key={card.title}
                      className="p-4 rounded-xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white/70 dark:bg-zinc-900/50 space-y-2"
                    >
                      <div className="w-7 h-7 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center">
                        <Icon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      </div>
                      <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {card.title}
                      </h3>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                        {card.desc}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Recent Audits Quick Strip */}
              {isUnlocked && pastReports.length > 0 && (
                <div className="space-y-2.5 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono uppercase tracking-wider font-semibold text-zinc-400 dark:text-zinc-500">
                      Recent Deliverables
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-2.5">
                    {pastReports.slice(0, 3).map((r) => (
                      <button
                        key={r.job_id}
                        type="button"
                        onClick={() => viewPastReport(r)}
                        className="group p-3.5 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 hover:border-emerald-500/40 text-left transition-all flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate flex items-center gap-1.5">
                            <span>{formatDomainTitle(r.domain || r.job_id)}</span>
                            {r.has_site_audit && (
                              <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                                V5
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-400 mt-0.5">
                            {new Date(r.created_at * 1000).toLocaleDateString()} · #{r.job_id}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-emerald-500 group-hover:translate-x-0.5 transition-all shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ERROR / MODEL RECOVERY STATE */}
        {(status === "error" || status === "failed") && (
          <div className="flex-1 flex items-center justify-center p-4 print:hidden">
            <div className="max-w-md w-full rounded-2xl border border-rose-500/30 bg-white dark:bg-zinc-900 p-6 shadow-xl space-y-5">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                    {isModelNotFoundError ? "Selected Model Unavailable" : "Audit Execution Interrupted"}
                  </h3>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {isModelNotFoundError
                      ? `The gateway could not route "${failedModel || aiModel}". Hide it or switch to another verified model below.`
                      : connectionErrorDetail ||
                        "An unexpected interruption occurred during synthesis. Select an alternative model or retry."}
                  </p>
                </div>
              </div>

              {status === "failed" && (
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-500">Failed Model</span>
                    <span className="font-mono font-semibold text-rose-500">
                      {failedModel || aiModel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <CustomModelSelect
                      value={aiModel}
                      onChange={handleModelChange}
                      deletedModels={deletedModels}
                      onDeleteModel={handleDeleteModel}
                      onRestoreModels={handleRestoreModels}
                      align="left"
                    />
                    <button
                      type="button"
                      onClick={() => handleDeleteModel(failedModel || aiModel)}
                      className="h-8 px-2.5 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hide Failed
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void startAnalysis(aiModel)}
                  className="flex-1 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry Audit
                </button>
                <button
                  type="button"
                  onClick={resetToComposer}
                  className="h-9 px-4 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Back
                </button>
              </div>
            </div>
          </div>
        )}

        {/* RUNNING / COMPLETED REPORT WORKSPACE */}
        {(status === "running" || status === "completed") && (
          <div className="flex-1 min-h-0 flex overflow-hidden print:block print:h-auto print:overflow-visible">
            {/* Report + Telemetry Center Pane */}
            <div
              ref={reportScrollRef}
              className="flex-1 min-w-0 h-full overflow-y-auto px-4 sm:px-6 lg:px-10 py-6 space-y-5 print:p-0 print:overflow-visible"
            >
              {/* 5-Stage Telemetry & Live Activity Drawer */}
              <div className="max-w-4xl mx-auto rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 overflow-hidden shadow-2xs print:hidden">
                {/* Progress Bar */}
                {status === "running" && (
                  <div className="h-1 w-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${pipeline.pct}%` }}
                    />
                  </div>
                )}

                <div className="p-3 sm:px-4 flex flex-wrap items-center justify-between gap-3">
                  {/* Pipeline Steps */}
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    {PIPELINE_STEPS.map((st, idx) => {
                      const isDone = pipeline.activeStep > idx || status === "completed";
                      const isCurrent = status === "running" && pipeline.activeStep === idx;
                      return (
                        <React.Fragment key={st.label}>
                          <div
                            className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] transition-colors ${
                              isCurrent
                                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold border border-emerald-500/25"
                                : isDone
                                ? "text-zinc-700 dark:text-zinc-300 font-medium"
                                : "text-zinc-400 dark:text-zinc-600"
                            }`}
                          >
                            {isCurrent ? (
                              <Loader2 className="w-3 h-3 animate-spin text-emerald-500 shrink-0" />
                            ) : isDone ? (
                              <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                            ) : (
                              <span className="w-1.5 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 shrink-0" />
                            )}
                            <span>{st.label}</span>
                          </div>
                          {idx < PIPELINE_STEPS.length - 1 && (
                            <ChevronRight className="w-3 h-3 text-zinc-300 dark:text-zinc-700 hidden sm:block" />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsLogsOpen(!isLogsOpen)}
                    className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-[11px] font-mono text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                  >
                    <Terminal className="w-3 h-3 text-emerald-500" />
                    <span>Logs</span>
                    <ChevronDown
                      className={`w-3 h-3 transition-transform ${isLogsOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                </div>

                <AnimatePresence initial={false}>
                  {isLogsOpen && (
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: "auto" }}
                      exit={{ height: 0 }}
                      transition={{ duration: 0.16 }}
                      className="overflow-hidden border-t border-zinc-200 dark:border-zinc-800"
                    >
                      <div className="p-3.5 max-h-52 overflow-y-auto bg-zinc-950 font-mono text-[11px] leading-relaxed text-zinc-300 whitespace-pre-wrap">
                        {liveLogs || "Initializing Steward V5.0 autonomous research loop..."}
                        <div ref={logsEndRef} />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Live Target-Site Forensics & Viewport Captures Card (When Available) */}
              {siteAudit?.available && (
                <div className="max-w-4xl mx-auto rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 overflow-hidden shadow-2xs print:hidden">
                  <button
                    type="button"
                    onClick={() => setIsSiteAuditOpen(!isSiteAuditOpen)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-6 h-6 rounded-md bg-emerald-500/10 flex items-center justify-center shrink-0">
                        <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      </div>
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Live Crawled Surfaces &amp; Vision UX Captures
                      </span>
                      <span className="text-[11px] font-mono text-zinc-400 hidden sm:inline">
                        {siteAudit.pages?.length || 0} pages ·{" "}
                        {siteAudit.screenshots?.length || 0} viewports
                      </span>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-zinc-400 transition-transform ${
                        isSiteAuditOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  <AnimatePresence initial={false}>
                    {isSiteAuditOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18 }}
                        className="overflow-hidden border-t border-zinc-100 dark:border-zinc-800/80"
                      >
                        <div className="p-4 space-y-4">
                          {/* Crawled URLs + Martech Stack */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {siteAudit.pages?.map((p, i) => (
                              <a
                                key={i}
                                href={p.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 text-[11px] font-mono text-zinc-700 dark:text-zinc-300 hover:border-emerald-500/50 transition-colors"
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                <span className="uppercase text-[10px] text-zinc-400">
                                  {p.role?.replace(/_/g, " ")}:
                                </span>
                                <span className="truncate max-w-[180px]">
                                  {p.url?.replace(/^https?:\/\//, "")}
                                </span>
                                {p.latency_ms ? (
                                  <span className="text-[10px] text-zinc-400">
                                    {Math.round(p.latency_ms)}ms
                                  </span>
                                ) : null}
                                <ExternalLink className="w-2.5 h-2.5 text-zinc-400" />
                              </a>
                            ))}

                            {siteAudit.detected_martech_stack?.map((tool) => (
                              <span
                                key={tool}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/8 border border-emerald-500/20 text-[11px] font-mono text-emerald-700 dark:text-emerald-400"
                              >
                                <Activity className="w-2.5 h-2.5" />
                                {tool}
                              </span>
                            ))}
                          </div>

                          {/* Captured Viewport Thumbnails */}
                          {siteAudit.screenshots && siteAudit.screenshots.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              {siteAudit.screenshots.map((shot) => (
                                <button
                                  key={shot.filename}
                                  type="button"
                                  onClick={() => setLightboxShot(shot)}
                                  className="group relative rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 overflow-hidden text-left cursor-pointer hover:border-emerald-500/50 transition-all"
                                >
                                  <div className="h-32 w-full overflow-hidden bg-zinc-900 flex items-start justify-center">
                                    <img
                                      src={shot.data_url}
                                      alt={shot.label}
                                      className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                                    />
                                  </div>
                                  <div className="px-3 py-2 flex items-center justify-between text-[11px] font-mono text-zinc-600 dark:text-zinc-400 border-t border-zinc-200/70 dark:border-zinc-800">
                                    <span className="truncate flex items-center gap-1.5">
                                      {shot.filename.includes("mobile") ? (
                                        <Smartphone className="w-3 h-3 text-emerald-500 shrink-0" />
                                      ) : (
                                        <Camera className="w-3 h-3 text-emerald-500 shrink-0" />
                                      )}
                                      {shot.label}
                                    </span>
                                    <Maximize2 className="w-3 h-3 text-zinc-400 group-hover:text-emerald-500 shrink-0" />
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}

              {/* Executive Deliverable Document Sheet */}
              <article
                ref={reportRef}
                onMouseUp={handleMouseUp}
                className="max-w-4xl mx-auto rounded-2xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-[#111113] shadow-sm px-6 sm:px-10 md:px-12 py-8 md:py-10 print:shadow-none print:border-none print:p-0 print:max-w-none"
              >
                {/* Print-Only Cover Header */}
                <div className="print-banner hidden print:flex bg-zinc-950 text-white p-7 rounded-xl mb-8 items-end justify-between border-b-4 border-emerald-500">
                  <div className="flex items-center gap-4">
                    <img src="/logo.png" alt="Steward" className="w-10 h-10 object-contain invert" />
                    <div>
                      <div className="text-2xl font-bold tracking-tight">STEWARD®</div>
                      <div className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 mt-0.5">
                        Autonomous Growth &amp; Revenue Forensics Report
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold">{activeTargetLabel || url || "Target Audit"}</div>
                    <div className="text-[10px] font-mono text-zinc-400 mt-0.5">
                      {new Date().toLocaleDateString("en-US", {
                        month: "long",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </div>
                  </div>
                </div>

                {report ? (
                  <div className="steward-prose prose prose-sm md:prose-base prose-zinc dark:prose-invert max-w-none">
                    {renderedReport}
                  </div>
                ) : (
                  <div className="py-24 flex flex-col items-center justify-center text-center space-y-4">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-emerald-500" />
                    </div>
                    <div className="space-y-1 max-w-sm">
                      <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        Inspecting live funnel &amp; triangulating RAG vault...
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                        Section 1 will stream here automatically as soon as live DOM forensics,
                        viewport screenshots, and customer review checks complete.
                      </p>
                    </div>
                  </div>
                )}
              </article>
            </div>

            {/* Collapsible Right "Ask Steward" Executive Copilot Drawer */}
            <AnimatePresence initial={false}>
              {isCopilotOpen && (
                <motion.aside
                  initial={{ width: 0, opacity: 0 }}
                  animate={{ width: 372, opacity: 1 }}
                  exit={{ width: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="hidden lg:flex flex-col h-full shrink-0 border-l border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-950 overflow-hidden print:hidden"
                >
                  <div className="h-12 px-4 border-b border-zinc-200/70 dark:border-zinc-800/70 flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-md bg-emerald-500/10 flex items-center justify-center">
                        <Bot className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      </div>
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        Steward Copilot
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsCopilotOpen(false)}
                      className="p-1 rounded-md text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                      title="Close Copilot"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {chatMessages.length === 0 ? (
                      <div className="h-full flex flex-col justify-between py-2">
                        <div className="space-y-2 text-center my-auto px-2">
                          <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center mx-auto">
                            <Sparkles className="w-4 h-4 text-emerald-500" />
                          </div>
                          <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                            Interrogate this audit
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            Highlight any sentence or table in the report to quote it directly, or
                            run a one-click executive action below.
                          </p>
                        </div>

                        {report && (
                          <div className="space-y-1.5 pt-4">
                            <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 px-1">
                              Quick Actions
                            </div>
                            {COPILOT_STARTER_PROMPTS.map((sp) => (
                              <button
                                key={sp}
                                type="button"
                                onClick={() => void sendChatMessage(undefined, sp)}
                                className="w-full text-left px-3 py-2 rounded-lg border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 hover:border-emerald-500/40 text-xs text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                              >
                                {sp}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      chatMessages.map((msg, i) => (
                        <div
                          key={i}
                          className={`group flex flex-col gap-1 ${
                            msg.role === "user" ? "items-end" : "items-start"
                          }`}
                        >
                          <div
                            className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed prose prose-xs ${
                              msg.role === "user"
                                ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 rounded-br-xs prose-invert dark:prose-zinc"
                                : "bg-zinc-100/80 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 rounded-bl-xs dark:prose-invert"
                            }`}
                          >
                            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>
                              {msg.content}
                            </ReactMarkdown>
                          </div>
                          <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity px-1">
                            <button
                              type="button"
                              onClick={() => navigator.clipboard.writeText(msg.content)}
                              className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 rounded cursor-pointer"
                              title="Copy"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                            {msg.role === "user" && i >= chatMessages.length - 2 && (
                              <button
                                type="button"
                                onClick={() => editMessage(i)}
                                className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 rounded cursor-pointer"
                                title="Edit"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}

                    {isChatLoading && (
                      <div className="flex justify-start">
                        <div className="bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl rounded-bl-xs px-3 py-2 flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
                          <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse [animation-delay:0.15s]" />
                          <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse [animation-delay:0.3s]" />
                        </div>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  {/* Copilot Input Footer */}
                  <div className="p-3 border-t border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950 space-y-2 shrink-0">
                    {chatContext && (
                      <div className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-800 dark:text-emerald-300">
                        <span className="line-clamp-2">
                          <strong className="font-semibold">Selection:</strong> &ldquo;
                          {selectedTextSnippet}&rdquo;
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setChatContext("");
                            setSelectedTextSnippet("");
                          }}
                          className="text-emerald-600 dark:text-emerald-400 hover:opacity-80 shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <form onSubmit={(e) => void sendChatMessage(e)} className="flex items-center gap-2">
                      <input
                        id="steward-chat-input"
                        type="text"
                        placeholder={
                          chatContext ? "Ask about selected text..." : "Ask follow-up on report..."
                        }
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        disabled={isChatLoading}
                        className="flex-1 h-9 px-3 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="submit"
                        disabled={isChatLoading || (!chatInput.trim() && !chatContext)}
                        className="h-9 w-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 flex items-center justify-center disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  </div>
                </motion.aside>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </main>
  );
}
