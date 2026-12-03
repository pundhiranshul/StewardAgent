<div align="center">
  <img src="frontend/public/logo.png" alt="Steward Icon" width="100" />
  <h1>STEWARD® Growth Signal Agent</h1>
  <p><strong>Autonomous Growth Intelligence &amp; Audit Platform</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Next.js-15+-black?style=for-the-badge&logo=next.js" alt="Next.js" />
    <img src="https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" />
    <img src="https://img.shields.io/badge/LangChain-121212?style=for-the-badge&logo=chainlink&logoColor=white" alt="LangChain" />
    <img src="https://img.shields.io/badge/Langfuse-Observability-1E293B?style=for-the-badge" alt="Langfuse" />
  </p>
</div>

<br/>

**Steward Growth Signal Agent** is an autonomous growth-intelligence platform built by **Steward Agency** ([hellosteward.agency](https://www.hellosteward.agency/audit)). Given a company URL and optional mobile app links, Steward synthesizes public market signals, user feedback, and internal research into an executive-ready growth audit report with grounded citations.

---

## Key Capabilities

* **Autonomous Growth Audits**: Investigates key commercial hypotheses using live web intelligence and mobile app review signals to produce a structured multi-section executive report.
* **Multimodal Knowledge Retrieval**: Combines text and visual document understanding with custom retrieval and ranking to surface relevant benchmarks and growth case studies.
* **Citation Grounding**: Verifies claims against collected run evidence before finalizing deliverables.
* **Asynchronous Execution & Live Progress**: Runs long-running audits in the background with live activity streaming, cancellation support, and saved report history.
* **Multi-Provider LLM Support**: Supports dynamic model selection across frontier and fast tiers, prompt caching, and live model health discovery.
* **Interactive Web Workspace ([frontend/](frontend/))**: Next.js 15+ interface featuring dark/light themes, real-time log monitoring, credit usage tracking, highlight-to-chat follow-ups, and print-ready PDF export.

---

## Observability with Langfuse Cloud (`https://cloud.langfuse.com/`)

Steward integrates **[Langfuse Cloud](https://cloud.langfuse.com/)** to monitor production AI reliability, quality, and cost:

* **End-to-End Trace Visibility**: Captures request traces across planning, retrieval, tool execution, and report synthesis.
* **Latency & Error Diagnostics**: Identifies slow model calls, external API bottlenecks, or failed runs quickly.
* **Token & Cost Telemetry**: Tracks input/output/cached token usage and spend across model tiers.

To enable Langfuse Cloud telemetry, create a project at [https://cloud.langfuse.com/](https://cloud.langfuse.com/) and configure `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, and `LANGFUSE_BASE_URL` in your environment.

---

## Tech Stack

* **Frontend**: Next.js 15+ (React, TypeScript, Tailwind CSS)
* **Backend & Workers**: Python, FastAPI, LangChain, Redis, Celery
* **Observability & Search**: Langfuse Cloud, Tavily Web Search
* **Deployment**: Docker Compose, Vercel, GitHub Actions CI

---

## Quick Start

1. **Clone and install dependencies**:
   ```bash
   git clone https://github.com/pundhiranshul/StewardAgent.git
   cd StewardAgent
   npm install
   ```

2. **Configure environment**:
   Copy `backend/.env.example` to `backend/.env` and add your API keys (LLM provider credentials, `TAVILY_APIS`, `BACKEND_API_KEY`, and optional `LANGFUSE_*` keys).

3. **Run locally** (or start the full stack with Docker Compose):
   ```bash
   # Local frontend + backend
   npm run dev

   # Or containerized stack
   docker compose up --build
   ```

---

## License

This project is licensed under the **PolyForm Noncommercial License 1.0.0**. See [LICENSE.md](LICENSE.md) for the full terms.
