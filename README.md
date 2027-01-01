# Uveriq — Multi-Tenant AI Service Control Plane

<p align="center">
  <strong>Create ready-to-serve AI services:</strong>&nbsp;
  <strong>Chatbot (Multi-Memory RAG)</strong> &nbsp;•&nbsp;
  <strong>Tool Agent (REST + MCP + RAG)</strong> &nbsp;•&nbsp;
  <strong>Automation (Task & Lead Workflows)</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js_16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/PostgreSQL_+_pgvector-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL + pgvector" />
  <img src="https://img.shields.io/badge/Prisma-2D3748?style=for-the-badge&logo=prisma&logoColor=white" alt="Prisma" />
  <img src="https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/Groq-F55036?style=for-the-badge&logo=groq&logoColor=white" alt="Groq" />
  <img src="https://img.shields.io/badge/Google_Gemini-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Google Gemini" />
  <img src="https://img.shields.io/badge/MCP-111827?style=for-the-badge&logo=modelcontextprotocol&logoColor=white" alt="Model Context Protocol" />
  <img src="https://img.shields.io/badge/Inngest-6366F1?style=for-the-badge&logo=inngest&logoColor=white" alt="Inngest" />
  <img src="https://img.shields.io/badge/Upstash_Redis-00E9A3?style=for-the-badge&logo=redis&logoColor=111827" alt="Upstash Redis" />
  <img src="https://img.shields.io/badge/Razorpay-0C2451?style=for-the-badge&logo=razorpay&logoColor=3395FF" alt="Razorpay" />
  <img src="https://img.shields.io/badge/NextAuth-000000?style=for-the-badge&logo=auth0&logoColor=white" alt="NextAuth" />
</p>

<p align="center">
  <img src="public/webscreenshots/UveriqHomePage.png" alt="Uveriq Home Page and AI Service Control Plane" width="100%" />
</p>

| Ready-to-Serve Service | What It Does | Status |
| :--- | :--- | :---: |
| **🤖 Chatbot (Multi-Memory RAG)** | Grounded knowledge-base chatbots across **3 memory types** (`simple`, `short_term`, `long_term`), file-type-aware chunking, hybrid RRF retrieval, custom guardrails, fallback lead capture, and embeddable widgets. | **Live** |
| **⚡ Tool Agent** | Multi-round function-calling agents unifying **custom REST APIs**, **remote MCP servers** (Streamable HTTP JSON-RPC 2.0), one-click public API tools, and isolated per-agent RAG — protected by call-time DNS SSRF guards. | **Live** |
| **🔄 Automation** | Lead qualification & follow-up drafting engine evolving into a full **Task Automation Workflow** builder with multi-step triggers and actions. | **Beta / Roadmap** |

**Uveriq** is a full-stack, multi-tenant AI SaaS platform for building, grounding, orchestrating, testing, embedding, and monitoring production AI services from a single control plane. Organizations can deploy **RAG Chatbots** (across three memory modes), **Tool-Calling Agents** (unifying REST APIs, remote **MCP** servers, and isolated RAG knowledge bases), and an upcoming **Task Automation Workflow** engine — all backed by API-key-authenticated streaming endpoints, embeddable vanilla JS widgets, Razorpay billing, live analytics, and a quantitative **60-question Retrieval & Faithfulness Evaluation suite**.

---

## Key Highlights for Recruiters & Engineering Reviewers

- **Measured Retrieval Engineering (Not Vibes):** Built an offline + online 60-question retrieval evaluation harness (`evals/run-eval.mjs`) and improved file-type-aware retrieval across 3 measurable iterations:
  - **Evidence Recall@1:** `38.0%` → **`68.0%`** (**+30.0 pp**)
  - **Evidence Recall@3:** `56.0%` → **`92.0%`** (**+36.0 pp**)
  - **Evidence Recall@5:** `66.0%` → **`96.0%`** (**+30.0 pp**)
  - **MRR:** `0.481` → **`0.806`** (**+0.325**)
  - **Doc Recall@3 & @5:** **`100.0%`**
- **File-Type-Aware RAG Pipeline:** Specialized chunking per format (`table_rows` for CSV/TSV, `markdown_sections` with heading breadcrumbs, `json_records`, `pdf_pages` with `mergePages: false`, and `recursive_text`) routed through a single shared ingestion pipeline with idempotent `pgvector` inserts and Inngest `onFailure` rollback.
- **Hybrid Retrieval (RRF):** Parallel `pgvector` cosine similarity search (`<=>`) and normalized lexical matching (with `camelCase`/`snake_case` identifier splitting) fused via **Reciprocal Rank Fusion (`k = 60`)**.
- **Resilient 3-Tier LLM Fallback with Mid-Stream Continuation:** Automatic rollover from **Groq `openai/gpt-oss-120b` → Groq `openai/gpt-oss-20b` → Google Gemini `gemini-2.5-flash`** on HTTP `429`/TPM limits or `5xx` errors — preserving partial streamed tokens so answers never stop midway.
- **Production Tool-Calling & MCP Architecture:** Multi-round orchestration (`MAX_TOOL_ROUNDS = 3`) unifying custom REST APIs, zero-setup public tools, **remote Streamable HTTP MCP servers** (JSON-RPC 2.0), and isolated per-agent RAG — protected by **call-time DNS-validated SSRF guards** (`assertUrlIsSafe`), timeouts, and response-size caps.
- **Full-Stack SaaS Engineering:** Multi-tenant RBAC (`OWNER` / `ADMIN` / `MEMBER`), SHA-256 hashed API keys, Upstash Redis fail-open rate limiting, Razorpay webhook-verified subscriptions with atomic quota sync, live playground streaming, analytics dashboards, and a hidden `/admin` operations console.

---

## Core Platform Capabilities

### 1. RAG Chatbots (Three Memory Modes)
Create grounded knowledge-base chatbots powered by uploaded documents (`PDF`, `TXT`, `CSV`, `TSV`, `MD`, `JSON` up to 10 MB) with custom system prompts, temperature sliders, `restrictToContext` anti-hallucination guardrails, and fallback email lead capture:
- **Simple Memory (`simple`):** Stateless per-turn grounded retrieval — lowest latency and cost for FAQ/documentation bots.
- **Short-Term Memory (`short_term`):** Maintains a rolling conversational context window across multi-turn visitor sessions.
- **Long-Term Memory (`long_term`):** Extracts and retrieves per-visitor semantic facts stored in `UserMemory` (`vector(384)`) via `pgvector` similarity search, plus incremental `summarizedUpTo` conversation compression (`max_tokens: 300`) to keep token growth bounded.

### 2. Tool Agent Creation & MCP Orchestration
Build autonomous tool-using agents that combine live external actions with private grounded documents:
- **Custom REST API Tools:** Define any `GET`/`POST` endpoint with custom headers and a JSON Schema parameter spec the LLM extracts automatically.
- **Remote MCP Server Integration:** Connect any **Streamable HTTP MCP** server (JSON-RPC 2.0 / SSE, protocol `2024-11-05`). Uveriq runs `tools/list` auto-discovery and encodes each remote tool via `#mcp_tool=<toolName>`.
- **Built-In Ready-to-Use Tools:** One-click public API tools (Weather via Open-Meteo, City Geocoding, Currency Exchange via Frankfurter, Wikipedia Search, Book Search, Tech News Search).
- **Isolated Agent Knowledge Base (RAG):** Private per-agent documents stored under an internal hidden chatbot (`memoryType: "tool_agent_kb"`, `Service.status: "INTERNAL"`) automatically enabling the `search_knowledge_base` tool.
- **Live Execution Tracing:** Streaming NDJSON status protocol (`X-Stream-Events: 1`) powers Claude-style thinking states and real-time tool invocation pills (`get_weather`, `search_wikipedia`, `search_knowledge_base`).
- **Call-Time SSRF Guard:** Every outbound HTTP and MCP call resolves DNS *at execution time* to block loopback, RFC-1918 private ranges, cloud metadata (`169.254.0.0/16`), and private IPv6 addresses.

### 3. Future / In-Progress Feature: Task Automation Workflow
- **Lead Qualification & Automated Follow-Up Engine (`AutomationAgent`):** Screens inbound website form submissions against plain-language `qualificationCriteria` and `redFlags`, assigns a `0–1` numeric score with `aiReasoning`, and drafts personalized follow-up emails when qualified.
- **Roadmap:** Expanding this foundation into a broader **Task Automation Workflow** builder supporting multi-step triggers, conditional branching, webhook actions, and scheduled agent runs.

### 4. Interactive Website Assistant (Draggable / Movable)
- The floating **Uveriq Assistant** widget ([`components/mascot/uveriq-guide.tsx`](components/mascot/uveriq-guide.tsx)) is **fully movable/draggable with a mouse cursor or touch/hand gesture**, persisting its screen position in `localStorage`.
- Powered by the admin-managed `/api/site-chat` RAG backend with seamless fallback to instant client-side FAQ guidance and interactive onboarding tours.

---

## Architecture Overview

```mermaid
flowchart LR
    Visitor["Website Visitor / Widget / API Client"] -->|Bearer API Key or Session| API["Next.js App Router API\n(/api/chat/*, /api/chat/tool/*)"]
    API --> Guard["Origin Allowlist + Upstash Rate Limit\n+ Quota Enforcement"]
    Guard --> RAG["Hybrid Retrieval Engine\n(pgvector <=> + Lexical RRF k=60)"]
    Guard --> ToolEngine["Tool Agent Orchestrator\n(MAX_TOOL_ROUNDS = 3)"]
    ToolEngine --> SSRF["Call-Time DNS SSRF Guard\n(assertUrlIsSafe)"]
    SSRF --> Ext["REST APIs & Remote MCP Servers\n(JSON-RPC 2.0 / SSE)"]
    ToolEngine --> RAG
    RAG --> LLM["3-Tier LLM Fallback Chain\nGroq 120B → Groq 20B → Gemini 2.5 Flash"]
    ToolEngine --> LLM
    Upload["Document Upload\n(PDF, TXT, CSV, TSV, MD, JSON)"] --> Ingest["Inngest / Sync Ingestion\n(unpdf + chunkDocumentByType)"]
    Ingest --> Embed["384-dim Embeddings\n(Gemini / OpenAI / HF / Offline Hashing)"]
    Embed --> DB[("PostgreSQL + pgvector\n(Prisma ORM)")]
    RAG --> DB
    LLM --> Stream["Streaming Response\n(+ NDJSON Tool Events)"]
```

### Tech Stack
- **Frontend & API:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Recharts
- **Database & Vector Store:** PostgreSQL (Supabase) with `pgvector` (`vector(384)`), Prisma ORM
- **LLM & Embeddings:** Groq SDK (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`), Google Gemini (`gemini-2.5-flash`, `gemini-embedding-001`), OpenAI (`text-embedding-3-small`), Hugging Face (`all-MiniLM-L6-v2`), offline deterministic n-gram hashing vectorizer
- **Background Jobs & Storage:** Inngest v4 (`retries: 2`, `onFailure` rollback), Supabase Storage, `unpdf`
- **Auth, Billing & Security:** NextAuth (Credentials + Google OAuth, JWT sessions), Razorpay (HMAC-SHA256 verified webhooks), Upstash Redis (fail-open rate limiting), SHA-256 hashed API keys, call-time DNS SSRF guard, Resend email

---

## Product Screenshots

> *Note: Screenshots of the chatbot interface showcase features shared across all three chatbot memory types (`simple`, `short_term`, `long_term`).*

### 1. Tool Agent Interactive Playground (Live Tool Execution Tracing)
Live streaming sandbox showing multi-tool orchestration (`get_weather` + `search_wikipedia`) with real-time execution pills, markdown rendering, and isolated RAG access in one interface.

![Tool Agent Interactive Playground](public/webscreenshots/ToolAgentPlayground.png)

### 2. Connect Remote MCP Server (Streamable HTTP Auto-Discovery)
Connect any custom remote **Model Context Protocol (MCP)** server over JSON-RPC 2.0 or SSE with optional Bearer auth headers and automatic `tools/list` discovery.

![Connect Remote MCP Server](public/webscreenshots/ToolAgentAddtoolwithMCP.png)

### 3. Tool Agent Configured Tools & Ready-to-Use API Catalog
Manage active REST API tools, the auto-attached `search_knowledge_base` RAG tool, and connect free public APIs (Live Weather, City Geocoding, Currency Exchange, Wikipedia, Books, Tech News) in one click.

![Tool Agent Tools and Catalog](public/webscreenshots/ToolAgentOurCustomMadeTools.png)

### 4. Custom REST API Tool Builder
Register any external `GET`/`POST` endpoint with custom JSON headers, natural-language descriptions that guide the LLM, and JSON Schema parameter definitions — guarded at call time against SSRF.

![Add Custom API Tool](public/webscreenshots/ToolAgentAddanyAPITool.png)

### 5. Tool Agent Isolated RAG Knowledge Base
Upload private `PDF`, `TXT`, `CSV`, `TSV`, `MD`, or `JSON` documents exclusively scoped to a single Tool Agent, with toggle enable/disable and delete controls.

![Tool Agent RAG Ingestion](public/webscreenshots/ToolAgentRagInggestionPage.png)

### 6. Tool Agent Telemetry & Analytics
Monitor unique chat sessions, total turns, average API latency, token breakdown (in/out), monthly plan quota utilization, active capability counts, and recent session logs.

![Tool Agent Analytics](public/webscreenshots/ToolAgentAnalysisPage.png)

### 7. Tool Agent API Keys & Embed Snippets
Generate SHA-256-hashed API keys and copy production-ready **HTML Script**, **React / Next.js**, or **cURL API** integration snippets for `public/tool-widget.js`.

![Tool Agent API Keys and Embed Code](public/webscreenshots/ToolAgentAPIKeysgeneratePage.png)

### 8. Tool Agent Model & System Configuration
Choose the inference model (`GPT-OSS 120B` recommended), tune temperature for deterministic tool selection, edit the system prompt, and customize widget branding.

![Tool Agent Settings](public/webscreenshots/ToolAgentSettingsPage.png)

### 9. Chatbot Interactive Playground (Grounded RAG Streaming)
Test any **Chatbot** in a live sandbox with context-grounding indicators, formatted markdown responses, document counts, and session reset — no API key required.

![Chatbot Playground](public/webscreenshots/ChatbotPlaygroundPage.png)

### 10. Chatbot Analytics & Grounded Accuracy Tracking
Dedicated telemetry tracking interactive visitor sessions, total user messages, **grounded answer accuracy vs. fallback responses**, average end-to-end LLM latency, and 14-day Area/Bar traffic charts.

![Chatbot Analytics](public/webscreenshots/ChatbotAnalysisPage.png)

### 11. Chatbot Knowledge Document Ingestion
Drag-and-drop uploader supporting `PDF`, `TXT`, `CSV`, `TSV`, `MD`, and `JSON` files up to 10 MB, routed through file-type-aware chunking and `pgvector` indexing with live status badges.

![Chatbot Document Ingestion](public/webscreenshots/ChatbotOverviewPage.png)

### 12. Chatbot Embeddable Widget Code (HTML / React / cURL)
One-time secret key modal providing copy-ready **HTML Script**, **React / Next.js**, and **cURL** snippets to embed `public/widget.js` on any website in seconds.

![Chatbot Embeddable Widget Code](public/webscreenshots/ChatbotGetEmbeddableWidgetCode.png)

### 13. Chatbot Prompt, Temperature & Guardrails Settings
Fine-tune response temperature (grounded vs. creative), author custom system prompts, and enforce strict context-boundary guardrails to minimize hallucinations.

![Chatbot Settings](public/webscreenshots/ChatbotSettingsPage.png)

### 14. Chatbots Workspace Directory
Filter and manage all deployed chatbots across status badges (`ready` / `draft`), document counts, and active API keys.

![Chatbots Directory](public/webscreenshots/ChatbotsAllChatbotListPage.png)

### 15. Movable Website Assistant Chatbot (Cursor & Touch Draggable)
Uveriq's own floating assistant widget — **movable anywhere on screen with a mouse cursor or touch/hand gesture** — backed by `/api/site-chat` RAG retrieval with seamless FAQ fallback.

![Uveriq Movable Assistant Chatbot](public/webscreenshots/UveriqAssistantChatbot.png)

### 16. Razorpay-Backed Billing & Quota Management
Subscription tiers (`Free`, `Starter`, `Pro`, `Scale`) with real-time message quota progress bars, recurring subscription controls, and HMAC-SHA256 verified Razorpay webhooks.

![Razorpay Billing Page](public/webscreenshots/RazorpayBackedBillingPage.png)

### 17. Multi-Tenant Team & RBAC Permissions
Invite teammates and manage role-based workspace access (`OWNER`, `ADMIN`, `MEMBER`) across shared AI services.

![Team and Permissions](public/webscreenshots/TeamsPage.png)

### 18. Workspace Settings & Identifiers
Manage organization name, copy the unique Organization ID for integrations, and inspect active plan details.

![Workspace Settings](public/webscreenshots/WorkspaceSettingsPage.png)

### 19. Authentication (Credentials & Google OAuth)
NextAuth-powered sign-in and account creation with automatic workspace provisioning and password reset flows.

![Login Page](public/webscreenshots/loginpage.png)

---

# Retrieval & Faithfulness Evaluation

## Overview

This evaluation runs **offline against Uveriq's shared retrieval engine directly** (not against a specific customer chatbot row in PostgreSQL/Supabase). Because both **RAG Chatbots** and **Tool Agents** (via their isolated `search_knowledge_base` tool) share the same ingestion, chunking, embedding, and retrieval pipeline, benchmarking the engine directly verifies core retrieval quality without requiring live database connectivity.

- **Chunking under test:** `chunkDocumentByType` vs. naive `chunkText` (`1000` chars, `150` overlap) from [`lib/ai/chunk.ts`](lib/ai/chunk.ts)
- **Embeddings under test:** `generateTextVector` (384-dim offline deterministic n-gram hashing vectorizer) from [`lib/ai/embeddings-fast.ts`](lib/ai/embeddings-fast.ts)
- **Retrieval logic mirrored:** Hybrid vector + lexical search fused with Reciprocal Rank Fusion (`k = 60`, top-5 output) from [`lib/ai/retrieve.ts`](lib/ai/retrieve.ts)
- **Harness:** [`evals/run-eval.mjs`](evals/run-eval.mjs) (zero extra dependencies, runs on Node.js 22+)
- **Latest JSON report:** [`evals/results/latest.json`](evals/results/latest.json)

## Dataset & Corpus

- **Corpus (`evals/corpus/`):** 6 multi-format documents exercising every chunking strategy:
  - `product-guide.md` (`markdown_sections`)
  - `pricing-plans.csv` (`table_rows`)
  - `retrieval-notes.tsv` (`table_rows`)
  - `api-reference.json` (`json_records`)
  - `security-policy.txt` (`recursive_text`)
  - `onboarding-faq.txt` (`recursive_text`)
- **Labeled questions ([`evals/dataset.json`](evals/dataset.json)):** **60 questions** (`50` answerable + `10` unanswerable)
  - `factual` (17), `tabular` (9), `api` (8), `security` (8), `paraphrased` (8), `unanswerable` (10)

## Metrics Definition

- **Evidence Recall@k (`k = 1, 3, 5`):** Percentage of answerable questions where a top-`k` chunk comes from the expected document *and* contains all required gold evidence substrings.
- **Doc Recall@k (`k = 1, 3, 5`):** Percentage of answerable questions where the expected document appears in the top-`k` chunks.
- **MRR (Mean Reciprocal Rank):** Average of `1 / rank` for the first evidence-matching chunk (`0` if not in top-5).
- **Context Groundedness (offline faithfulness proxy):** Fraction of unique content tokens from the reference answer supported by the top-5 retrieved context.
- **Abstention Accuracy:** Percentage of unanswerable questions scoring below the similarity threshold (`0.25`).
- **False Abstention Rate:** Percentage of *answerable* questions falling below `0.25` (reflects raw hashing-vector cosine scale; dense embeddings produce much wider separation).
- **Live LLM Faithfulness (opt-in `--mode=live`):** Generates answers using Uveriq's strict RAG prompt and runs an LLM-as-a-judge claim-level verification (`supportedClaims / totalClaims`).

## Optimization Progression (Step-by-Step Ablation)

Measured on the exact same **60-question benchmark** with **file-type-aware chunking** and offline 384-dim embeddings (`npm run eval:rag:ab`):

| Stage | Evidence R@1 | Evidence R@3 | Evidence R@5 | Doc R@3 | Doc R@5 | MRR | Groundedness | Missed (Top-5) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **0. Initial Baseline** | 38.0% | 56.0% | 66.0% | 66.0% | 72.0% | 0.481 | 67.9% | 17 |
| **1. + Tokenization & Stopwords** (`embeddings-fast.ts`) | 50.0% | 78.0% | 86.0% | 84.0% | 96.0% | 0.638 | 74.3% | 7 |
| **2. + Clean Key-Value Tabular Rows** (`chunk.ts`) | 48.0% | 80.0% | 88.0% | 88.0% | 96.0% | 0.641 | 74.6% | 6 |
| **3. + Hybrid Vector + Lexical RRF** (`retrieve.ts`) | **68.0%** | **92.0%** | **96.0%** | **100.0%** | **100.0%** | **0.806** | **79.0%** | **2** |

### What Changed at Each Step
1. **Tokenization & Stopword Filtering ([`lib/ai/embeddings-fast.ts`](lib/ai/embeddings-fast.ts)):**
   - Added `camelCase` / `PascalCase` boundary splitting (`maxFileSizeMb` → `max file size mb`), split `snake_case` / `kebab-case` / slashes / dots into separate tokens, and filtered high-frequency English stopwords.
   - **Impact:** Tabular R@5 jumped **11.1% → 100.0%**, API R@5 jumped **37.5% → 87.5%**, overall MRR **0.481 → 0.638** (+0.157).
2. **Cleaner Key-Value Tabular Chunking ([`lib/ai/chunk.ts`](lib/ai/chunk.ts)):**
   - Removed the duplicated `Columns: ...` header line above chunks whose rows already contain `column: value` pairs, omitted empty cells, and tightened `MAX_CHARS = 700` / `MAX_ROWS_PER_CHUNK = 6`.
   - **Impact:** Overall Evidence R@3 **78.0% → 80.0%**, R@5 **86.0% → 88.0%**, Tabular MRR **0.741 → 0.778**, missed evidence dropped **7 → 6**.
3. **Hybrid Vector + Lexical Reciprocal Rank Fusion ([`lib/ai/retrieve.ts`](lib/ai/retrieve.ts)):**
   - Replaced fallback-only keyword matching with parallel pgvector cosine search (`CANDIDATE_K = 15`) + normalized lexical matching (`CANDIDATE_K = 15`), fused via Reciprocal Rank Fusion (`RRF_K = 60`).
   - **Impact:** Overall Evidence R@1 **48.0% → 68.0%** (+20.0 pp), R@3 **80.0% → 92.0%** (+12.0 pp), R@5 **88.0% → 96.0%** (+8.0 pp), Doc R@3 & R@5 **100.0%**, MRR **0.641 → 0.806** (+0.165), missed evidence dropped **6 → 2**.

## Latest Category Breakdown (After All 3 Improvements)

| Category | n | Type-Aware R@1 | Type-Aware R@3 | Type-Aware R@5 | MRR | Groundedness |
|---|---:|---:|---:|---:|---:|---:|
| `factual` | 17 | 76.5% | 94.1% | 94.1% | 0.843 | 79.9% |
| `tabular` | 9 | 55.6% | **100.0%** | **100.0%** | 0.778 | 71.9% |
| `api` | 8 | 62.5% | 87.5% | 87.5% | 0.750 | 75.1% |
| `security` | 8 | **100.0%** | **100.0%** | **100.0%** | **1.000** | 90.2% |
| `paraphrased` | 8 | 37.5% | 75.0% | **100.0%** | 0.619 | 77.7% |
| `unanswerable` | 10 | Abstention: **100.0%** | — | — | — | — |

## How to Run Evals

```bash
# Offline A/B comparison (no API key or database required)
npm run eval:rag:ab

# Single offline run (type-aware chunking)
npm run eval:rag

# With Gemini 384-dim embeddings (requires GEMINI_API_KEY + network)
node evals/run-eval.mjs --provider=gemini --compare-baseline

# Live RAG generation + claim-level LLM faithfulness judge
node evals/run-eval.mjs --mode=live --provider=gemini

# Custom abstention threshold
node evals/run-eval.mjs --abstain-threshold=0.12
```

---

## Platform Admin Console (`/admin`)

The platform admin console is **hidden from all user-facing navigation** (no sidebar or UI indicators). Access it directly by visiting `/admin`:
- Unauthenticated visitors are redirected to `/login` by the dashboard layout.
- Authenticated non-admin users receive a standard `404` (`notFound()`) with zero admin details or setup hints exposed.

### How to Authorize the Admin Account
No Prisma schema changes are required:
1. Add **`ADMIN_EMAILS=your-admin@email.com`** to `.env.local` (or Vercel Environment Variables for production).
2. Log in normally at `/login`, then navigate directly to `/admin`.
*(For a brand-new account without `ADMIN_EMAILS`, insert into `"User"` with a bcrypt hash and set `Membership.role = "ADMIN"`.)*

### Features Included
- **Auth Guard:** [`lib/auth/platform-admin.ts`](lib/auth/platform-admin.ts) (`getPlatformAdminContext` / `requirePlatformAdmin`) protects `/admin` and every `/api/admin/*` route with zero overhead on login or regular pages.
- **Website Chatbot Controls & Document Ingestion:**
  - Dedicated internal RAG chatbot (`memoryType: "site_guide"`, `Service.status: "INTERNAL"`) managed by [`lib/ai/site-chatbot.ts`](lib/ai/site-chatbot.ts).
  - Edit display name, system prompt (guardrails), welcome message, `restrictToContext`, `leadCaptureEnabled`, and live `READY` / `DRAFT` status via [`app/api/admin/site-bot/route.ts`](app/api/admin/site-bot/route.ts).
  - Upload and ingest **PDF, TXT, CSV, TSV, MD, JSON** files using `uploadToStorage` + `processDocument`, toggle enabled/disabled, or delete via [`app/api/admin/site-bot/documents/route.ts`](app/api/admin/site-bot/documents/route.ts) and [`app/api/admin/site-bot/documents/[documentid]/route.ts`](app/api/admin/site-bot/documents/[documentid]/route.ts).
  - Wired to the draggable website assistant widget through public [`app/api/site-chat/route.ts`](app/api/site-chat/route.ts) and [`components/mascot/mascot-chat-panel.tsx`](components/mascot/mascot-chat-panel.tsx), with graceful fallback to built-in FAQs when paused or offline.
- **Live Pipeline & Retrieval Engine Indicators** ([`app/api/admin/status/route.ts`](app/api/admin/status/route.ts)):
  - Database & `pgvector` connectivity + latency
  - Active 384-dim embeddings provider (`gemini` / `openai` / `huggingface` / `fast`)
  - File-type-aware chunking engine (`chunkDocumentByType`)
  - Hybrid Vector + Lexical RRF retrieval (`k=60`, `cand=15`, `top=5`)
  - 3-tier LLM fallback chain (`Groq 120B` → `Groq 20B` → `Gemini 2.5 Flash`) key readiness
  - Ingestion pipeline mode (Inngest async vs. direct sync)
  - Upstash Redis rate limiter (sliding window vs. fail-open)
  - Website chatbot status (active docs & indexed chunks)
- **Retrieval Eval Runner & Live Insights** ([`app/api/admin/evals/run/route.ts`](app/api/admin/evals/run/route.ts), [`components/features/admin/admin-console.tsx`](components/features/admin/admin-console.tsx)):
  - Separate **Run Offline Retrieval Eval** and **Run Online Retrieval Eval** buttons (explicitly labeled **Retrieval Only**).
  - Displays Evidence `R@1`/`R@3`/`R@5`, `Doc R@5`, `MRR`, `Context Groundedness`, A/B delta vs. naive fixed-size chunking, live LLM-as-a-judge faithfulness (online mode), per-category breakdown table, and missed questions.
- **Planned Eval Suites Roadmap** (shown on `/admin`):
  - Tool-Calling Eval, MCP Integration Eval, Live LLM Faithfulness Eval, Lead Qualification Eval, Fallback & Latency Resilience Eval, and Prompt-Injection & SSRF Security Eval.

---

## Local Development

```bash
npm install
npx prisma generate
npm run dev
```

Required environment variables (`.env.local`):
- `DATABASE_URL` & `DIRECT_URL` (PostgreSQL with `pgvector`)
- `NEXTAUTH_SECRET` & `NEXTAUTH_URL`
- `GROQ_API_KEY` (primary & fallback inference)
- `GEMINI_API_KEY` (optional: 384-dim embeddings + 3rd-tier chat fallback + online eval)
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` (document storage)
- `ADMIN_EMAILS` (optional: hidden `/admin` console access)
- `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` (optional: rate limiting, fails open if unset)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (optional: billing)
