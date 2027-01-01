# Uveriq — Retrieval & Faithfulness Evaluation

> *Note: Only the evaluation section is documented here for now; the rest of the README will be written later.*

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

## How to Run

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
1. Manually insert your admin row (`email`, `name`, bcrypt `passwordHash`) into the `User` table in PostgreSQL.
2. Add **`ADMIN_EMAILS=your-admin@email.com`** to `.env.local` (comma-separated for multiple admins), **or** leave `ADMIN_EMAILS` unset and set `Membership.role = "ADMIN"` for that user.
3. Log in normally at `/login`, then navigate directly to `/admin`.

### Features Included
- **Auth Guard:** [`lib/auth/platform-admin.ts`](lib/auth/platform-admin.ts) (`getPlatformAdminContext` / `requirePlatformAdmin`) protects `/admin` and every `/api/admin/*` route.
- **Website Chatbot Controls & Document Ingestion:**
  - Dedicated internal RAG chatbot (`memoryType: "site_guide"`, `Service.status: "INTERNAL"`) managed by [`lib/ai/site-chatbot.ts`](lib/ai/site-chatbot.ts).
  - Edit display name, system prompt (guardrails), welcome message, `restrictToContext`, `leadCaptureEnabled`, and live `READY` / `DRAFT` status via [`app/api/admin/site-bot/route.ts`](app/api/admin/site-bot/route.ts).
  - Upload and ingest **PDF, TXT, CSV, TSV, MD, JSON** files using `uploadToStorage` + `processDocument`, toggle enabled/disabled, or delete via [`app/api/admin/site-bot/documents/route.ts`](app/api/admin/site-bot/documents/route.ts) and [`app/api/admin/site-bot/documents/[documentid]/route.ts`](app/api/admin/site-bot/documents/[documentid]/route.ts).
  - Wired to the website mascot widget through public [`app/api/site-chat/route.ts`](app/api/site-chat/route.ts) and [`components/mascot/mascot-chat-panel.tsx`](components/mascot/mascot-chat-panel.tsx), with graceful fallback to built-in FAQs when paused or offline.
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
