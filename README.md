<div align="center">
  <img src="frontend/public/logo.png" alt="Steward Icon" width="100" />
  <h1>STEWARD® Growth Signal Agent</h1>
  <p><strong>Production Multimodal RAG, Async Audit Workers &amp; LLM Evaluation Platform</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Next.js-15+-black?style=for-the-badge&logo=next.js" alt="Next.js" />
    <img src="https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" />
    <img src="https://img.shields.io/badge/Celery%20%2B%20Redis-DC382D?style=for-the-badge&logo=redis&logoColor=white" alt="Celery and Redis" />
    <img src="https://img.shields.io/badge/LangChain-121212?style=for-the-badge&logo=chainlink&logoColor=white" alt="LangChain" />
    <img src="https://img.shields.io/badge/Langfuse-Observability-1E293B?style=for-the-badge" alt="Langfuse" />
  </p>
</div>

<br/>

**Steward Growth Signal Agent** is an autonomous growth-intelligence and multimodal RAG platform built by **Steward Agency**. Given a target company URL (and optional iOS/Android app links), it plans commercial hypotheses, gathers live web evidence, cross-references mobile app reviews, retrieves curated UX/growth case studies and books, synthesizes a cited 7-section executive audit report, and validates every claim at the code level.

---

## Key Capabilities

* **Autonomous 7-Section Growth Audit Engine**: Formulates 3–5 commercial hypotheses (`onboarding_friction`, `pricing_confusion`, etc.), executes guarded web searches via Tavily, scrapes Apple App Store and Google Play Store reviews, and drafts a structured 15–20 page report with inline `data-source-id` citations.
* **Two-Stage Multimodal RAG & LangChain Interop**:
  * **Multimodal Ingestion ([ingest.py](backend/src/retrieval/ingest.py))**: Extracts text from PDFs, isolates embedded diagrams/flowcharts via PyMuPDF (`fitz`), captions visual artifacts with a Vision-Language Model (VLM), chunks content, and upserts deterministic SHA-256 chunk IDs into ChromaDB using FastEmbed (`BAAI/bge-small-en-v1.5`) with inter-process file locking (`fcntl.flock`).
  * **Growth Cases Reranker ([reranker.py](backend/src/retrieval/reranker.py))**: `GrowthCaseRetriever` (`BaseRetriever`) over-fetches 20 candidates from ChromaDB and passes them to `HeuristicCaseReranker` (`BaseDocumentCompressor`), boosting actionable `principle` chunks (`+0.08`), penalizing narrative `observation` beats (`-0.05`), and applying capped stage/topic/title alignment boosts (`max_metadata_boost=0.14`).
  * **Internal Books Reranker ([reranker.py](backend/src/retrieval/reranker.py))**: `InternalDocumentRetriever` + `HybridDocumentReranker` over-fetches 15 book chunks, scores lexical query coverage + VLM diagram descriptions, and filters short fragments and Table-of-Contents noise.
* **Code-Level Citation Verification**: `_verify_and_repair_draft()` validates every inline `data-source-id` against registered tool outputs from the current run, strips unverified claims/statistics (`%`, `$`, `Nx`), protects fenced code blocks, logs removals to `verification_log.json`, and runs a strict grammar-repair pass that rejects hallucinated numbers.
* **Async Job Queue & Stage Streaming (Redis + Celery)**:
  * Non-blocking endpoints (`POST /api/audits`, `POST /api/audits/ingest`, `POST /api/analyze`) immediately return `202 Accepted` with a `job_id` and idempotency deduplication (`X-Idempotency-Key`).
  * `AuditJobStore` persists pipeline stages (`INGESTING → RETRIEVING → GENERATING → COMPLETED / STOPPED / FAILED / DEAD_LETTER`) in Redis (with automatic in-memory fallback for zero-Redis local dev).
  * Supports SSE progress streaming (`GET /api/audits/{job_id}/stream`), active Celery task revocation (`POST /api/stop/{job_id}`), exponential-backoff retries with jitter, and Dead-Letter Queue inspection (`GET /api/audits/dlq/items`).
* **Multi-Provider LLM Routing & Prompt Caching ([providers.py](backend/src/agent/providers.py))**:
  * `LLMProviderRouter` routes across the configured AI gateway, direct **Anthropic SDK** (`AnthropicCachedChatModel`), **AWS Bedrock Converse** (`BedrockConverseChatModel` for Claude & Amazon Nova), **OpenAI**, and **Groq**.
  * Automatically applies ephemeral prompt-cache breakpoints (`cache_control` / `cachePoint`) or prefix-stable prompt ordering for long system prompts, tracking token usage and cost savings in `cache_metrics.json`.
* **Next.js 15+ Web Interface ([frontend/](frontend/))**: Interactive report viewer with dark mode, live activity log polling, contextual highlight-to-chat follow-ups, model tier selector, and print-optimized PDF export.

---

## Observability with Langfuse Cloud (`https://cloud.langfuse.com/`)

StewardAgent integrates **[Langfuse Cloud](https://cloud.langfuse.com/)** (via `langfuse` v5 OpenTelemetry SDK in [langfuse_tracer.py](backend/src/observability/langfuse_tracer.py)) to provide full trace-level visibility across every audit and ingestion pipeline:

* **End-to-End Trace Waterfall**: Each company audit creates a single trace grouping child observations across every pipeline stage:
  * Hypothesis planning & 7-section LLM generation calls (`generation` with model, prompt version `v4.1`, input/output/cached token counts, and USD cost telemetry)
  * Tavily live web searches (`tool`)
  * ChromaDB case-study & internal document lookups (`retriever`)
  * Heuristic and hybrid reranker passes (`span`)
  * VLM image-captioning calls during PDF ingestion (`generation`)
  * Citation verification & repair (`guardrail`)
* **Latency & Error Diagnostics**: Pinpoints which external API call, retrieval query, or synthesis turn caused slowdowns or failures, attaching error levels and status messages automatically.
* **Prompt Versioning & Audit Trail**: Tags observations with `prompt_name` and `prompt_version` so quality/latency changes can be compared across prompt iterations.
* **Zero-Config Local Fallback**: Every span is simultaneously appended to per-run `traces.jsonl` files under `backend/Reports/<run>/`—so local development and tests work identically even when Langfuse keys are not configured.

To enable Langfuse Cloud telemetry, create a free project at [https://cloud.langfuse.com/](https://cloud.langfuse.com/) and add your `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` to `backend/.env`.

---

## Architecture Overview

```text
Next.js Frontend (/frontend)
   │  /api/* rewrite + X-API-Key
   ▼
FastAPI Server (backend/server.py) ──► Redis (Job State, Broker DB 0, Results DB 1, DLQ)
   │                                         │
   │ 202 Accepted + SSE / Status Polling     ▼
   └────────────────────────────────► Celery Worker (backend/src/workers/)
                                             │
                                             ▼
                                      StewardAgent (backend/src/agent/)
                                       ├── LLMProviderRouter (Gateway / Anthropic / Bedrock / OpenAI / Groq)
                                       ├── GrowthCaseRetriever + HeuristicCaseReranker (ChromaDB)
                                       ├── InternalDocumentRetriever + HybridDocumentReranker (ChromaDB)
                                       ├── Tavily Web Search + App/Play Store Review Scraper
                                       └── StewardTracer ──► Langfuse Cloud (https://cloud.langfuse.com/) + traces.jsonl
```

### Repository Layout

```text
StewardAgent/
├── .github/workflows/
│   ├── ci.yml                     # Ruff lint + Pytest (Python 3.11/3.12) + GHCR Docker builds on release tags
│   ├── eval.yml                   # Scheduled / manual retrieval & RAGAS quality gate (--fail-under)
│   └── sync-public.yml            # Syncs frontend & docs to public repository
├── backend/
│   ├── Dockerfile                 # Multi-stage Python 3.12 runtime image (non-root user)
│   ├── main.py                    # Interactive CLI for ingestion and local audits
│   ├── server.py                  # FastAPI server (/api/analyze, /api/audits, SSE, chat, DLQ)
│   ├── run_agent.py               # Subprocess runner entrypoint
│   ├── evals/
│   │   ├── retrieval_golden.json  # 30 curated growth-strategy benchmark queries & ground truth
│   │   ├── benchmark_retrieval.py # Fast IR benchmark against local ChromaDB
│   │   └── eval_ragas.py          # IR + RAGAS (LLM-judged via --use-ragas-llm) evaluation CLI
│   ├── prompts/
│   │   └── master_system_prompt.txt
│   ├── src/
│   │   ├── agent/                 # StewardAgent loop, LLMProviderRouter, ModelGatewayManager
│   │   ├── observability/         # StewardTracer (Langfuse Cloud v5 + local JSONL)
│   │   ├── retrieval/             # PyMuPDF + VLM ingestion, BaseRetriever & BaseDocumentCompressor
│   │   └── workers/               # Celery app (Redis/SQS), AuditJobStore, resilient retry/DLQ tasks
│   └── tests/                     # Pytest suite (workers, rerankers, verification, caching, tracing)
├── frontend/                      # Next.js 15+ (React 19, Tailwind CSS v4) web interface
└── docker-compose.yml             # Redis + FastAPI API + Celery worker stack
```

---

## Getting Started

### Prerequisites
* Node.js 18+
* Python 3.11 or 3.12
* Docker (optional, for Redis or full containerized stack)
* API keys for your chosen LLM provider (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, AWS Bedrock, or configured AI gateway), `TAVILY_APIS`, and optionally [Langfuse Cloud](https://cloud.langfuse.com/).

### 1. Clone & Configure Environment

```bash
git clone https://github.com/pundhiranshul/StewardAgent.git
cd StewardAgent
npm install
```

Create `backend/.env` from `backend/.env.example`:

```bash
cp backend/.env.example backend/.env
```

Example `backend/.env` configuration (replace placeholders with your own keys):

```env
# LLM Provider (gateway | anthropic | bedrock | openai | groq)
LLM_PROVIDER=openai
AI_MODEL=gpt-4o
OPENAI_API_KEY=your_openai_api_key

# Optional: Langfuse Cloud Observability (https://cloud.langfuse.com/)
LANGFUSE_PUBLIC_KEY=your_langfuse_public_key
LANGFUSE_SECRET_KEY=your_langfuse_secret_key
LANGFUSE_BASE_URL=https://cloud.langfuse.com

# Web Search & Security
TAVILY_APIS=your_tavily_api_key
BACKEND_API_KEY=change-this-secret-key

# Optional: Redis + Celery
REDIS_URL=redis://localhost:6379/0
CELERY_BROKER_TYPE=redis
CELERY_BROKER_URL=redis://localhost:6379/0
CELERY_RESULT_BACKEND=redis://localhost:6379/1
```

### 2. Local Development Setup

```bash
# Backend
cd backend
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt

# Frontend
cd ../frontend
npm install
```

Run both frontend and backend concurrently from the repo root:

```bash
npm run dev
```

* Frontend: `http://localhost:3000`
* Backend API: `http://localhost:8000`

*(To process audits via Celery asynchronously, start Redis and a Celery worker alongside the API server, or use Docker Compose below.)*

### 3. Containerized Stack (Docker Compose)

Starts Redis, FastAPI (`steward-api`), and the Celery worker (`steward-celery-worker`):

```bash
docker compose up --build
```

---

## Testing, Linting & Evaluations

Install dev dependencies in `backend/`:

```bash
cd backend
pip install -r requirements-dev.txt
```

### Lint & Unit/Integration Tests

```bash
cd backend
ruff check .
STEWARD_DISABLE_REDIS=true CELERY_TASK_ALWAYS_EAGER=true pytest -v
```

### Retrieval & RAGAS Evaluation Suite

Run the deterministic retrieval benchmark against your local ChromaDB `growth_cases` collection:

```bash
cd backend
python -m evals.eval_ragas --use-chroma --top-k 3 --fetch-k 12
```

Run live LLM-judged **RAGAS** metrics (`context_precision`, `context_recall`, `faithfulness`, `answer_relevancy`) on a subset:

```bash
cd backend
python -m evals.eval_ragas --use-chroma --use-ragas-llm --subset 5 --fail-under
```

### Key Endpoints

All protected endpoints require the `X-API-Key` header matching `BACKEND_API_KEY`:

* `POST /api/audits` — Enqueue an async audit (`202 Accepted`, supports `X-Idempotency-Key`)
* `GET /api/audits/{job_id}` — Poll stage (`INGESTING` / `RETRIEVING` / `GENERATING` / `COMPLETED` / `STOPPED`), progress percentage, and report
* `GET /api/audits/{job_id}/stream` — Server-Sent Events (SSE) live stage updates
* `POST /api/stop/{job_id}` (or `POST /api/audits/{job_id}/stop`) — Stop a running subprocess or revoke an active Celery worker task
* `POST /api/audits/ingest` — Enqueue multimodal PDF + VLM ingestion
* `GET /api/audits/dlq/items` — Inspect failed jobs routed to the Dead-Letter Queue
* `POST /api/chat` — Contextual follow-up chat over selected report excerpts

---

## License

This project is licensed under the **PolyForm Noncommercial License 1.0.0**. See [LICENSE.md](LICENSE.md) for the full terms.
