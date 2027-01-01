# Uveriq Platform Guide

Uveriq is a multi-tenant AI SaaS platform that lets organizations create, test, embed, and monitor production AI services from a single dashboard. Each organization owns isolated services, API keys, documents, and usage quotas.

## Service Types

### RAG Chatbots
RAG Chatbots answer visitor questions using uploaded documents stored in PostgreSQL with `pgvector` embeddings. They support three memory modes: `simple` (stateless per turn), `short_term` (rolling conversation window), and `long_term` (per-visitor semantic facts stored in `UserMemory`). Chatbots enforce a `restrictToContext` guardrail so they decline to answer when retrieved context does not support a claim.

### Tool Agents
Tool Agents orchestrate multi-step function calling capped at 3 tool rounds per user message (`MAX_TOOL_ROUNDS = 3`). Each Tool Agent has its own isolated knowledge base (`search_knowledge_base`), custom HTTP REST tools (GET or POST), and remote MCP (Model Context Protocol) servers connected over Streamable HTTP JSON-RPC 2.0.

### Lead Automation Agents
Automation Agents screen inbound website form submissions against plain-language `qualificationCriteria` and `redFlags`. Each lead receives a numeric score between `0` and `1`, a short `aiReasoning` explanation, and an automated personalized follow-up email draft when qualified.

## Ingestion Pipeline

Documents uploaded to either Chatbots or Tool Agents flow through the same ingestion pipeline:

1. **Parse**: Extract raw text from TXT, MD, CSV, TSV, or JSON files. For PDFs, `unpdf` extracts pages separately (`mergePages: false`) to preserve page numbers.
2. **Chunk**: Route through `chunkDocumentByType`, which applies specialized strategies per format (table row groups, markdown heading breadcrumbs, JSON record batches, page-tagged PDFs, or recursive prose splitting).
3. **Embed**: Generate 384-dimensional vectors via Gemini (`gemini-embedding-001`), OpenAI (`text-embedding-3-small`), Hugging Face (`all-MiniLM-L6-v2`), or the offline deterministic n-gram hashing vectorizer.
4. **Store**: Replace any prior chunks idempotently (`deleteMany`) and insert fresh vectors into `DocumentChunk`.

Background ingestion runs via Inngest with `retries: 2`. If all retries are exhausted, the `onFailure` hook marks the document `FAILED` and reverts an empty chatbot from `INGESTING` back to `DRAFT`.

## LLM Inference & Fallback

Primary chat inference uses Groq `openai/gpt-oss-120b` at temperature `0.3` and `max_tokens: 800`. When a provider returns HTTP `429` (8,000 TPM rate limit) or transient `5xx` errors, Uveriq automatically rolls through:

1. Primary Groq (`openai/gpt-oss-120b`)
2. Fallback Groq (`openai/gpt-oss-20b`)
3. Google Gemini (`gemini-2.5-flash`)

For streaming responses, accumulated partial tokens are preserved and appended to a continuation prompt so responses do not stop midway or repeat already emitted text.

## Analytics & Lead Capture

Every chatbot has a dedicated analytics dashboard tracking:
- **Visitor Sessions**: total `Conversation` rows created for the chatbot.
- **Total Messages**: count of user messages sent across all sessions.
- **Grounded Accuracy**: `100 - unansweredRate`, derived from assistant replies flagged `wasAnswered: false`.
- **Average Latency**: aggregated `latencyMs` from `UsageLog` entries over API keys.
- **Captured Leads**: visitor emails and `leadQuestion` collected when a chatbot cannot answer from its documents and `leadCaptureEnabled` is enabled.

## Widgets & Playground

All services include a live dashboard Playground that authenticates via organization session without exposing an API key. Production deployments embed lightweight vanilla JS widgets:
- `public/widget.js` for RAG Chatbots (configurable position, theme, size, primary color, welcome message, and suggested starter questions).
- `public/tool-widget.js` for Tool Agents (streams NDJSON status events showing live tool execution when `X-Stream-Events: 1` is sent).
- `public/automation-widget.js` for Lead Automation forms.
