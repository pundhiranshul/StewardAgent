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
  PanelLeft,
  X,
  ChevronDown,
  ExternalLink,
  MessageSquare,
  Download,
  Lock,
} from "lucide-react";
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
  pages?: {
    role?: string;
    url?: string;
    status_code?: number;
    latency_ms?: number;
  }[];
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
};

const EXAMPLES = ["cal.com", "linear.app", "stripe.com"];

const STARTER_QUESTIONS = [
  "Summarize the top 3 revenue leaks in 5 bullets.",
  "Turn Signal #1 into an A/B experiment spec.",
  "Challenge the assumptions in Section 4.",
];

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
    return `Writing section ${n} of 7…`;
  }
  if (/\[AUDIT & VERIFICATION\]/.test(logs)) return "Verifying citations…";
  if (/\[HYPOTHESIS PLANNING\]|\[RAG KNOWLEDGE VAULT\]/.test(logs))
    return "Formulating hypotheses & querying research vault…";
  if (/\[MOBILE INTEL\]|\[VOC REVIEW INTEL\]/.test(logs)) return "Analyzing customer reviews…";
  if (/\[SITE INSPECTOR\]/.test(logs)) return "Inspecting live website & viewports…";
  return "Starting investigation…";
}

export default function Home() {
  // Inputs & Auth
  const [url, setUrl] = useState("");
  const [playStore, setPlayStore] = useState("");
  const [appStore, setAppStore] = useState("");
  const [context, setContext] = useState("");
  const [showContextFields, setShowContextFields] = useState(false);

  const [accessCode, setAccessCode] = useState("");
  const [showAccessCode, setShowAccessCode] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [accessCodeError, setAccessCodeError] = useState(false);

  const [aiModel, setAiModel] = useState("gemini-3.6-flash");
  const [deletedModels, setDeletedModels] = useState<string[]>([]);
  const [failedModel, setFailedModel] = useState<string | null>(null);
  const [isModelNotFoundError, setIsModelNotFoundError] = useState(false);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  // Minimal Panels (all closed by default for maximum calm whitespace)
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

  const triggerCodeError = useCallback(() => {
    setIsUnlocked(false);
    setAccessCodeError(false);
    setTimeout(() => setAccessCodeError(true), 10);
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
    async (codeOverride?: string) => {
      const code = (codeOverride ?? accessCode).trim();
      if (!code) return;
      try {
        const res = await fetch("/api/reports", { headers: { "x-access-code": code } });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) setPastReports(data);
          setIsUnlocked(true);
          localStorage.setItem("steward_access_code", code);
        }
      } catch {}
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
          setSiteAudit(data.available ? data : null);
        }
      } catch {
        setSiteAudit(null);
      }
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
        const ok = await fetchCredits(savedCode);
        if (!cancelled && ok) {
          setIsUnlocked(true);
          void fetchHistory(savedCode);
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
    if (!code) return;
    const ok = await fetchCredits(code);
    if (!ok) {
      triggerCodeError();
      return;
    }
    setIsUnlocked(true);
    localStorage.setItem("steward_access_code", code);
    void fetchHistory(code);
  };

  const startAudit = async (modelOverride?: string) => {
    const target = url.trim();
    if (!target) return;
    const code = accessCode.trim();
    if (!code) {
      triggerCodeError();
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
    setShowInspectorDrawer(false);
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
          reasoning_effort: "high",
        }),
      });

      setIsStarting(false);

      if (res.status === 401) {
        triggerCodeError();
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
        setErrorDetail("Missing job ID from server.");
        setStatus("error");
        return;
      }

      setJobId(data.job_id);
      setStatus("running");
      if (data.ai_credits?.formatted) setCreditsFormatted(data.ai_credits.formatted);
      void fetchHistory(code);
    } catch (err) {
      setIsStarting(false);
      setErrorDetail(err instanceof Error ? err.message : "Unable to reach backend.");
      setStatus("error");
    }
  };

  useEffect(() => {
    if (status !== "running" || !jobId) return;
    let fetchedAudit = false;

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
          if (!fetchedAudit && data.live_logs.includes("[SITE INSPECTOR] Audited")) {
            fetchedAudit = true;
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

  // Render Clean Editorial Markdown + Section Outline
  const { renderedReport, tocItems, wordCount, citationCount } = useMemo(() => {
    if (!report) {
      return { renderedReport: null, tocItems: [] as TocItem[], wordCount: 0, citationCount: 0 };
    }

    const footnoteRegex = /<span class="footnote" data-source-id="([^"]+)">(.*?)<\/span>/g;
    const cites = report.match(footnoteRegex) || [];
    const words = report
      .replace(/<[^>]+>/g, " ")
      .split(/\s+/)
      .filter(Boolean).length;

    const hasMultipleH1 = (report.match(/^#\s+/gm) || []).length >= 3;
    const rawSections = hasMultipleH1 ? report.split(/(?=\n#\s)/) : report.split(/(?=\n#{1,2}\s)/);

    const toc: TocItem[] = [];
    let md = "";

    rawSections.forEach((sec, idx) => {
      const headingMatch = sec.match(/^\s*#{1,2}\s+(.+)$/m);
      const secId = `sec-${idx + 1}`;
      if (headingMatch) {
        const rawHeading = headingMatch[1].replace(/\*+/g, "").trim();
        const secNumMatch = rawHeading.match(/SECTION\s*(\d+)\s*:\s*(.*)/i);
        const isAppendix = /APPENDIX/i.test(rawHeading);
        const numLabel = secNumMatch
          ? `${secNumMatch[1]}.`
          : isAppendix
          ? "A."
          : `${idx + 1}.`;
        const cleanTitle = secNumMatch
          ? secNumMatch[2].split("(")[0].trim()
          : isAppendix
          ? "Evidence & Citations"
          : rawHeading;

        toc.push({
          id: secId,
          numLabel,
          shortTitle: cleanTitle.length > 32 ? cleanTitle.slice(0, 32) + "…" : cleanTitle,
        });
      }

      const sectionFootnotes: { id: string; content: string; num: number }[] = [];
      let lastId: string | null = null;
      let counter = 1;

      const anchored = headingMatch
        ? sec.replace(
            /^\s*(#{1,2})\s+(.+)$/m,
            (_, hashes, titleTxt) => `<div id="${secId}" class="scroll-mt-16"></div>\n\n${hashes} ${titleTxt}`
          )
        : sec;

      const processed = anchored.replace(footnoteRegex, (_m, id, content) => {
        const display = id === lastId ? "<i>Ibid.</i>" : content;
        lastId = id;
        const n = counter++;
        sectionFootnotes.push({ id, content: display, num: n });
        return `<sup class="text-neutral-400 dark:text-neutral-500 font-mono text-[10px] ml-0.5 select-none">[${n}]</sup>`;
      });

      md += processed;

      if (sectionFootnotes.length > 0) {
        md +=
          '\n\n<div class="not-prose mt-6 mb-10 pt-3 border-t border-neutral-100 dark:border-neutral-800/80 space-y-1 text-[11px] text-neutral-400 dark:text-neutral-500">\n';
        sectionFootnotes.forEach((fn) => {
          md += `<div><span class="font-mono mr-1.5">[${fn.num}]</span>${fn.content}</div>\n`;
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
            <div className="not-prose w-full overflow-x-auto my-6">
              <table className="w-full text-left border-collapse text-[13px] leading-relaxed" {...props} />
            </div>
          ),
          th: ({ ...props }) => (
            <th
              className="py-2.5 px-3 font-medium text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-800 text-xs"
              {...props}
            />
          ),
          td: ({ ...props }) => (
            <td
              className="py-3 px-3 border-b border-neutral-100 dark:border-neutral-800/70 text-neutral-800 dark:text-neutral-200 align-top"
              {...props}
            />
          ),
          pre: ({ ...props }) => (
            <pre
              className="not-prose my-6 p-4 rounded-xl bg-neutral-50 dark:bg-[#1c1c1a] text-neutral-700 dark:text-neutral-300 border border-neutral-200/70 dark:border-neutral-800 overflow-x-auto text-xs leading-relaxed font-mono"
              {...props}
            />
          ),
          blockquote: ({ ...props }) => (
            <blockquote
              className="border-l-2 border-neutral-300 dark:border-neutral-700 pl-4 my-5 text-neutral-600 dark:text-neutral-400 not-italic"
              {...props}
            />
          ),
        }}
      >
        {md}
      </ReactMarkdown>
    );

    return { renderedReport: element, tocItems: toc, wordCount: words, citationCount: cites.length };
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
          top: Math.max(52, rect.top - 40),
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
    setSelectedSnippet(selectedText.length > 80 ? selectedText.slice(0, 80) + "…" : selectedText);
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
        setSelectedSnippet(parts[0].slice(2, 82));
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

    const userText = q || "Explain the key commercial takeaway here.";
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
          reasoning_effort: "high",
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
        { role: "assistant", content: "Could not complete reply. Please try again." },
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

  return (
    <main className="h-screen max-h-screen w-full overflow-hidden flex bg-background text-foreground selection:bg-neutral-900/10 dark:selection:bg-white/15 print:h-auto print:max-h-none print:overflow-visible print:block">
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
            className="px-3 py-1.5 rounded-full bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-xs font-medium shadow-md cursor-pointer"
          >
            Ask follow-up
          </button>
        </div>
      )}

      {/* Lightbox for Viewport Captures */}
      {lightboxShot && (
        <div
          onClick={() => setLightboxShot(null)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-6 print:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl w-full bg-white dark:bg-[#1c1c1a] rounded-2xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800"
          >
            <div className="px-4 py-2.5 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs text-neutral-600 dark:text-neutral-400">
              <span>{lightboxShot.label}</span>
              <button
                type="button"
                onClick={() => setLightboxShot(null)}
                className="p-1 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-[80vh] overflow-auto flex justify-center bg-neutral-50 dark:bg-neutral-950">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxShot.data_url}
                alt={lightboxShot.label}
                className="max-h-[72vh] w-auto rounded-lg border border-neutral-200 dark:border-neutral-800"
              />
            </div>
          </div>
        </div>
      )}

      {/* Quiet Collapsible Left Drawer (Closed by Default) */}
      {isSidebarOpen && (
        <>
          <div
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 z-30 bg-black/20 md:hidden print:hidden"
          />
          <aside className="fixed md:static inset-y-0 left-0 z-40 w-60 shrink-0 h-full bg-[#f9f9f8] dark:bg-[#10100f] border-r border-neutral-200/70 dark:border-neutral-800/80 flex flex-col print:hidden">
            <div className="h-12 px-3.5 flex items-center justify-between">
              <button
                type="button"
                onClick={resetHome}
                className="text-sm font-semibold tracking-tight text-neutral-900 dark:text-neutral-100 cursor-pointer"
              >
                Steward
              </button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={resetHome}
                  title="New audit"
                  className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/70 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  title="Close sidebar"
                  className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/70 cursor-pointer"
                >
                  <PanelLeft className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-6">
              {/* Document Sections Outline (only when reading a report) */}
              {tocItems.length > 0 && status !== "idle" && (
                <div className="space-y-0.5">
                  <div className="px-2 pb-1 text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                    Sections
                  </div>
                  {tocItems.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        document.getElementById(t.id)?.scrollIntoView({ behavior: "smooth" });
                        if (window.innerWidth < 768) setIsSidebarOpen(false);
                      }}
                      className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-100 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 flex items-center gap-2 truncate cursor-pointer"
                    >
                      <span className="font-mono text-[10px] text-neutral-400 w-4 shrink-0">
                        {t.numLabel}
                      </span>
                      <span className="truncate">{t.shortTitle}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Past Reports */}
              <div className="space-y-1">
                <div className="px-2 pb-1 text-[11px] font-medium text-neutral-400 dark:text-neutral-500">
                  History
                </div>
                {!isUnlocked ? (
                  <form onSubmit={handleUnlock} className="px-2 space-y-2">
                    <input
                      type="password"
                      placeholder="Access code"
                      value={accessCode}
                      onChange={(e) => {
                        setAccessCode(e.target.value);
                        setAccessCodeError(false);
                      }}
                      className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs focus:outline-none focus:border-neutral-400"
                    />
                    <button
                      type="submit"
                      className="w-full h-7 rounded-lg bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-xs font-medium cursor-pointer"
                    >
                      Unlock
                    </button>
                  </form>
                ) : pastReports.length === 0 ? (
                  <div className="px-2 py-3 text-xs text-neutral-400">No past reports yet.</div>
                ) : (
                  pastReports.map((r) => {
                    const active = jobId === r.job_id && status !== "idle";
                    return (
                      <div
                        key={r.job_id}
                        onClick={() => openReport(r)}
                        className={`group flex items-center justify-between px-2 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                          active
                            ? "bg-neutral-200/70 dark:bg-neutral-800 text-neutral-950 dark:text-neutral-50 font-medium"
                            : "text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200/40 dark:hover:bg-neutral-800/50 hover:text-neutral-900 dark:hover:text-neutral-200"
                        }`}
                      >
                        <span className="truncate pr-2">{cleanDomain(r.domain || r.job_id)}</span>
                        <button
                          type="button"
                          onClick={(e) => deleteReport(e, r.job_id)}
                          title="Delete"
                          className="opacity-0 group-hover:opacity-100 p-0.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {isUnlocked && (
              <div className="p-3 border-t border-neutral-200/60 dark:border-neutral-800/70 flex items-center justify-between text-[11px] text-neutral-400">
                <span>{creditsFormatted ? `${creditsFormatted} available` : "Authorized"}</span>
                <button
                  type="button"
                  onClick={() => {
                    setIsUnlocked(false);
                    localStorage.removeItem("steward_access_code");
                  }}
                  title="Lock access code"
                  className="hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                >
                  <Lock className="w-3 h-3" />
                </button>
              </div>
            )}
          </aside>
        </>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden print:h-auto print:overflow-visible">
        {/* Whisper-Quiet 48px Top Bar */}
        <header className="h-12 px-4 flex items-center justify-between shrink-0 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            {!isSidebarOpen && (
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                title="Open history & sections"
                className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800/70 transition-colors cursor-pointer"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}

            {status === "idle" ? (
              !isSidebarOpen && (
                <span className="text-sm font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                  Steward
                </span>
              )
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={resetHome}
                  className="text-xs text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors cursor-pointer"
                >
                  Steward
                </button>
                <span className="text-neutral-300 dark:text-neutral-700">/</span>
                <span className="text-xs font-medium text-neutral-900 dark:text-neutral-100 truncate">
                  {activeTitle}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {status === "idle" && !isSidebarOpen && isUnlocked && pastReports.length > 0 && (
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className="px-2.5 py-1 rounded-lg text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800/70 transition-colors cursor-pointer"
              >
                History ({pastReports.length})
              </button>
            )}

            {(status === "running" || status === "completed") && (
              <>
                {status === "running" && (
                  <button
                    type="button"
                    onClick={stopRun}
                    className="h-8 px-2.5 rounded-lg text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800/70 transition-colors cursor-pointer"
                  >
                    Stop
                  </button>
                )}

                {report && (
                  <button
                    type="button"
                    onClick={copyMarkdown}
                    className="h-8 px-2.5 rounded-lg text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800/70 flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
                  </button>
                )}

                {status === "completed" && report && (
                  <button
                    type="button"
                    onClick={() => {
                      const prev = document.title;
                      document.title = `Steward — ${activeTitle}`;
                      window.print();
                      document.title = prev;
                    }}
                    className="h-8 px-2.5 rounded-lg text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800/70 flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">PDF</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsChatOpen(!isChatOpen)}
                  className={`h-8 px-2.5 rounded-lg text-xs flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isChatOpen
                      ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 font-medium"
                      : "text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800/70"
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Ask</span>
                </button>
              </>
            )}

            <ThemeToggle />
          </div>
        </header>

        {/* HOME VIEW: Pure Calm Whitespace + Single Centered Composer */}
        {status === "idle" && (
          <div className="flex-1 flex flex-col items-center justify-center px-4 pb-16 print:hidden">
            <div className="w-full max-w-xl space-y-6">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-center text-neutral-900 dark:text-neutral-100">
                What product would you like to audit?
              </h1>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void startAudit();
                }}
                className="rounded-2xl border border-neutral-200/90 dark:border-neutral-800 bg-white dark:bg-[#1c1c1a] shadow-[0_2px_16px_rgba(0,0,0,0.04)] dark:shadow-[0_4px_24px_rgba(0,0,0,0.25)] transition-colors focus-within:border-neutral-300 dark:focus-within:border-neutral-700"
              >
                <div className="px-4 pt-4 pb-2">
                  <input
                    required
                    autoFocus
                    type="text"
                    placeholder="Enter a website URL or company name…"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    className="w-full bg-transparent text-[15px] text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:outline-none"
                  />
                </div>

                {/* Optional Context Fields — Hidden Unless Requested */}
                {showContextFields && (
                  <div className="px-4 py-3 mt-1 border-t border-neutral-100 dark:border-neutral-800/80 space-y-2.5">
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <input
                        type="url"
                        placeholder="Play Store URL (optional)"
                        value={playStore}
                        onChange={(e) => setPlayStore(e.target.value)}
                        className="h-8 px-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200/80 dark:border-neutral-800 text-xs placeholder:text-neutral-400 focus:outline-none focus:border-neutral-400"
                      />
                      <input
                        type="url"
                        placeholder="App Store URL (optional)"
                        value={appStore}
                        onChange={(e) => setAppStore(e.target.value)}
                        className="h-8 px-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200/80 dark:border-neutral-800 text-xs placeholder:text-neutral-400 focus:outline-none focus:border-neutral-400"
                      />
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Optional notes, ICP, or focus areas…"
                      value={context}
                      onChange={(e) => setContext(e.target.value)}
                      className="w-full p-2.5 rounded-lg bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200/80 dark:border-neutral-800 text-xs placeholder:text-neutral-400 focus:outline-none focus:border-neutral-400 resize-none"
                    />
                  </div>
                )}

                {/* Minimal Bottom Bar */}
                <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShowContextFields(!showContextFields)}
                      className={`h-8 px-2.5 rounded-lg text-xs transition-colors cursor-pointer ${
                        showContextFields || playStore || appStore || context
                          ? "bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 font-medium"
                          : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800/70"
                      }`}
                    >
                      + Context
                    </button>

                    <CustomModelSelect
                      value={aiModel}
                      onChange={handleModelChange}
                      deletedModels={deletedModels}
                      onDeleteModel={handleDeleteModel}
                      onRestoreModels={handleRestoreModels}
                      align="left"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    {!isUnlocked && (
                      <div className="relative w-36 sm:w-40">
                        <input
                          required
                          type={showAccessCode ? "text" : "password"}
                          placeholder="Access code"
                          value={accessCode}
                          onChange={(e) => {
                            setAccessCode(e.target.value);
                            setAccessCodeError(false);
                          }}
                          className={`w-full h-8 pl-2.5 pr-7 rounded-lg bg-neutral-50 dark:bg-neutral-900 border text-xs focus:outline-none ${
                            accessCodeError
                              ? "border-red-500 text-red-500 animate-shake"
                              : "border-neutral-200 dark:border-neutral-800 focus:border-neutral-400"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowAccessCode(!showAccessCode)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                        >
                          {showAccessCode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isStarting || !url.trim()}
                      title="Run audit"
                      className="h-8 w-8 rounded-full bg-neutral-900 hover:bg-neutral-700 dark:bg-neutral-100 dark:hover:bg-neutral-300 text-white dark:text-neutral-950 flex items-center justify-center transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    >
                      {isStarting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ArrowUp className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </form>

              {accessCodeError && (
                <p className="text-xs text-center text-red-500 -mt-3">
                  Invalid access code. Please check and try again.
                </p>
              )}

              {/* Subtle 3-Item Suggestion Line */}
              <div className="flex items-center justify-center gap-2 text-xs text-neutral-400 dark:text-neutral-500">
                <span>Examples:</span>
                {EXAMPLES.map((ex, i) => (
                  <React.Fragment key={ex}>
                    <button
                      type="button"
                      onClick={() => setUrl(`https://${ex}`)}
                      className="hover:text-neutral-800 dark:hover:text-neutral-200 transition-colors cursor-pointer"
                    >
                      {ex}
                    </button>
                    {i < EXAMPLES.length - 1 && <span>·</span>}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ERROR VIEW */}
        {(status === "error" || status === "failed") && (
          <div className="flex-1 flex items-center justify-center p-6 print:hidden">
            <div className="max-w-sm w-full space-y-4 text-center">
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  {isModelNotFoundError ? "Model unavailable" : "Audit interrupted"}
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  {isModelNotFoundError
                    ? `"${failedModel || aiModel}" could not be reached on the gateway. Select another model below.`
                    : errorDetail || "Something went wrong while generating the report."}
                </p>
              </div>

              {status === "failed" && (
                <div className="flex items-center justify-center gap-2">
                  <CustomModelSelect
                    value={aiModel}
                    onChange={handleModelChange}
                    deletedModels={deletedModels}
                    onDeleteModel={handleDeleteModel}
                    onRestoreModels={handleRestoreModels}
                  />
                </div>
              )}

              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void startAudit(aiModel)}
                  className="h-8 px-3.5 rounded-lg bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Retry
                </button>
                <button
                  type="button"
                  onClick={resetHome}
                  className="h-8 px-3.5 rounded-lg text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* REPORT VIEW: Serene Editorial Page + Optional Right Ask Drawer */}
        {(status === "running" || status === "completed") && (
          <div className="flex-1 min-h-0 flex overflow-hidden print:block print:h-auto print:overflow-visible">
            <div className="flex-1 min-w-0 h-full overflow-y-auto print:overflow-visible">
              <div className="max-w-[780px] mx-auto px-5 sm:px-8 py-8 sm:py-12 print:px-0 print:py-0 print:max-w-none">
                {/* Quiet Single-Line Meta / Status Header */}
                <div className="mb-8 pb-4 border-b border-neutral-100 dark:border-neutral-800/80 space-y-3 print:hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <div className="flex items-center gap-2">
                      {status === "running" ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-400" />
                          <span>{deriveStatusLine(liveLogs, status)}</span>
                        </>
                      ) : (
                        <span>
                          {wordCount > 0 ? `${wordCount.toLocaleString()} words` : "Report"}
                          {citationCount > 0 ? ` · ${citationCount} citations` : ""}
                          {consumedFormatted ? ` · ${consumedFormatted}` : ""}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      {siteAudit?.available && (
                        <button
                          type="button"
                          onClick={() => setShowInspectorDrawer(!showInspectorDrawer)}
                          className="inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors cursor-pointer"
                        >
                          <span>Audited pages ({siteAudit.pages?.length || 0})</span>
                          <ChevronDown
                            className={`w-3 h-3 transition-transform ${
                              showInspectorDrawer ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      )}

                      {liveLogs && (
                        <button
                          type="button"
                          onClick={() => setShowLogsDrawer(!showLogsDrawer)}
                          className="inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors cursor-pointer"
                        >
                          <span>Activity log</span>
                          <ChevronDown
                            className={`w-3 h-3 transition-transform ${
                              showLogsDrawer ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Optional Collapsible Crawled Pages & Screenshots */}
                  {showInspectorDrawer && siteAudit?.available && (
                    <div className="pt-2 space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {siteAudit.pages?.map((p, i) => (
                          <a
                            key={i}
                            href={p.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-neutral-50 dark:bg-[#1c1c1a] border border-neutral-200/80 dark:border-neutral-800 text-[11px] text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-neutral-100"
                          >
                            <span className="truncate max-w-[200px]">
                              {p.url?.replace(/^https?:\/\//, "")}
                            </span>
                            <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                          </a>
                        ))}
                        {siteAudit.detected_martech_stack?.map((t) => (
                          <span
                            key={t}
                            className="px-2 py-1 rounded-md bg-neutral-50 dark:bg-[#1c1c1a] border border-neutral-200/60 dark:border-neutral-800 text-[11px] text-neutral-500"
                          >
                            {t}
                          </span>
                        ))}
                      </div>

                      {siteAudit.screenshots && siteAudit.screenshots.length > 0 && (
                        <div className="grid grid-cols-3 gap-2.5">
                          {siteAudit.screenshots.map((shot) => (
                            <button
                              key={shot.filename}
                              type="button"
                              onClick={() => setLightboxShot(shot)}
                              className="group rounded-lg border border-neutral-200/80 dark:border-neutral-800 overflow-hidden text-left bg-neutral-50 dark:bg-neutral-900 cursor-pointer"
                            >
                              <div className="h-24 overflow-hidden">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={shot.data_url}
                                  alt={shot.label}
                                  className="w-full h-full object-cover object-top group-hover:opacity-90 transition-opacity"
                                />
                              </div>
                              <div className="px-2 py-1 text-[10px] text-neutral-500 truncate border-t border-neutral-200/60 dark:border-neutral-800">
                                {shot.label}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Optional Collapsible Activity Log */}
                  {showLogsDrawer && (
                    <div className="p-3 max-h-48 overflow-y-auto rounded-xl bg-neutral-50 dark:bg-[#1c1c1a] border border-neutral-200/70 dark:border-neutral-800 font-mono text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap">
                      {liveLogs}
                      <div ref={logsEndRef} />
                    </div>
                  )}
                </div>

                {/* Print Header */}
                <div className="hidden print:flex items-baseline justify-between pb-4 mb-8 border-b border-neutral-300">
                  <div>
                    <div className="text-lg font-semibold">Steward Growth Audit</div>
                    <div className="text-xs text-neutral-500">{activeTitle}</div>
                  </div>
                  <div className="text-xs text-neutral-500">
                    {new Date().toLocaleDateString("en-US", {
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </div>
                </div>

                {/* Editorial Report Body */}
                <article ref={reportRef} onMouseUp={handleMouseUp}>
                  {report ? (
                    <div className="editorial-prose prose prose-neutral dark:prose-invert max-w-none text-[15px]">
                      {renderedReport}
                    </div>
                  ) : (
                    <div className="py-24 text-center space-y-2">
                      <p className="text-sm text-neutral-500 dark:text-neutral-400">
                        Gathering live product &amp; market evidence…
                      </p>
                      <p className="text-xs text-neutral-400 dark:text-neutral-500">
                        Sections will appear here automatically as they are drafted.
                      </p>
                    </div>
                  )}
                </article>
              </div>
            </div>

            {/* Clean Slide-Over Ask Drawer (Closed by Default) */}
            {isChatOpen && (
              <aside className="fixed lg:static inset-y-0 right-0 z-30 w-[min(92vw,22rem)] sm:w-96 shrink-0 h-full bg-[#f9f9f8] dark:bg-[#10100f] border-l border-neutral-200/80 dark:border-neutral-800 flex flex-col print:hidden">
                <div className="h-12 px-4 flex items-center justify-between border-b border-neutral-200/60 dark:border-neutral-800/70">
                  <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    Ask follow-up
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsChatOpen(false)}
                    className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {chatMessages.length === 0 ? (
                    <div className="h-full flex flex-col justify-end space-y-2 pb-2">
                      <p className="text-xs text-neutral-400 dark:text-neutral-500 px-1 mb-1">
                        Select text in the report to quote it, or ask anything:
                      </p>
                      {report &&
                        STARTER_QUESTIONS.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => void sendChat(undefined, q)}
                            className="w-full text-left px-3 py-2 rounded-xl bg-white dark:bg-[#1c1c1a] border border-neutral-200/80 dark:border-neutral-800 text-xs text-neutral-700 dark:text-neutral-300 hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors cursor-pointer"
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
                          className={`max-w-[90%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed prose prose-xs ${
                            msg.role === "user"
                              ? "bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 prose-invert dark:prose-neutral"
                              : "bg-white dark:bg-[#1c1c1a] border border-neutral-200/80 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 dark:prose-invert"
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
                            className="p-0.5 text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
                            title="Copy"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          {msg.role === "user" && i >= chatMessages.length - 2 && (
                            <button
                              type="button"
                              onClick={() => editChatMsg(i)}
                              className="p-0.5 text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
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
                    <div className="text-xs text-neutral-400 px-1">Thinking…</div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                <div className="p-3 border-t border-neutral-200/60 dark:border-neutral-800/70 space-y-2">
                  {chatContext && (
                    <div className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-neutral-200/60 dark:bg-neutral-800 text-[11px] text-neutral-600 dark:text-neutral-300">
                      <span className="line-clamp-2">&ldquo;{selectedSnippet}&rdquo;</span>
                      <button
                        type="button"
                        onClick={() => {
                          setChatContext("");
                          setSelectedSnippet("");
                        }}
                        className="text-neutral-400 hover:text-neutral-800 dark:hover:text-white shrink-0 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => void sendChat(e)}
                    className="flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#1c1c1a] border border-neutral-200 dark:border-neutral-800 px-2.5 py-1.5"
                  >
                    <input
                      id="ask-input"
                      type="text"
                      placeholder="Ask a question…"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      disabled={isChatLoading}
                      className="flex-1 bg-transparent text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isChatLoading || (!chatInput.trim() && !chatContext)}
                      className="h-6 w-6 rounded-full bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-950 flex items-center justify-center disabled:opacity-25 cursor-pointer shrink-0"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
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
