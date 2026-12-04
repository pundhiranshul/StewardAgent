"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  ArrowUp,
  Loader2,
  Check,
  Copy,
  Pencil,
  Eye,
  EyeOff,
  RotateCcw,
  Trash2,
  Plus,
  X,
  ChevronDown,
  ExternalLink,
  MessageSquare,
  Download,
  Lock,
  LockOpen,
  FolderOpen,
  Upload,
  ShieldAlert,
} from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { CustomModelSelect, getDefaultModel } from "@/components/CustomModelSelect";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";

type PendingAuthAction = "none" | "start_audit" | "open_audits";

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
  in_progress?: boolean;
  resolved?: { brand_name?: string; canonical_url?: string; root_domain?: string };
  detected_martech_stack?: string[];
  login_wall_detected?: boolean;
  login_gated_urls?: string[];
  waf_gated_urls?: string[];
  pages?: {
    role?: string;
    url?: string;
    status_code?: number;
    latency_ms?: number;
    waf_gated?: boolean;
    login_wall?: boolean;
    user_provided?: boolean;
  }[];
  screenshots?: {
    label: string;
    filename: string;
    data_url: string;
  }[];
};

type UserScreenshotAttachment = {
  label: string;
  data_url: string;
};

type UserHtmlAttachment = {
  label: string;
  url: string;
  html: string;
};

type TocItem = {
  id: string;
  numLabel: string;
  shortTitle: string;
  fullTitle: string;
};

const SAMPLE_DOMAINS = ["cal.com", "linear.app", "stripe.com"];

const STARTER_QUESTIONS = [
  "Summarize the top three revenue leaks in plain language.",
  "Turn the highest-conviction signal into an A/B test spec.",
  "Stress-test the assumptions behind the pricing critique.",
];

function StewardMark({ className = "w-7 h-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 88" fill="none" aria-hidden="true" className={className}>
      <path
        d="M48 10L86 78H10L48 10Z"
        stroke="currentColor"
        strokeWidth="6.5"
        strokeMiterlimit="10"
      />
      <circle cx="48" cy="54" r="15" fill="var(--color-signal-fill)" />
    </svg>
  );
}

function compressImageFile(file: File, maxWidth = 1600): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Read failed"));
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const img = new Image();
      img.onerror = () => resolve(dataUrl);
      img.onload = () => {
        if (img.width <= maxWidth && file.size < 450_000) {
          resolve(dataUrl);
          return;
        }
        const scale = Math.min(1, maxWidth / Math.max(1, img.width));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function cleanDomain(raw: string): string {
  if (!raw) return "Report";
  return raw
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split("/")[0]
    .replace(/_/g, ".");
}

function deriveStatusLine(logs: string, status: string): string {
  if (status === "completed") return "Completed";
  const secMatches = [...(logs || "").matchAll(/Target:\s*(?:Section|SECTION)\s*(\d+)/g)];
  if (secMatches.length > 0) {
    const n = secMatches[secMatches.length - 1][1];
    return `Drafting section ${n} of 7…`;
  }
  if (/\[AUDIT & VERIFICATION\]/.test(logs)) return "Checking citations against source ledger…";
  if (/\[HYPOTHESIS PLANNING\]|\[RAG KNOWLEDGE VAULT\]/.test(logs))
    return "Matching funnel evidence against case library…";
  if (/\[MOBILE INTEL\]|\[VOC REVIEW INTEL\]/.test(logs)) return "Reading customer reviews…";
  if (/\[SITE INSPECTOR\]/.test(logs)) return "Capturing live pages and viewports…";
  return "Starting audit…";
}

export default function Home() {
  // Inputs & Auth
  const [url, setUrl] = useState("");
  const [playStore, setPlayStore] = useState("");
  const [appStore, setAppStore] = useState("");
  const [context, setContext] = useState("");
  const [userScreenshots, setUserScreenshots] = useState<UserScreenshotAttachment[]>([]);
  const [userHtmlSnapshots, setUserHtmlSnapshots] = useState<UserHtmlAttachment[]>([]);
  const [showContextFields, setShowContextFields] = useState(false);
  const [reasoningEffort, setReasoningEffort] = useState<"medium" | "high">("high");

  const [accessCode, setAccessCode] = useState("");
  const [showAccessCode, setShowAccessCode] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [accessCodeError, setAccessCodeError] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [pendingAuthAction, setPendingAuthAction] = useState<PendingAuthAction>("none");

  const [aiModel, setAiModel] = useState("gemini-3.6-flash");
  const [deletedModels, setDeletedModels] = useState<string[]>([]);
  const [failedModel, setFailedModel] = useState<string | null>(null);
  const [isModelNotFoundError, setIsModelNotFoundError] = useState(false);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  // Drawers
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [showInspectorDrawer, setShowInspectorDrawer] = useState(false);
  const [showLogsDrawer, setShowLogsDrawer] = useState(false);

  // Reports & Active Run
  const [pastReports, setPastReports] = useState<PastReportItem[]>([]);
  const [status, setStatus] = useState<"idle" | "running" | "completed" | "error" | "failed">("idle");
  const [isStarting, setIsStarting] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [activeTitle, setActiveTitle] = useState("");
  const [liveLogs, setLiveLogs] = useState("");
  const [report, setReport] = useState("");
  const [siteAudit, setSiteAudit] = useState<SiteAuditPayload | null>(null);
  const [lightboxShot, setLightboxShot] = useState<{ label: string; data_url: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Quota
  const [creditsFormatted, setCreditsFormatted] = useState<string | null>(null);
  const [consumedFormatted, setConsumedFormatted] = useState<string | null>(null);

  // Follow-up Chat
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatContext, setChatContext] = useState("");
  const [selectedSnippet, setSelectedSnippet] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [selectionRect, setSelectionRect] = useState<{ top: number; left: number } | null>(null);
  const [selectedText, setSelectedText] = useState("");

  const reportRef = useRef<HTMLDivElement>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  const openAuthModal = useCallback((intent: PendingAuthAction = "none") => {
    setPendingAuthAction(intent);
    setAccessCodeError(false);
    setIsAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    if (isUnlocking) return;
    setIsAuthModalOpen(false);
    setAccessCodeError(false);
    setPendingAuthAction("none");
  }, [isUnlocking]);

  const lockSession = useCallback(() => {
    setIsUnlocked(false);
    setAccessCode("");
    setShowAccessCode(false);
    setAccessCodeError(false);
    localStorage.removeItem("steward_access_code");
  }, []);

  useEffect(() => {
    if (!isAuthModalOpen) return;
    const raf = requestAnimationFrame(() => {
      codeInputRef.current?.focus();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isUnlocking) {
        setIsAuthModalOpen(false);
        setAccessCodeError(false);
        setPendingAuthAction("none");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isAuthModalOpen, isUnlocking]);

  const triggerCodeError = useCallback((intent: PendingAuthAction = "none") => {
    setIsUnlocked(false);
    localStorage.removeItem("steward_access_code");
    setPendingAuthAction(intent);
    setIsAuthModalOpen(true);
    setAccessCodeError(false);
    setTimeout(() => {
      setAccessCodeError(true);
      codeInputRef.current?.focus();
    }, 10);
  }, []);

  const fetchCredits = useCallback(
    async (codeOverride?: string) => {
      const code = (codeOverride ?? accessCode).trim();
      if (!code) return false;
      try {
        const res = await fetch("/api/aiCredits", { headers: { "x-access-code": code } });
        if (res.status === 401) return false;
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.success) {
            setCreditsFormatted(
              data.formatted || (data.remaining !== undefined ? `$${data.remaining.toFixed(2)}` : null)
            );
          }
          return true;
        }
        return res.status !== 401;
      } catch {
        return false;
      }
    },
    [accessCode]
  );

  const fetchHistory = useCallback(
    async (codeOverride?: string): Promise<"ok" | "unauthorized" | "error"> => {
      const code = (codeOverride ?? accessCode).trim();
      if (!code) return "unauthorized";
      try {
        const res = await fetch("/api/reports", { headers: { "x-access-code": code } });
        if (res.status === 401) return "unauthorized";
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) setPastReports(data);
          setIsUnlocked(true);
          localStorage.setItem("steward_access_code", code);
          return "ok";
        }
        return "error";
      } catch {
        return "error";
      }
    },
    [accessCode]
  );

  const fetchSiteAudit = useCallback(
    async (targetJobId: string, codeOverride?: string) => {
      const code = (codeOverride ?? accessCode).trim();
      if (!code || !targetJobId) return;
      try {
        const res = await fetch(`/api/reports/${targetJobId}/site-audit`, {
          headers: { "x-access-code": code },
        });
        if (res.ok) {
          const data: SiteAuditPayload = await res.json();
          if (data.available) setSiteAudit(data);
        }
      } catch {}
    },
    [accessCode]
  );

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      await Promise.resolve();
      if (cancelled) return;

      let localDeleted: string[] = [];
      const savedDeleted = localStorage.getItem("steward_deleted_models");
      if (savedDeleted) {
        try {
          localDeleted = JSON.parse(savedDeleted);
          setDeletedModels(localDeleted);
        } catch {}
      }

      const savedModel = localStorage.getItem("steward_ai_model");
      if (savedModel) {
        const clean = savedModel.includes("/") ? savedModel.split("/").pop()! : savedModel;
        setAiModel(!localDeleted.includes(clean) ? clean : getDefaultModel(localDeleted));
      }

      fetch("/api/deletedModels")
        .then((r) => r.json())
        .then((serverDeleted: string[]) => {
          if (!cancelled && Array.isArray(serverDeleted) && serverDeleted.length > 0) {
            const merged = Array.from(new Set([...localDeleted, ...serverDeleted]));
            setDeletedModels(merged);
            localStorage.setItem("steward_deleted_models", JSON.stringify(merged));
          }
        })
        .catch(() => {});

      const savedCode = localStorage.getItem("steward_access_code");
      if (savedCode) {
        setAccessCode(savedCode);
        setIsUnlocking(true);
        const histStatus = await fetchHistory(savedCode);
        if (!cancelled) setIsUnlocking(false);
        if (!cancelled && histStatus === "ok") {
          void fetchCredits(savedCode);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (showLogsDrawer && logsEndRef.current?.parentElement) {
      const c = logsEndRef.current.parentElement;
      c.scrollTo({ top: c.scrollHeight, behavior: "smooth" });
    }
  }, [liveLogs, showLogsDrawer]);

  useEffect(() => {
    if (chatEndRef.current?.parentElement) {
      const c = chatEndRef.current.parentElement;
      c.scrollTo({ top: c.scrollHeight, behavior: "smooth" });
    }
  }, [chatMessages]);

  const handleModelChange = (m: string) => {
    setAiModel(m);
    localStorage.setItem("steward_ai_model", m);
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = accessCode.trim();
    if (!code || isUnlocking) return;
    setIsUnlocking(true);
    setAccessCodeError(false);
    try {
      const histStatus = await fetchHistory(code);
      if (histStatus !== "ok") {
        triggerCodeError(pendingAuthAction);
        return;
      }
      setIsUnlocked(true);
      localStorage.setItem("steward_access_code", code);
      const nextAction = pendingAuthAction;
      setPendingAuthAction("none");
      setIsAuthModalOpen(false);
      void fetchCredits(code);

      if (nextAction === "open_audits") {
        setIsSidebarOpen(true);
      } else if (nextAction === "start_audit") {
        if (url.trim()) {
          void startAudit(undefined, code);
        } else {
          requestAnimationFrame(() => urlInputRef.current?.focus());
        }
      } else if (status === "idle" && !url.trim()) {
        requestAnimationFrame(() => urlInputRef.current?.focus());
      }
    } finally {
      setIsUnlocking(false);
    }
  };

  const attachCaptureFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    for (const file of arr) {
      if (file.type.startsWith("image/")) {
        try {
          const dataUrl = await compressImageFile(file);
          setUserScreenshots((prev) =>
            prev.length >= 6 ? prev : [...prev, { label: file.name || `Screen ${prev.length + 1}`, data_url: dataUrl }]
          );
        } catch {}
      } else if (file.name.endsWith(".html") || file.name.endsWith(".htm") || file.type === "text/html") {
        try {
          const text = await file.text();
          setUserHtmlSnapshots((prev) =>
            prev.length >= 3
              ? prev
              : [
                  ...prev,
                  {
                    label: file.name.replace(/\.html?$/i, "") || `Page ${prev.length + 1}`,
                    url: url.trim() || "https://user-browser-capture.local",
                    html: text.slice(0, 2_500_000),
                  },
                ]
          );
        } catch {}
      }
    }
  };

  const handleCapturePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      await attachCaptureFiles(pastedFiles);
    }
  };

  const startAudit = async (modelOverride?: string, codeOverride?: string) => {
    const target = url.trim();
    const effectiveUnlocked = Boolean(codeOverride) || isUnlocked;
    const code = (codeOverride ?? accessCode).trim();
    if (!effectiveUnlocked || !code) {
      openAuthModal(target ? "start_audit" : "none");
      return;
    }
    if (!target) {
      urlInputRef.current?.focus();
      return;
    }

    setIsStarting(true);
    setLiveLogs("");
    setReport("");
    setSiteAudit(null);
    setConsumedFormatted(null);
    setChatMessages([]);
    setChatContext("");
    setFailedModel(null);
    setIsModelNotFoundError(false);
    setErrorDetail(null);
    setShowInspectorDrawer(true);
    setShowLogsDrawer(false);
    setActiveTitle(cleanDomain(target));

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-access-code": code,
        },
        body: JSON.stringify({
          url: target,
          play_store_url: playStore.trim(),
          app_store_url: appStore.trim(),
          additional_info: context.trim(),
          model: modelOverride || aiModel,
          reasoning_effort: reasoningEffort,
          user_screenshots: userScreenshots,
          user_html_snapshots: userHtmlSnapshots,
        }),
      });

      setIsStarting(false);

      if (res.status === 401) {
        triggerCodeError("start_audit");
        return;
      }

      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        setErrorDetail(txt ? `HTTP ${res.status}: ${txt.slice(0, 160)}` : `HTTP ${res.status}`);
        setStatus("error");
        return;
      }

      localStorage.setItem("steward_access_code", code);
      setIsUnlocked(true);

      const data = await res.json();
      if (!data?.job_id) {
        setErrorDetail("No job identifier returned by the server.");
        setStatus("error");
        return;
      }

      setJobId(data.job_id);
      setStatus("running");
      if (data.ai_credits?.formatted) setCreditsFormatted(data.ai_credits.formatted);
      void fetchHistory(code);
    } catch (err) {
      setIsStarting(false);
      setErrorDetail(
        err instanceof Error
          ? err.message
          : "Unable to reach the server. Check your connection and try again."
      );
      setStatus("error");
    }
  };

  useEffect(() => {
    if (status !== "running" || !jobId) return;

    const poll = async () => {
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
          if (data.live_logs.includes("[SITE INSPECTOR]")) {
            void fetchSiteAudit(jobId);
          }
        }
        if (data.final_report) setReport(data.final_report);
        if (data.formatted_consumed) setConsumedFormatted(data.formatted_consumed);

        if (data.status === "failed") {
          setStatus("failed");
          const failed = data.failed_model || aiModel;
          setFailedModel(failed);
          setIsModelNotFoundError(
            data.error_type === "model_not_found" ||
              Boolean(
                data.live_logs &&
                  /not found|does not exist|404|model_not_found|unsupported model/i.test(data.live_logs)
              )
          );
          return;
        }

        if (data.status === "completed" || data.status === "stopped") {
          setStatus("completed");
          void fetchSiteAudit(jobId);
          void fetchCredits(accessCode);
          void fetchHistory(accessCode);
        }
      } catch {}
    };

    void poll();
    const id = setInterval(poll, 2800);
    return () => clearInterval(id);
  }, [status, jobId, accessCode, aiModel, fetchCredits, fetchHistory, fetchSiteAudit]);

  const stopRun = async () => {
    if (!jobId) return;
    try {
      await fetch(`/api/stop/${jobId}`, {
        method: "POST",
        headers: { "x-access-code": accessCode },
      });
      setStatus("completed");
      void fetchCredits(accessCode);
      void fetchHistory(accessCode);
    } catch {}
  };

  const resetHome = () => {
    setStatus("idle");
    setJobId(null);
    setReport("");
    setLiveLogs("");
    setSiteAudit(null);
    setConsumedFormatted(null);
    setChatMessages([]);
    setChatContext("");
    setIsChatOpen(false);
    setShowInspectorDrawer(false);
    setShowLogsDrawer(false);
  };

  const openReport = async (item: PastReportItem) => {
    setIsSidebarOpen(false);
    setJobId(item.job_id);
    setActiveTitle(cleanDomain(item.domain || item.job_id));
    setStatus("running");
    setReport("");
    setLiveLogs("");
    setSiteAudit(null);
    setConsumedFormatted(null);
    setChatMessages([]);
    setChatContext("");
    setShowInspectorDrawer(false);
    setShowLogsDrawer(false);

    try {
      const [res] = await Promise.all([
        fetch(`/api/status/${item.job_id}`, { headers: { "x-access-code": accessCode } }),
        fetchSiteAudit(item.job_id),
      ]);
      if (res.status === 401) {
        triggerCodeError();
        setStatus("idle");
        return;
      }
      const data = await res.json();
      if (data.live_logs) setLiveLogs(data.live_logs);
      if (data.final_report) setReport(data.final_report);
      if (data.formatted_consumed) setConsumedFormatted(data.formatted_consumed);
      setStatus(data.status === "running" ? "running" : "completed");
    } catch {
      setStatus("error");
    }
  };

  const deleteReport = async (e: React.MouseEvent, idToDelete: string) => {
    e.stopPropagation();
    if (!confirm("Delete this report?")) return;
    try {
      const res = await fetch(`/api/reports/${idToDelete}`, {
        method: "DELETE",
        headers: { "x-access-code": accessCode },
      });
      if (res.ok) {
        setPastReports((prev) => prev.filter((r) => r.job_id !== idToDelete));
        if (jobId === idToDelete) resetHome();
      }
    } catch {}
  };

  const handleDeleteModel = (modelId: string) => {
    const updated = Array.from(new Set([...deletedModels, modelId]));
    setDeletedModels(updated);
    localStorage.setItem("steward_deleted_models", JSON.stringify(updated));
    fetch("/api/deleteModel", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-access-code": accessCode },
      body: JSON.stringify({ model: modelId }),
    }).catch(() => {});

    if (aiModel === modelId || failedModel === modelId) {
      const next = getDefaultModel(updated);
      setAiModel(next);
      localStorage.setItem("steward_ai_model", next);
    }
  };

  const handleRestoreModels = () => {
    setDeletedModels([]);
    localStorage.removeItem("steward_deleted_models");
    fetch("/api/restoreModels", {
      method: "POST",
      headers: { "x-access-code": accessCode },
    }).catch(() => {});
  };

  // Render Editorial Markdown + Section Outline
  const { renderedReport, tocItems, wordCount, citationCount, uniqueCitationCount } = useMemo(() => {
    if (!report) {
      return {
        renderedReport: null,
        tocItems: [] as TocItem[],
        wordCount: 0,
        citationCount: 0,
        uniqueCitationCount: 0,
      };
    }

    const footnoteRegex = /<span class="footnote" data-source-id="([^"]+)">(.*?)<\/span>/g;
    const cites = report.match(footnoteRegex) || [];
    const words = report
      .replace(/<[^>]+>/g, " ")
      .split(/\s+/)
      .filter(Boolean).length;

    const hasStructuredSections = /^#\s+SECTION\s+\d+/im.test(report);
    const hasMultipleH1 = (report.match(/^#\s+/gm) || []).length >= 3;
    const rawSections = hasStructuredSections
      ? report.split(/(?=\n#\s+(?:SECTION\s+\d+|APPENDIX)\b)/i)
      : hasMultipleH1
      ? report.split(/(?=\n#\s)/)
      : report.split(/(?=\n#{1,2}\s)/);

    const toc: TocItem[] = [];
    const globalSources = new Set<string>();
    let md = "";

    rawSections.forEach((sec, idx) => {
      const headingMatch = sec.match(/^\s*#{1,2}\s+(.+)$/m);
      const secId = `sec-${idx + 1}`;
      if (headingMatch) {
        const rawHeading = headingMatch[1].replace(/\*+/g, "").trim();
        const secNumMatch = rawHeading.match(/SECTION\s*(\d+)\s*:\s*(.*)/i);
        const isAppendix = /APPENDIX/i.test(rawHeading);
        const numLabel = secNumMatch
          ? `0${secNumMatch[1]}`
          : isAppendix
          ? "A"
          : `0${idx + 1}`;
        const cleanTitle = secNumMatch
          ? secNumMatch[2].split("(")[0].trim()
          : isAppendix
          ? "Evidence & Citations"
          : rawHeading;

        toc.push({
          id: secId,
          numLabel,
          shortTitle: cleanTitle.length > 34 ? cleanTitle.slice(0, 34) + "…" : cleanTitle,
          fullTitle: cleanTitle,
        });
      }

      const seenFootnotes = new Map<string, number>();
      const sectionFootnotes: { id: string; content: string; num: number }[] = [];
      let counter = 1;

      const anchored = headingMatch
        ? sec.replace(
            /^\s*(#{1,2})\s+(.+)$/m,
            (_, hashes, titleTxt) => {
              const needsPageBreak =
                idx > 0 &&
                (hasStructuredSections || hashes === "#" || /SECTION\s*\d+|APPENDIX/i.test(titleTxt));
              return `<div id="${secId}" class="scroll-mt-20${
                needsPageBreak ? " print-section-start" : ""
              }"></div>\n\n${hashes} ${titleTxt}`;
            }
          )
        : sec;

      const processed = anchored.replace(footnoteRegex, (_m, id, content) => {
        const cleanContent = content.trim();
        const dedupKey = `${id}::${cleanContent}`;
        globalSources.add(dedupKey);
        let n = seenFootnotes.get(dedupKey);
        if (!n) {
          n = counter++;
          seenFootnotes.set(dedupKey, n);
          sectionFootnotes.push({ id, content: cleanContent, num: n });
        }
        return `<sup class="text-[var(--color-signal)] font-mono text-[12px] ml-0.5 select-none">[${n}]</sup>`;
      });

      md += processed;

      if (sectionFootnotes.length > 0) {
        md +=
          '\n\n<div class="not-prose print-footnotes mt-8 mb-12 pt-4 border-t border-[var(--color-rule)] space-y-1.5 text-[13.5px] leading-relaxed text-[var(--color-ink-3)]">\n';
        sectionFootnotes.forEach((fn) => {
          md += `<div><span class="font-mono text-[var(--color-signal)] mr-2">[${fn.num}]</span>${fn.content}</div>\n`;
        });
        md += "</div>\n\n";
      }
    });

    const element = (
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        components={{
          table: ({ ...props }) => (
            <div className="not-prose w-full overflow-x-auto my-8">
              <table
                className="w-full text-left border-collapse text-[15.5px] leading-relaxed tabular-nums"
                {...props}
              />
            </div>
          ),
          th: ({ ...props }) => (
            <th
              className="py-3 px-3.5 font-semibold text-[var(--color-ink-2)] border-b border-[var(--color-rule-strong)] whitespace-nowrap text-[14.5px]"
              {...props}
            />
          ),
          td: ({ ...props }) => (
            <td
              className="py-3.5 px-3.5 border-b border-[var(--color-rule)] text-[var(--color-ink)] align-top"
              {...props}
            />
          ),
          pre: ({ ...props }) => (
            <pre
              className="not-prose my-7 p-4.5 rounded-[14px] bg-[var(--color-paper-2)] text-[var(--color-ink)] overflow-x-auto text-[14px] leading-relaxed font-mono"
              {...props}
            />
          ),
          blockquote: ({ ...props }) => (
            <blockquote
              className="border-l-2 border-[var(--color-signal)] pl-5 my-6 text-[var(--color-ink-2)] not-italic"
              {...props}
            />
          ),
        }}
      >
        {md}
      </ReactMarkdown>
    );

    return {
      renderedReport: element,
      tocItems: toc,
      wordCount: words,
      citationCount: cites.length,
      uniqueCitationCount: globalSources.size,
    };
  }, [report]);

  // Selection Tooltip
  const handleMouseUp = () => {
    setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString().trim();
      if (sel && text && text.length > 8 && reportRef.current?.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        let rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0 && range.startContainer.parentElement) {
          rect = range.startContainer.parentElement.getBoundingClientRect();
        }
        setSelectionRect({
          top: Math.max(64, rect.top - 44),
          left: rect.left + rect.width / 2,
        });
        setSelectedText(text);
      } else {
        setSelectionRect(null);
        setSelectedText("");
      }
    }, 10);
  };

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest(".selection-ask-pill")) return;
      if (!window.getSelection()?.toString().trim()) setSelectionRect(null);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);

  const attachSelectionToChat = () => {
    if (!selectedText) return;
    setIsChatOpen(true);
    const idx = report.indexOf(selectedText.slice(0, 40));
    const slice =
      idx !== -1
        ? report.slice(Math.max(0, idx - 1200), Math.min(report.length, idx + 1600))
        : selectedText;
    setChatContext(slice);
    setSelectedSnippet(selectedText.length > 90 ? selectedText.slice(0, 90) + "…" : selectedText);
    setSelectionRect(null);
    window.getSelection()?.removeAllRanges();
    setSelectedText("");
    setTimeout(() => document.getElementById("ask-input")?.focus(), 60);
  };

  const editChatMsg = (index: number) => {
    const m = chatMessages[index];
    if (m.role !== "user") return;
    setChatMessages(chatMessages.slice(0, index));
    let txt = m.content;
    if (txt.startsWith("> ")) {
      const parts = txt.split("\n\n");
      if (parts.length > 1) {
        setChatContext(parts[0].slice(2));
        setSelectedSnippet(parts[0].slice(2, 92));
        txt = parts.slice(1).join("\n\n");
      }
    }
    setChatInput(txt);
    setTimeout(() => document.getElementById("ask-input")?.focus(), 20);
  };

  const sendChat = async (e?: React.FormEvent, override?: string) => {
    e?.preventDefault();
    const q = (override ?? chatInput).trim();
    if (!q && !chatContext) return;

    const userText = q || "Explain the commercial impact of this finding.";
    const display = chatContext ? `> ${selectedSnippet}\n\n${userText}` : userText;
    const effectiveCtx =
      chatContext ||
      (report
        ? report.length > 18000
          ? `${report.slice(0, 10000)}\n\n${report.slice(-8000)}`
          : report
        : "");

    const nextMsgs: ChatMessage[] = [...chatMessages, { role: "user", content: display }];
    setChatMessages(nextMsgs);
    setChatInput("");
    setIsChatLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-access-code": accessCode },
        body: JSON.stringify({
          messages: nextMsgs,
          context: effectiveCtx,
          model: aiModel,
          reasoning_effort: reasoningEffort,
        }),
      });
      if (!res.ok || !res.body) throw new Error("Chat failed");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      setIsChatLoading(false);
      setChatMessages((prev) => [...prev, { role: "assistant", content: "" }]);

      let done = false;
      while (!done) {
        const { value, done: d } = await reader.read();
        done = d;
        const chunk = decoder.decode(value);
        if (chunk) {
          setChatMessages((prev) => {
            const copy = [...prev];
            copy[copy.length - 1] = {
              ...copy[copy.length - 1],
              content: copy[copy.length - 1].content + chunk,
            };
            return copy;
          });
        }
      }
    } catch {
      setChatMessages((prev) => [
        ...prev,
        { role: "assistant", content: "Unable to complete reply. Check your connection and try again." },
      ]);
    } finally {
      setIsChatLoading(false);
      setChatContext("");
      setSelectedSnippet("");
    }
  };

  const copyMarkdown = () => {
    if (!report) return;
    navigator.clipboard.writeText(report);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleExportPdf = () => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    const prevTitle = document.title;
    const prevBg = root.style.backgroundColor;

    const restore = () => {
      if (wasDark) root.classList.add("dark");
      root.style.backgroundColor = prevBg;
      document.title = prevTitle;
    };

    if (wasDark) root.classList.remove("dark");
    root.style.backgroundColor = "#ffffff";
    document.title = `Steward — ${activeTitle}`;

    window.addEventListener("afterprint", restore, { once: true });
    requestAnimationFrame(() => {
      window.print();
    });
  };

  return (
    <main className="h-screen max-h-screen w-full overflow-hidden flex bg-background text-foreground selection:bg-[var(--color-signal-soft)] print:h-auto print:max-h-none print:overflow-visible print:block">
      {/* Selection Ask Pill */}
      {selectionRect && (
        <div
          className="selection-ask-pill fixed z-50 -translate-x-1/2 print:hidden"
          style={{ top: selectionRect.top, left: selectionRect.left }}
        >
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              attachSelectionToChat();
            }}
            className="pressable px-3.5 py-1.5 rounded-full bg-[var(--color-signal-fill)] text-[var(--color-signal-ink)] text-[14px] font-medium cursor-pointer"
          >
            Ask follow-up
          </button>
        </div>
      )}

      {/* Lightbox for Viewport Captures */}
      {lightboxShot && (
        <div
          onClick={() => setLightboxShot(null)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-6 print:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="menu-surface max-w-5xl w-full rounded-[20px] overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-[var(--color-rule)] flex items-center justify-between text-[14.5px] text-[var(--color-ink-2)]">
              <span>{lightboxShot.label}</span>
              <button
                type="button"
                onClick={() => setLightboxShot(null)}
                aria-label="Close preview"
                className="pressable p-1.5 rounded-[8px] hover:bg-[var(--color-paper-3)] hover:text-[var(--color-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 max-h-[82vh] overflow-auto flex justify-center bg-background">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxShot.data_url}
                alt={lightboxShot.label}
                className="content-image max-h-[74vh] w-auto rounded-[10px]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Blurred-Backdrop Access Code Dialog */}
      {isAuthModalOpen && (
        <div
          onClick={closeAuthModal}
          className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-md flex items-center justify-center p-4 print:hidden"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="unlock-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="menu-surface w-full max-w-[408px] rounded-[20px] p-6 sm:p-7 border border-[var(--color-rule-strong)]"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-[11px] bg-[var(--color-paper-3)] border border-[var(--color-rule-strong)] flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4 text-[var(--color-signal)]" />
                </div>
                <h2
                  id="unlock-dialog-title"
                  className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--color-ink)]"
                >
                  Unlock Steward
                </h2>
              </div>
              <button
                type="button"
                onClick={closeAuthModal}
                disabled={isUnlocking}
                aria-label="Close unlock dialog"
                className="pressable p-1.5 rounded-[8px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-3)] disabled:opacity-45 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-3 text-[14.5px] leading-[1.5] text-[var(--color-ink-2)]">
              {pendingAuthAction === "start_audit" && url.trim()
                ? `Enter your access code to run the audit for ${cleanDomain(url.trim())}.`
                : pendingAuthAction === "open_audits"
                ? "Enter your access code to open saved audit reports."
                : "Enter your workspace access code to run audits and view saved reports."}
            </p>

            <form onSubmit={handleUnlock} className="mt-5 space-y-3.5">
              <div
                className={`field-surface relative h-12 rounded-[12px] px-4 flex items-center border ${
                  accessCodeError
                    ? "border-[var(--color-danger)] ring-2 ring-[var(--color-danger)]/25 animate-shake"
                    : "border-[var(--color-rule-strong)]"
                }`}
              >
                <input
                  ref={codeInputRef}
                  required
                  name="workspace-access-code"
                  aria-label="Workspace access code"
                  autoComplete="current-password"
                  type={showAccessCode ? "text" : "password"}
                  placeholder="Access code"
                  value={accessCode}
                  disabled={isUnlocking}
                  onChange={(e) => {
                    setAccessCode(e.target.value);
                    setAccessCodeError(false);
                  }}
                  className="w-full min-w-0 pr-8 bg-transparent text-[16px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-3)] caret-[var(--color-signal)] disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowAccessCode(!showAccessCode)}
                  aria-label={showAccessCode ? "Hide access code" : "Show access code"}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--color-ink-3)] hover:text-[var(--color-ink)] cursor-pointer"
                >
                  {showAccessCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {accessCodeError && (
                <p className="text-[13.5px] text-[var(--color-danger)]">
                  Invalid access code. Check your code and try again.
                </p>
              )}

              <button
                type="submit"
                disabled={isUnlocking || !accessCode.trim()}
                className="pressable w-full h-11 rounded-full bg-[var(--color-signal-fill)] hover:bg-[var(--color-signal-fill-hover)] text-[var(--color-signal-ink)] text-[15.5px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
              >
                {isUnlocking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying…</span>
                  </>
                ) : (
                  <span>
                    {pendingAuthAction === "start_audit" && url.trim()
                      ? "Unlock & run audit"
                      : pendingAuthAction === "open_audits"
                      ? "Unlock & view audits"
                      : "Unlock"}
                  </span>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Slide-Over Archive & Outline Drawer */}
      {isSidebarOpen && (
        <>
          <div
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 z-40 bg-black/40 print:hidden"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-80 max-w-[90vw] h-full bg-sidebar border-r border-[var(--color-rule)] flex flex-col print:hidden">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[var(--color-rule)]">
              <button
                type="button"
                onClick={() => {
                  setIsSidebarOpen(false);
                  resetHome();
                }}
                aria-label="Steward home"
                className="pressable flex items-center gap-2.5 text-[18px] font-medium tracking-tight text-[var(--color-ink)] cursor-pointer"
              >
                <StewardMark className="w-6 h-6" />
                <span>Steward</span>
              </button>
              <button
                type="button"
                onClick={() => setIsSidebarOpen(false)}
                aria-label="Close drawer"
                className="pressable h-8 w-8 rounded-[8px] text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-5 space-y-8">
              {/* Report Outline (when reading a report) */}
              {tocItems.length > 0 && status !== "idle" && (
                <div className="space-y-1">
                  <div className="px-2.5 pb-1.5 text-[13.5px] font-medium text-[var(--color-ink-3)]">
                    Report sections
                  </div>
                  {tocItems.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        document.getElementById(t.id)?.scrollIntoView({ behavior: "smooth" });
                        setIsSidebarOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-[10px] text-[15px] text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] flex items-center gap-3 truncate cursor-pointer"
                    >
                      <span className="font-mono text-[13px] text-[var(--color-signal)] w-6 shrink-0 tabular-nums">
                        {t.numLabel}
                      </span>
                      <span className="truncate">{t.shortTitle}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Past Audits */}
              <div className="space-y-1">
                <div className="px-2.5 pb-1.5 flex items-center justify-between text-[13.5px] font-medium text-[var(--color-ink-3)]">
                  <span>Saved audits</span>
                  {status !== "idle" && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsSidebarOpen(false);
                        resetHome();
                      }}
                      className="text-[var(--color-signal)] hover:underline cursor-pointer"
                    >
                      New audit
                    </button>
                  )}
                </div>

                {!isUnlocked ? (
                  <div className="px-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIsSidebarOpen(false);
                        openAuthModal("open_audits");
                      }}
                      className="pressable w-full h-10 px-3.5 rounded-[10px] bg-surface border border-[var(--color-rule-strong)] text-[14.5px] font-medium text-[var(--color-ink-2)] hover:text-[var(--color-ink)] inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5 text-[var(--color-signal)]" />
                      <span>Unlock saved audits</span>
                    </button>
                  </div>
                ) : pastReports.length === 0 ? (
                  <div className="px-2.5 py-3 text-[14.5px] text-[var(--color-ink-3)]">
                    Completed audits appear here.
                  </div>
                ) : (
                  pastReports.map((r) => {
                    const active = jobId === r.job_id && status !== "idle";
                    return (
                      <div
                        key={r.job_id}
                        onClick={() => openReport(r)}
                        className={`group flex items-center justify-between px-2.5 py-2.5 rounded-[10px] text-[15px] cursor-pointer transition-colors duration-100 ease-out ${
                          active
                            ? "bg-[var(--color-paper-2)] text-[var(--color-ink)] font-medium"
                            : "text-[var(--color-ink-2)] hover:bg-[var(--color-paper-2)]/70 hover:text-[var(--color-ink)]"
                        }`}
                      >
                        <span className="truncate pr-2">{cleanDomain(r.domain || r.job_id)}</span>
                        <button
                          type="button"
                          onClick={(e) => deleteReport(e, r.job_id)}
                          title="Delete report"
                          aria-label="Delete report"
                          className="opacity-0 group-hover:opacity-100 p-1 text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {isUnlocked && (
              <div className="p-4 border-t border-[var(--color-rule)] flex items-center justify-between text-[14px] text-[var(--color-ink-3)] tabular-nums">
                <span>{creditsFormatted ? `${creditsFormatted} remaining` : "Authorized"}</span>
                <button
                  type="button"
                  onClick={() => {
                    lockSession();
                    setIsSidebarOpen(false);
                  }}
                  title="Lock session"
                  aria-label="Lock session"
                  className="pressable p-1 rounded-md hover:text-[var(--color-ink)] cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                </button>
              </div>
            )}
          </aside>
        </>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden print:block print:h-auto print:overflow-visible">
        {/* Authentic Hello Steward Masthead */}
        <header className="w-full shrink-0 border-b border-[var(--color-rule)] print:hidden">
          <div className="max-w-[1140px] mx-auto h-16 px-5 sm:px-10 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={resetHome}
                aria-label="Steward home"
                className="pressable flex items-center gap-2.5 text-[var(--color-ink)] cursor-pointer shrink-0"
              >
                <StewardMark className="w-6 h-6 sm:w-7 sm:h-7" />
                <span className="text-[19px] sm:text-[20px] font-medium tracking-[-0.02em]">
                  Steward
                </span>
              </button>

              {status !== "idle" && (
                <>
                  <span className="text-[var(--color-ink-3)]">/</span>
                  <span className="text-[16px] font-medium text-[var(--color-ink)] truncate">
                    {activeTitle}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => {
                  const showingSections = status !== "idle" && tocItems.length > 0;
                  if (!showingSections && !isUnlocked) {
                    openAuthModal("open_audits");
                  } else {
                    setIsSidebarOpen(true);
                  }
                }}
                className="pressable h-9 ps-3 pe-3.5 rounded-[10px] text-[15px] text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] flex items-center gap-2 cursor-pointer tabular-nums"
              >
                {status !== "idle" && tocItems.length > 0 ? (
                  <FolderOpen className="w-4 h-4 text-[var(--color-signal)]" />
                ) : !isUnlocked ? (
                  <Lock className="w-3.5 h-3.5 text-[var(--color-ink-3)]" />
                ) : (
                  <FolderOpen className="w-4 h-4 text-[var(--color-signal)]" />
                )}
                <span>
                  {status !== "idle" && tocItems.length > 0
                    ? "Sections"
                    : isUnlocked && pastReports.length > 0
                    ? `Audits (${pastReports.length})`
                    : "Audits"}
                </span>
              </button>

              {status === "idle" && (
                <a
                  href="https://www.hellosteward.agency/"
                  target="_blank"
                  rel="noreferrer"
                  className="hidden sm:inline-flex h-9 px-3 items-center rounded-[10px] text-[15px] text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] transition-colors duration-150"
                >
                  Agency
                </a>
              )}

              {(status === "running" || status === "completed") && (
                <>
                  {status === "running" && (
                    <button
                      type="button"
                      onClick={stopRun}
                      className="pressable h-9 px-3 rounded-[10px] text-[15px] text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] cursor-pointer"
                    >
                      Stop
                    </button>
                  )}

                  {report && (
                    <button
                      type="button"
                      onClick={copyMarkdown}
                      className="pressable h-9 ps-3 pe-3.5 rounded-[10px] text-[15px] text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] flex items-center gap-2 cursor-pointer"
                    >
                      {copied ? (
                        <Check className="w-4 h-4 text-[var(--color-signal)]" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
                    </button>
                  )}

                  {status === "completed" && report && (
                    <button
                      type="button"
                      onClick={handleExportPdf}
                      className="pressable h-9 ps-3 pe-3.5 rounded-[10px] text-[15px] text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span className="hidden md:inline">Save PDF</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsChatOpen(!isChatOpen)}
                    className={`pressable h-9 ps-3 pe-3.5 rounded-[10px] text-[15px] flex items-center gap-2 cursor-pointer ${
                      isChatOpen
                        ? "bg-[var(--color-paper-2)] text-[var(--color-ink)] font-medium"
                        : "text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)]"
                    }`}
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span className="hidden sm:inline">Ask</span>
                  </button>
                </>
              )}

              {!isUnlocked ? (
                <button
                  type="button"
                  onClick={() => openAuthModal("none")}
                  title="Workspace locked — click to enter access code"
                  aria-label="Unlock workspace"
                  className="pressable h-9 px-3 rounded-full bg-[var(--color-paper-2)] border border-[var(--color-rule-strong)] text-[14px] font-medium text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:border-[var(--color-signal)]/50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isUnlocking ? (
                    <Loader2 className="w-3.5 h-3.5 text-[var(--color-signal)] animate-spin" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-[var(--color-signal)]" />
                  )}
                  <span className="hidden sm:inline">Locked</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={lockSession}
                  title={
                    creditsFormatted
                      ? `Workspace unlocked (${creditsFormatted} remaining) — click to lock`
                      : "Workspace unlocked — click to lock"
                  }
                  aria-label="Lock workspace"
                  className="pressable h-9 w-9 rounded-full text-[var(--color-ink-3)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] inline-flex items-center justify-center cursor-pointer"
                >
                  <LockOpen className="w-4 h-4" />
                </button>
              )}

              <ThemeToggle />
            </div>
          </div>
        </header>

        {/* HOME STAGE — Original Hello Steward Editorial Layout */}
        {status === "idle" && (
          <div className="flex-1 overflow-y-auto print:hidden">
            <div className="max-w-[1140px] mx-auto px-5 sm:px-10 py-14 sm:py-24">
              <div className="max-w-[820px] space-y-9">
                {/* Headline & Subhead in Steward's Revenue-Focused Voice */}
                <div className="space-y-4">
                  <h1 className="text-[clamp(2.35rem,5vw,3.75rem)] leading-[1.06] font-semibold tracking-[-0.035em] text-[var(--color-ink)] text-balance">
                    Uncover where your product leaks revenue.
                  </h1>
                  <p className="text-[18px] sm:text-[19.5px] leading-[1.55] text-[var(--color-ink-2)] max-w-[54ch]">
                    Enter a domain to inspect its live funnel, pricing, customer reviews, and conversion bottlenecks.
                  </p>
                </div>

                {/* Purpose-Built URL Audit Bar */}
                <form
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault();
                    void startAudit();
                  }}
                  className="space-y-4"
                >
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <div className="field-surface flex-1 min-w-0 h-[54px] rounded-[12px] px-4 flex items-center">
                      <input
                        ref={urlInputRef}
                        autoFocus
                        type="text"
                        name="target-url"
                        aria-label="Website URL or company name"
                        placeholder="https://company.com"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        className="w-full min-w-0 bg-transparent text-[17.5px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-3)] caret-[var(--color-signal)]"
                      />
                    </div>

                    {/* Signature Hello Steward Amber Pill CTA */}
                    <button
                      type="submit"
                      disabled={isStarting}
                      className="pressable h-[54px] px-7 rounded-full bg-[var(--color-signal-fill)] hover:bg-[var(--color-signal-fill-hover)] text-[var(--color-signal-ink)] text-[16px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    >
                      {isStarting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Starting…</span>
                        </>
                      ) : (
                        <>
                          {!isUnlocked && <Lock className="w-4 h-4 stroke-[2.2]" />}
                          <span>Run audit</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Optional App Store Links, Notes & First-Party Browser Captures */}
                  {showContextFields && (
                    <div
                      onPaste={handleCapturePaste}
                      className="pt-2 space-y-3"
                    >
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div className="field-surface h-11 rounded-[10px] px-3.5 flex items-center">
                          <input
                            type="url"
                            name="play-store-url"
                            aria-label="Google Play Store URL"
                            placeholder="Play Store URL (optional)"
                            value={playStore}
                            onChange={(e) => setPlayStore(e.target.value)}
                            className="w-full bg-transparent text-[15px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-3)]"
                          />
                        </div>
                        <div className="field-surface h-11 rounded-[10px] px-3.5 flex items-center">
                          <input
                            type="url"
                            name="app-store-url"
                            aria-label="Apple App Store URL"
                            placeholder="App Store URL (optional)"
                            value={appStore}
                            onChange={(e) => setAppStore(e.target.value)}
                            className="w-full bg-transparent text-[15px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-3)]"
                          />
                        </div>
                        <div className="field-surface sm:col-span-2 h-11 rounded-[10px] px-3.5 flex items-center">
                          <input
                            type="text"
                            name="audit-context"
                            aria-label="Focus areas or target buyer"
                            placeholder="Optional focus area, target buyer, or funnel goal (or paste screenshots here)…"
                            value={context}
                            onChange={(e) => setContext(e.target.value)}
                            className="w-full bg-transparent text-[15px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-3)]"
                          />
                        </div>
                      </div>

                      {/* First-Party Logged-In / Residential Browser Captures Tray */}
                      <div className="rounded-[12px] border border-dashed border-[var(--color-rule-strong)] bg-[var(--color-paper-2)]/50 p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-[14px] text-[var(--color-ink-2)]">
                            Attach logged-in screens or blocked pages from your Chrome session{" "}
                            <span className="text-[var(--color-ink-3)]">(paste screenshot or upload .png / .html)</span>
                          </div>
                          <label className="pressable h-8 ps-2.5 pe-3 rounded-[8px] bg-[var(--color-paper-2)] border border-[var(--color-rule-strong)] text-[13.5px] font-medium text-[var(--color-ink)] inline-flex items-center gap-1.5 cursor-pointer">
                            <Upload className="w-3.5 h-3.5 text-[var(--color-signal)]" />
                            <span>Add files</span>
                            <input
                              type="file"
                              accept="image/*,.html,.htm"
                              multiple
                              className="hidden"
                              onChange={(e) => {
                                if (e.target.files) void attachCaptureFiles(e.target.files);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        </div>

                        {(userScreenshots.length > 0 || userHtmlSnapshots.length > 0) && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {userScreenshots.map((shot, idx) => (
                              <div
                                key={`shot-${idx}`}
                                className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-[8px] bg-surface border border-[var(--color-rule)] text-[13px] text-[var(--color-ink)]"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={shot.data_url}
                                  alt={shot.label}
                                  className="w-6 h-6 object-cover rounded-[4px]"
                                />
                                <span className="truncate max-w-[140px]">{shot.label}</span>
                                <button
                                  type="button"
                                  aria-label="Remove screenshot"
                                  onClick={() =>
                                    setUserScreenshots((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-[var(--color-ink-3)] hover:text-[var(--color-ink)] cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                            {userHtmlSnapshots.map((snap, idx) => (
                              <div
                                key={`html-${idx}`}
                                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[8px] bg-surface border border-[var(--color-rule)] text-[13px] text-[var(--color-ink)]"
                              >
                                <span className="font-mono text-[11px] text-[var(--color-signal)]">HTML</span>
                                <span className="truncate max-w-[140px]">{snap.label}</span>
                                <button
                                  type="button"
                                  aria-label="Remove HTML snapshot"
                                  onClick={() =>
                                    setUserHtmlSnapshots((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-[var(--color-ink-3)] hover:text-[var(--color-ink)] cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Quiet Utility Strip Below Input */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowContextFields(!showContextFields)}
                        className={`pressable h-9 ps-2.5 pe-3 rounded-[10px] text-[14.5px] inline-flex items-center gap-1.5 cursor-pointer ${
                          showContextFields ||
                          playStore ||
                          appStore ||
                          context ||
                          userScreenshots.length > 0 ||
                          userHtmlSnapshots.length > 0
                            ? "bg-[var(--color-paper-2)] text-[var(--color-ink)] font-medium"
                            : "text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)]"
                        }`}
                      >
                        <Plus
                          className={`w-4 h-4 text-[var(--color-signal)] transition-transform duration-150 ease-out ${
                            showContextFields ? "rotate-45" : ""
                          }`}
                        />
                        <span>
                          App links, screens &amp; brief
                          {userScreenshots.length + userHtmlSnapshots.length > 0
                            ? ` (${userScreenshots.length + userHtmlSnapshots.length})`
                            : ""}
                        </span>
                      </button>

                      <div className="hidden sm:flex items-center gap-1.5 pl-2">
                        {SAMPLE_DOMAINS.map((domain) => (
                          <button
                            key={domain}
                            type="button"
                            onClick={() => setUrl(`https://${domain}`)}
                            className="pressable h-8 px-2.5 rounded-[8px] text-[14px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] cursor-pointer"
                          >
                            {domain}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setReasoningEffort(reasoningEffort === "high" ? "medium" : "high")
                        }
                        className="pressable h-9 px-3 rounded-[10px] text-[14.5px] text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] cursor-pointer"
                        title="Switch audit reasoning depth"
                      >
                        {reasoningEffort === "high" ? "Deep mode" : "Standard mode"}
                      </button>

                      <CustomModelSelect
                        value={aiModel}
                        onChange={handleModelChange}
                        deletedModels={deletedModels}
                        onDeleteModel={handleDeleteModel}
                        onRestoreModels={handleRestoreModels}
                        align="right"
                      />
                    </div>
                  </div>
                </form>

                {/* Recent Saved Audits (only shown when unlocked and reports exist) */}
                {isUnlocked && pastReports.length > 0 && (
                  <div className="pt-8 border-t border-[var(--color-rule)] space-y-2">
                    <div className="flex items-center justify-between text-[14px] text-[var(--color-ink-3)] pb-1">
                      <span>Recent audits</span>
                      {pastReports.length > 3 && (
                        <button
                          type="button"
                          onClick={() => setIsSidebarOpen(true)}
                          className="text-[var(--color-signal)] hover:underline cursor-pointer"
                        >
                          View all ({pastReports.length})
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-[var(--color-rule)]">
                      {pastReports.slice(0, 3).map((r) => (
                        <button
                          key={r.job_id}
                          type="button"
                          onClick={() => openReport(r)}
                          className="w-full py-3 flex items-center justify-between text-left group cursor-pointer"
                        >
                          <span className="text-[16px] text-[var(--color-ink)] group-hover:text-[var(--color-signal)] transition-colors duration-100">
                            {cleanDomain(r.domain || r.job_id)}
                          </span>
                          <span className="text-[14px] text-[var(--color-ink-3)] group-hover:text-[var(--color-ink)]">
                            Open report
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ERROR VIEW */}
        {(status === "error" || status === "failed") && (
          <div className="flex-1 flex items-center justify-center p-6 print:hidden">
            <div className="max-w-md w-full space-y-5">
              <div className="space-y-2">
                <h2 className="text-[24px] font-semibold tracking-tight text-[var(--color-ink)]">
                  {isModelNotFoundError ? "Model unavailable" : "Audit interrupted"}
                </h2>
                <p className="text-[16px] text-[var(--color-ink-2)] leading-relaxed">
                  {isModelNotFoundError
                    ? `The gateway could not reach "${failedModel || aiModel}". Choose another model below and retry.`
                    : errorDetail || "Unable to finish generating this audit. Try running it again."}
                </p>
              </div>

              {status === "failed" && (
                <div>
                  <CustomModelSelect
                    value={aiModel}
                    onChange={handleModelChange}
                    deletedModels={deletedModels}
                    onDeleteModel={handleDeleteModel}
                    onRestoreModels={handleRestoreModels}
                    align="left"
                  />
                </div>
              )}

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => void startAudit(aiModel)}
                  className="pressable h-11 px-6 rounded-full bg-[var(--color-signal-fill)] hover:bg-[var(--color-signal-fill-hover)] text-[var(--color-signal-ink)] text-[15px] font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Retry audit</span>
                </button>
                <button
                  type="button"
                  onClick={resetHome}
                  className="pressable h-11 px-4 rounded-[10px] text-[15px] text-[var(--color-ink-2)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] cursor-pointer"
                >
                  Back
                </button>
              </div>
            </div>
          </div>
        )}

        {/* REPORT VIEW — Generous 18px Long-Document Dossier */}
        {(status === "running" || status === "completed") && (
          <div className="flex-1 min-h-0 flex overflow-hidden print:block print:h-auto print:overflow-visible">
            <div className="flex-1 min-w-0 h-full overflow-y-auto print:h-auto print:overflow-visible">
              <div className="max-w-[1140px] mx-auto px-5 sm:px-10 py-10 sm:py-14 print:px-0 print:py-0 print:max-w-none">
                <div className="max-w-[800px] print:max-w-none">
                  {/* Meta & Telemetry Strip */}
                  <div className="mb-10 pb-4 border-b border-[var(--color-rule)] space-y-4 print:hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 text-[15px] text-[var(--color-ink-2)] tabular-nums">
                      <div className="flex flex-wrap items-center gap-5">
                        {status === "running" ? (
                          <div className="flex items-center gap-2.5" role="status">
                            <Loader2 className="w-4 h-4 animate-spin text-[var(--color-signal)]" />
                            <span>{deriveStatusLine(liveLogs, status)}</span>
                          </div>
                        ) : (
                          <>
                            {wordCount > 0 && <span>{wordCount.toLocaleString()} words</span>}
                            {citationCount > 0 && <span>{citationCount} citations</span>}
                            {consumedFormatted && <span>{consumedFormatted}</span>}
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-4">
                        {siteAudit?.available && (
                          <button
                            type="button"
                            onClick={() => setShowInspectorDrawer(!showInspectorDrawer)}
                            className="pressable inline-flex items-center gap-1.5 hover:text-[var(--color-ink)] cursor-pointer"
                          >
                            <span>Captured pages ({siteAudit.pages?.length || 0})</span>
                            <ChevronDown
                              className={`w-4 h-4 transition-transform duration-150 ease-out ${
                                showInspectorDrawer ? "rotate-180" : ""
                              }`}
                            />
                          </button>
                        )}

                        {liveLogs && (
                          <button
                            type="button"
                            onClick={() => setShowLogsDrawer(!showLogsDrawer)}
                            className="pressable inline-flex items-center gap-1.5 hover:text-[var(--color-ink)] cursor-pointer"
                          >
                            <span>Run log</span>
                            <ChevronDown
                              className={`w-4 h-4 transition-transform duration-150 ease-out ${
                                showLogsDrawer ? "rotate-180" : ""
                              }`}
                            />
                          </button>
                        )}
                      </div>
                    </div>

                    {showInspectorDrawer && siteAudit?.available && (
                      <div className="pt-2 space-y-4">
                        <div className="flex flex-wrap gap-2">
                          {siteAudit.pages?.map((p, i) => (
                            <a
                              key={i}
                              href={p.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[10px] bg-surface text-[14px] text-[var(--color-ink-2)] hover:text-[var(--color-ink)]"
                            >
                              <span className="font-mono text-[12px] text-[var(--color-signal)]">
                                {p.user_provided
                                  ? "YOUR CHROME"
                                  : p.waf_gated
                                  ? "WAF GATED"
                                  : p.login_wall
                                  ? "LOGIN GATE"
                                  : `HTTP ${p.status_code || 200}`}
                              </span>
                              <span className="truncate max-w-[220px]">
                                {p.url?.replace(/^https?:\/\//, "")}
                              </span>
                              {typeof p.latency_ms === "number" && p.latency_ms > 0 && (
                                <span className="font-mono text-[12px] text-[var(--color-ink-3)] tabular-nums">
                                  {Math.round(p.latency_ms)}ms
                                </span>
                              )}
                              <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
                            </a>
                          ))}
                          {siteAudit.detected_martech_stack?.map((t) => (
                            <span
                              key={t}
                              className="px-3 py-1.5 rounded-[10px] bg-surface text-[14px] text-[var(--color-ink-3)]"
                            >
                              {t}
                            </span>
                          ))}
                        </div>

                        {(siteAudit.login_wall_detected || (siteAudit.waf_gated_urls?.length || 0) > 0) && (
                          <div className="p-3.5 rounded-[12px] bg-[var(--color-signal-soft)] border border-[var(--color-rule-strong)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-start gap-2.5 text-[14px] text-[var(--color-ink)] leading-snug">
                              <ShieldAlert className="w-4 h-4 text-[var(--color-signal)] shrink-0 mt-0.5" />
                              <div>
                                <div className="font-medium">
                                  {siteAudit.login_wall_detected
                                    ? "Login gate encountered on deeper funnel screens"
                                    : "Automated bot protection limited direct crawl on one or more pages"}
                                </div>
                                <p className="text-[13.5px] text-[var(--color-ink-2)] mt-0.5">
                                  Steward never bypasses protections or guesses unseen screens. Open those routes in your own Chrome browser, paste screenshots or save HTML, and attach them for a complete teardown.
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setUrl(siteAudit.resolved?.canonical_url || activeTitle);
                                setShowContextFields(true);
                                resetHome();
                              }}
                              className="pressable h-9 px-3.5 rounded-[10px] bg-[var(--color-signal-fill)] hover:bg-[var(--color-signal-fill-hover)] text-[var(--color-signal-ink)] text-[13.5px] font-semibold shrink-0 cursor-pointer"
                            >
                              Attach Chrome captures
                            </button>
                          </div>
                        )}

                        {siteAudit.screenshots && siteAudit.screenshots.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {siteAudit.screenshots.map((shot) => (
                              <button
                                key={shot.filename}
                                type="button"
                                onClick={() => setLightboxShot(shot)}
                                aria-label={`Inspect ${shot.label}`}
                                className="pressable group rounded-[12px] overflow-hidden bg-surface cursor-pointer text-left"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={shot.data_url}
                                  alt={shot.label}
                                  className="content-image w-full h-32 object-cover object-top rounded-[12px]"
                                />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {showLogsDrawer && (
                      <div className="p-4 max-h-56 overflow-y-auto rounded-[14px] bg-surface font-mono text-[13.5px] leading-relaxed text-[var(--color-ink-2)] whitespace-pre-wrap">
                        {liveLogs}
                        <div ref={logsEndRef} />
                      </div>
                    )}
                  </div>

                  {/* Print Executive Cover Page (Page 1 Only) */}
                  <section className="hidden print:flex print-cover">
                    <div className="flex items-center justify-between pb-3.5 border-b border-[#e6e2da]">
                      <div className="flex items-center gap-2 text-[#141416]">
                        <StewardMark className="w-4 h-4 text-[#141416]" />
                        <span className="text-[10.5pt] font-medium tracking-tight text-[#141416]">
                          Steward
                        </span>
                      </div>
                      <div className="text-[8.5pt] text-[#78746c]">
                        {new Date().toLocaleDateString("en-US", {
                          month: "long",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </div>
                    </div>

                    <div className="my-auto py-8 space-y-6">
                      <div className="space-y-2.5">
                        <div className="text-[9pt] font-medium text-[#b86a12]">
                          Growth &amp; Product Audit
                        </div>
                        <h1 className="font-editorial text-[34pt] leading-[1.08] tracking-[-0.015em] font-normal text-[#141416]">
                          {siteAudit?.resolved?.brand_name || activeTitle}
                        </h1>
                        <p className="text-[10pt] leading-[1.55] text-[#524f49] max-w-[46ch]">
                          Product funnel, pricing, customer sentiment, and conversion prioritization.
                        </p>
                      </div>

                      <div className="py-3 border-y border-[#e6e2da] flex flex-wrap items-center gap-6 text-[8.5pt] text-[#5f5b54] tabular-nums">
                        {wordCount > 0 && <span>{wordCount.toLocaleString()} words</span>}
                        {uniqueCitationCount > 0 && (
                          <span>{uniqueCitationCount} verified sources</span>
                        )}
                        <span>Prepared by Hello Steward</span>
                      </div>

                      {tocItems.length > 0 && (
                        <div className="pt-1">
                          <div className="text-[8pt] font-medium text-[#7c776d] mb-2">
                            Contents
                          </div>
                          <div className="divide-y divide-[#ece8e0] border-t border-b border-[#ece8e0]">
                            {tocItems.map((item) => (
                              <div
                                key={item.id}
                                className="py-1.5 flex items-baseline gap-3.5 text-[9pt]"
                              >
                                <span className="font-mono text-[8pt] font-medium text-[#b86a12] w-5 shrink-0">
                                  {item.numLabel}
                                </span>
                                <span className="text-[#141416]">{item.fullTitle}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#e6e2da] flex items-center justify-between text-[8pt] text-[#9a968e]">
                      <span className="font-mono">hellosteward.agency</span>
                      <span>Confidential</span>
                    </div>
                  </section>

                  {/* Editorial Report Body */}
                  <article ref={reportRef} onMouseUp={handleMouseUp}>
                    {report ? (
                      <div className="editorial-prose max-w-[68ch] print:max-w-none">{renderedReport}</div>
                    ) : (
                      <div className="py-24 space-y-2">
                        <p className="text-[24px] font-semibold tracking-tight text-[var(--color-ink)]">
                          Auditing {activeTitle}…
                        </p>
                        <p className="text-[16.5px] text-[var(--color-ink-3)]">
                          Sections stream onto this page as live funnel evidence is verified.
                        </p>
                      </div>
                    )}
                  </article>

                  {/* Print Viewport Visual Appendix */}
                  {siteAudit?.screenshots && siteAudit.screenshots.length > 0 && (
                    <section className="hidden print:block print-section-start">
                      <h1 className="font-editorial text-[19pt] leading-[1.18] text-[#111113] border-t border-[#d8d3c8] pt-[8pt] mb-[11pt]">
                        Product Viewport Captures
                      </h1>
                      <p className="text-[9.2pt] text-[#524f49] mb-[12pt] leading-[1.55]">
                        Headless browser captures recorded during live target-site inspection for{" "}
                        <strong className="text-[#141416]">{activeTitle}</strong>.
                      </p>
                      <div className="grid grid-cols-2 gap-4">
                        {siteAudit.screenshots.map((shot) => (
                          <figure
                            key={shot.filename}
                            className="break-inside-avoid border border-[#e6e2da] rounded-[3pt] overflow-hidden bg-[#faf9f6]"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={shot.data_url}
                              alt={shot.label}
                              className="w-full h-auto max-h-[80mm] object-cover object-top"
                            />
                            <figcaption className="px-2.5 py-1.5 text-[7.8pt] text-[#524f49] border-t border-[#e6e2da] bg-white">
                              {shot.label}
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              </div>
            </div>

            {/* Slide-Over Ask Drawer */}
            {isChatOpen && (
              <aside className="fixed lg:static inset-y-0 right-0 z-30 w-[min(94vw,26rem)] shrink-0 h-full bg-sidebar border-l border-[var(--color-rule)] flex flex-col print:hidden">
                <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--color-rule)]">
                  <span className="text-[15.5px] font-medium text-[var(--color-ink)]">
                    Follow-up questions
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsChatOpen(false)}
                    aria-label="Close follow-up panel"
                    className="pressable p-1.5 rounded-[8px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] hover:bg-[var(--color-paper-2)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {chatMessages.length === 0 ? (
                    <div className="h-full flex flex-col justify-end space-y-2.5 pb-2">
                      <p className="text-[14.5px] text-[var(--color-ink-3)] px-1 mb-1">
                        Highlight any passage in the report to quote it, or ask directly:
                      </p>
                      {report &&
                        STARTER_QUESTIONS.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => void sendChat(undefined, q)}
                            className="pressable w-full text-left px-3.5 py-2.5 rounded-[12px] bg-surface hover:bg-[var(--color-paper-3)] text-[14.5px] leading-snug text-[var(--color-ink)] cursor-pointer"
                          >
                            {q}
                          </button>
                        ))}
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
                          className={`max-w-[92%] rounded-[16px] px-4 py-2.5 text-[15px] leading-relaxed prose prose-sm max-w-none ${
                            msg.role === "user"
                              ? "bg-[var(--color-paper-3)] text-[var(--color-ink)] dark:prose-invert"
                              : "bg-surface text-[var(--color-ink)] dark:prose-invert"
                          }`}
                        >
                          <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>
                            {msg.content}
                          </ReactMarkdown>
                        </div>
                        <div className="flex gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity duration-100 px-1">
                          <button
                            type="button"
                            onClick={() => navigator.clipboard.writeText(msg.content)}
                            className="p-1 text-[var(--color-ink-3)] hover:text-[var(--color-ink)] cursor-pointer"
                            title="Copy reply"
                            aria-label="Copy reply"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {msg.role === "user" && i >= chatMessages.length - 2 && (
                            <button
                              type="button"
                              onClick={() => editChatMsg(i)}
                              className="p-1 text-[var(--color-ink-3)] hover:text-[var(--color-ink)] cursor-pointer"
                              title="Edit question"
                              aria-label="Edit question"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}

                  {isChatLoading && (
                    <div className="text-[14.5px] text-[var(--color-ink-3)] px-1">Thinking…</div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                <div className="p-3.5 border-t border-[var(--color-rule)] space-y-2.5">
                  {chatContext && (
                    <div className="flex items-start justify-between gap-2 px-3 py-2 rounded-[10px] bg-[var(--color-paper-3)] text-[13.5px] text-[var(--color-ink-2)]">
                      <span className="line-clamp-2">&ldquo;{selectedSnippet}&rdquo;</span>
                      <button
                        type="button"
                        onClick={() => {
                          setChatContext("");
                          setSelectedSnippet("");
                        }}
                        aria-label="Remove quoted passage"
                        className="text-[var(--color-ink-3)] hover:text-[var(--color-ink)] shrink-0 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => void sendChat(e)}
                    className="field-surface flex items-center gap-2 rounded-[14px] pl-3.5 pr-1.5 py-1.5"
                  >
                    <input
                      id="ask-input"
                      type="text"
                      name="chat-question"
                      aria-label="Ask a follow-up question"
                      placeholder="Ask about this report…"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      disabled={isChatLoading}
                      className="flex-1 bg-transparent text-[15px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-3)] caret-[var(--color-signal)]"
                    />
                    <button
                      type="submit"
                      disabled={isChatLoading || (!chatInput.trim() && !chatContext)}
                      aria-label="Send question"
                      className="pressable h-8 w-8 rounded-[8px] bg-[var(--color-signal-fill)] hover:bg-[var(--color-signal-fill-hover)] text-[var(--color-signal-ink)] flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    >
                      <ArrowUp className="w-4 h-4 stroke-[2.25]" />
                    </button>
                  </form>
                </div>
              </aside>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
