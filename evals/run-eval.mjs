#!/usr/bin/env node
// ============================================================================
// Uveriq RAG Retrieval & Faithfulness Evaluation Harness
//
// Evaluates Uveriq's ACTUAL chunking (`lib/ai/chunk.ts`) and 384-dim
// embeddings (`lib/ai/embeddings-fast.ts` by default, or Gemini when
// `--provider=gemini` and GEMINI_API_KEY is set) on 60 labeled questions
// across MD, CSV, TSV, JSON, and TXT documents.
//
// Usage:
//   node evals/run-eval.mjs                      # default type-aware + offline
//   node evals/run-eval.mjs --compare-baseline   # A/B vs naive fixed-size chunking
//   node evals/run-eval.mjs --provider=gemini    # use gemini-embedding-001 (384d)
//   node evals/run-eval.mjs --mode=live          # generate answers + LLM faithfulness judge
//   node evals/run-eval.mjs --abstain-threshold=0.28
// ============================================================================

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chunkDocumentByType, chunkText } from "../lib/ai/chunk.ts";
import { generateTextVector } from "../lib/ai/embeddings-fast.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CORPUS_DIR = path.join(__dirname, "corpus");
const DATASET_PATH = path.join(__dirname, "dataset.json");
const RESULTS_DIR = path.join(__dirname, "results");

// Mirror lib/ai/retrieve.ts constants
const RETRIEVE_TOP_K = 5;
const RETRIEVE_SIMILARITY_THRESHOLD = 0.02;

function parseArgs(argv) {
  const opts = {
    chunking: "type-aware", // "type-aware" | "naive"
    provider: "fast",       // "fast" | "gemini"
    mode: "offline",        // "offline" | "live"
    compareBaseline: false,
    abstainThreshold: 0.25,
    verbose: false,
  };
  for (const arg of argv) {
    if (arg === "--compare-baseline") opts.compareBaseline = true;
    else if (arg === "--verbose") opts.verbose = true;
    else if (arg.startsWith("--chunking=")) opts.chunking = arg.split("=")[1];
    else if (arg.startsWith("--provider=")) opts.provider = arg.split("=")[1];
    else if (arg.startsWith("--mode=")) opts.mode = arg.split("=")[1];
    else if (arg.startsWith("--abstain-threshold=")) {
      opts.abstainThreshold = Number(arg.split("=")[1]);
    }
  }
  return opts;
}

// Minimal .env.local loader only when live/gemini mode is requested
function loadEnvIfNeeded() {
  const rootDir = path.resolve(__dirname, "..");
  for (const name of [".env.local", ".env"]) {
    const envPath = path.join(rootDir, name);
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, "utf-8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

function cosineSimilarity(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

async function embedBatch(texts, provider) {
  if (provider === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      throw new Error("Missing GEMINI_API_KEY for --provider=gemini");
    }
    const vectors = [];
    for (let i = 0; i < texts.length; i += 20) {
      const slice = texts.slice(i, i + 20);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            requests: slice.map((t) => ({
              model: "models/gemini-embedding-001",
              content: { parts: [{ text: t }] },
              outputDimensionality: 384,
            })),
          }),
        }
      );
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Gemini embeddings failed (${res.status}): ${body.slice(0, 300)}`);
      }
      const data = await res.json();
      for (const emb of data.embeddings ?? []) {
        vectors.push(emb.values);
      }
    }
    return vectors;
  }

  // Default: Uveriq's exact offline 384-dim hashing vectorizer
  return texts.map((t) => generateTextVector(t, 384));
}

function loadCorpus() {
  const files = fs.readdirSync(CORPUS_DIR).sort();
  return files.map((filename) => {
    const fullPath = path.join(CORPUS_DIR, filename);
    const text = fs.readFileSync(fullPath, "utf-8");
    const ext = path.extname(filename).replace(".", "").toLowerCase();
    return { filename, fileType: ext || "txt", text };
  });
}

function buildChunks(corpus, chunkingMode) {
  const chunks = [];
  const strategyCounts = {};
  for (const doc of corpus) {
    let docChunks;
    let strategy;
    if (chunkingMode === "naive") {
      // Baseline: fixed 1000-char chunking without format awareness
      docChunks = chunkText(doc.text, 1000, 150);
      strategy = "naive_fixed";
    } else {
      const result = chunkDocumentByType({
        text: doc.text,
        fileType: doc.fileType,
        filename: doc.filename,
      });
      docChunks = result.chunks;
      strategy = result.strategy;
    }

    strategyCounts[strategy] = (strategyCounts[strategy] ?? 0) + docChunks.length;
    for (let i = 0; i < docChunks.length; i++) {
      chunks.push({
        id: `${doc.filename}#${i}`,
        filename: doc.filename,
        fileType: doc.fileType,
        strategy,
        chunkIndex: i,
        content: docChunks[i],
      });
    }
  }
  return { chunks, strategyCounts };
}

const RETRIEVE_CANDIDATE_K = 15;
const RRF_K = 60;

function normalizeForLexical(text) {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .toLowerCase();
}

// Mirrors lib/ai/retrieve.ts: Hybrid Vector + Lexical Reciprocal Rank Fusion (RRF)
function retrieveChunks(query, queryVec, indexChunks, topK = RETRIEVE_TOP_K, retrievalMode = "hybrid") {
  const scoredVector = indexChunks
    .map((chunk) => ({
      ...chunk,
      similarity: Math.max(0, cosineSimilarity(queryVec, chunk.embedding)),
    }))
    .sort((a, b) => b.similarity - a.similarity);

  const vectorCandidates = scoredVector
    .slice(0, retrievalMode === "vector" ? topK : RETRIEVE_CANDIDATE_K)
    .filter((r) => r.similarity >= RETRIEVE_SIMILARITY_THRESHOLD);

  if (retrievalMode === "vector") {
    return { hits: vectorCandidates.slice(0, topK), usedLexicalFallback: vectorCandidates.length === 0 };
  }

  const keywords = [
    ...new Set(
      normalizeForLexical(query)
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !STOPWORDS.has(w))
    ),
  ];

  const lexicalCandidates =
    keywords.length === 0
      ? []
      : indexChunks
          .map((chunk) => {
            const normalized = normalizeForLexical(chunk.content);
            let matches = 0;
            for (const kw of keywords) {
              if (normalized.includes(kw)) matches++;
            }
            return {
              ...chunk,
              similarity: matches > 0 ? Math.min(0.9, 0.4 + (matches / keywords.length) * 0.5) : 0,
              matches,
            };
          })
          .filter((r) => r.matches > 0)
          .sort((a, b) => b.matches - a.matches)
          .slice(0, RETRIEVE_CANDIDATE_K);

  const fused = new Map();
  for (let rank = 0; rank < vectorCandidates.length; rank++) {
    const c = vectorCandidates[rank];
    fused.set(c.id, {
      ...c,
      rrfScore: 1 / (RRF_K + rank + 1),
    });
  }
  for (let rank = 0; rank < lexicalCandidates.length; rank++) {
    const c = lexicalCandidates[rank];
    const existing = fused.get(c.id);
    if (existing) {
      existing.rrfScore += 1 / (RRF_K + rank + 1);
    } else {
      fused.set(c.id, {
        ...c,
        rrfScore: 1 / (RRF_K + rank + 1),
      });
    }
  }

  const hits = Array.from(fused.values())
    .sort((a, b) => b.rrfScore - a.rrfScore || b.similarity - a.similarity)
    .slice(0, topK);

  return { hits, usedLexicalFallback: vectorCandidates.length === 0 && lexicalCandidates.length > 0 };
}

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
  "have", "has", "had", "not", "but", "what", "when", "where", "which", "who",
  "how", "why", "can", "does", "into", "over", "after", "before", "under",
  "only", "each", "both", "more", "than", "then", "also", "been", "being",
  "they", "them", "their", "its", "your", "our", "all", "any", "per", "via",
]);

function contentTokens(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_./:-]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

// Offline deterministic groundedness proxy:
// Fraction of gold reference answer's key content tokens supported by the
// retrieved context (top-5). Measures whether the context ACTUALLY contains
// enough grounded facts for a faithful generator to answer without hallucinating.
function computeContextGroundedness(referenceAnswer, retrievedContext) {
  const refTokens = [...new Set(contentTokens(referenceAnswer))];
  if (refTokens.length === 0) return 1;
  const ctxLower = retrievedContext.toLowerCase();
  let supported = 0;
  for (const tok of refTokens) {
    if (ctxLower.includes(tok)) supported++;
  }
  return supported / refTokens.length;
}

// Evidence match: chunk is from expectedDoc AND contains all required gold substrings
function isEvidenceMatch(chunk, item) {
  if (!item.answerable || !item.expectedDoc) return false;
  if (chunk.filename !== item.expectedDoc) return false;
  const lower = chunk.content.toLowerCase();
  return item.expectedSubstrings.every((sub) => lower.includes(sub.toLowerCase()));
}

function isDocMatch(chunk, item) {
  if (!item.answerable || !item.expectedDoc) return false;
  return chunk.filename === item.expectedDoc;
}

async function callLiveLlmJson(prompt) {
  if (process.env.GROQ_API_KEY) {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.GROQ_FALLBACK_MODEL || "openai/gpt-oss-20b",
        messages: [{ role: "user", content: prompt }],
        temperature: 0,
        max_tokens: 400,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      return data.choices?.[0]?.message?.content ?? "";
    }
  }
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) {
    const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0, maxOutputTokens: 400 },
        }),
      }
    );
    if (res.ok) {
      const data = await res.json();
      return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    }
  }
  throw new Error("Live mode requires GROQ_API_KEY or GEMINI_API_KEY with network access.");
}

async function evaluateLiveFaithfulness(question, context, answerable) {
  const genPrompt = `You are a strict RAG assistant. Answer using ONLY the context below. If the context does not contain the answer, respond with exactly: "I do not have enough information in the provided context to answer that."

Context:
${context}

Question: ${question}`;
  const answer = (await callLiveLlmJson(genPrompt)).trim();
  const abstained = /do not have enough information|not stated|cannot answer from the provided/i.test(answer);

  if (!answerable) {
    return {
      answer,
      abstained,
      faithfulness: abstained ? 1 : 0,
      supportedClaims: abstained ? 1 : 0,
      totalClaims: 1,
    };
  }

  const judgePrompt = `Break the answer into atomic factual claims and verify whether EACH claim is directly supported by the context. Return ONLY valid JSON:
{"totalClaims": <number>, "supportedClaims": <number>, "faithfulness": <0 to 1>}

Context:
${context}

Answer:
${answer}`;
  const raw = await callLiveLlmJson(judgePrompt);
  try {
    const match = raw.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(match ? match[0] : raw);
    return {
      answer,
      abstained,
      faithfulness: Math.max(0, Math.min(1, Number(parsed.faithfulness) || 0)),
      supportedClaims: Number(parsed.supportedClaims) || 0,
      totalClaims: Number(parsed.totalClaims) || 1,
    };
  } catch {
    return {
      answer,
      abstained,
      faithfulness: computeContextGroundedness(answer, context),
      supportedClaims: 0,
      totalClaims: 1,
    };
  }
}

async function runEvaluation(corpus, dataset, config) {
  const { chunks, strategyCounts } = buildChunks(corpus, config.chunking);
  const chunkEmbeddings = await embedBatch(
    chunks.map((c) => c.content),
    config.provider
  );
  const indexChunks = chunks.map((c, i) => ({ ...c, embedding: chunkEmbeddings[i] }));
  const queryEmbeddings = await embedBatch(
    dataset.map((d) => d.question),
    config.provider
  );

  const perItem = [];
  let recall1 = 0;
  let recall3 = 0;
  let recall5 = 0;
  let docRecall1 = 0;
  let docRecall3 = 0;
  let docRecall5 = 0;
  let mrrSum = 0;
  let groundednessSum = 0;
  let lexicalFallbackCount = 0;
  let answerableCount = 0;
  let unanswerableCount = 0;
  let correctAbstentions = 0;
  let falseAbstentions = 0;
  let liveFaithSum = 0;
  let liveFaithCount = 0;

  const byCategory = {};

  for (let i = 0; i < dataset.length; i++) {
    const item = dataset[i];
    const { hits, usedLexicalFallback } = retrieveChunks(
      item.question,
      queryEmbeddings[i],
      indexChunks,
      RETRIEVE_TOP_K
    );
    if (usedLexicalFallback) lexicalFallbackCount++;

    const topSim = hits[0]?.similarity ?? 0;
    const contextText = hits.map((h) => `[${h.filename}]\n${h.content}`).join("\n\n---\n\n");

    if (!byCategory[item.category]) {
      byCategory[item.category] = {
        total: 0,
        r1: 0,
        r3: 0,
        r5: 0,
        mrr: 0,
        faith: 0,
        abstainOk: 0,
      };
    }
    const cat = byCategory[item.category];
    cat.total++;

    const result = {
      id: item.id,
      category: item.category,
      question: item.question,
      answerable: item.answerable,
      topSimilarity: Number(topSim.toFixed(4)),
      usedLexicalFallback,
      topDocs: hits.map((h) => ({ filename: h.filename, similarity: Number(h.similarity.toFixed(4)) })),
    };

    if (item.answerable) {
      answerableCount++;
      const evidenceRankIdx = hits.findIndex((h) => isEvidenceMatch(h, item));
      const docRankIdx = hits.findIndex((h) => isDocMatch(h, item));

      const hit1 = evidenceRankIdx === 0;
      const hit3 = evidenceRankIdx >= 0 && evidenceRankIdx < 3;
      const hit5 = evidenceRankIdx >= 0 && evidenceRankIdx < 5;
      const dHit1 = docRankIdx === 0;
      const dHit3 = docRankIdx >= 0 && docRankIdx < 3;
      const dHit5 = docRankIdx >= 0 && docRankIdx < 5;
      const rr = evidenceRankIdx >= 0 ? 1 / (evidenceRankIdx + 1) : 0;

      if (hit1) { recall1++; cat.r1++; }
      if (hit3) { recall3++; cat.r3++; }
      if (hit5) { recall5++; cat.r5++; }
      if (dHit1) docRecall1++;
      if (dHit3) docRecall3++;
      if (dHit5) docRecall5++;
      mrrSum += rr;
      cat.mrr += rr;

      if (topSim < config.abstainThreshold) falseAbstentions++;

      const groundedness = computeContextGroundedness(item.referenceAnswer, contextText);
      groundednessSum += groundedness;
      cat.faith += groundedness;

      result.evidenceRank = evidenceRankIdx >= 0 ? evidenceRankIdx + 1 : null;
      result.docRank = docRankIdx >= 0 ? docRankIdx + 1 : null;
      result.contextGroundedness = Number(groundedness.toFixed(3));

      if (config.mode === "live") {
        const live = await evaluateLiveFaithfulness(item.question, contextText, true);
        liveFaithSum += live.faithfulness;
        liveFaithCount++;
        result.liveFaithfulness = live.faithfulness;
        result.generatedAnswer = live.answer;
      }
    } else {
      unanswerableCount++;
      const abstained = topSim < config.abstainThreshold;
      if (abstained) {
        correctAbstentions++;
        cat.abstainOk++;
      }
      result.abstainedByThreshold = abstained;

      if (config.mode === "live") {
        const live = await evaluateLiveFaithfulness(item.question, contextText, false);
        liveFaithSum += live.faithfulness;
        liveFaithCount++;
        if (live.abstained) result.abstainedByLlm = true;
        result.liveFaithfulness = live.faithfulness;
        result.generatedAnswer = live.answer;
      }
    }

    perItem.push(result);
  }

  const pct = (num, den) => (den > 0 ? Number(((num / den) * 100).toFixed(1)) : 0);

  const summary = {
    config: {
      chunking: config.chunking,
      provider: config.provider,
      mode: config.mode,
      abstainThreshold: config.abstainThreshold,
      topK: RETRIEVE_TOP_K,
      totalChunks: chunks.length,
      strategyCounts,
      totalQuestions: dataset.length,
      answerableCount,
      unanswerableCount,
    },
    metrics: {
      recallAt1: pct(recall1, answerableCount),
      recallAt3: pct(recall3, answerableCount),
      recallAt5: pct(recall5, answerableCount),
      docRecallAt1: pct(docRecall1, answerableCount),
      docRecallAt3: pct(docRecall3, answerableCount),
      docRecallAt5: pct(docRecall5, answerableCount),
      mrr: Number((mrrSum / Math.max(1, answerableCount)).toFixed(3)),
      contextGroundedness: pct(groundednessSum, answerableCount),
      abstentionAccuracy: pct(correctAbstentions, unanswerableCount),
      falseAbstentionRate: pct(falseAbstentions, answerableCount),
      lexicalFallbackRate: pct(lexicalFallbackCount, dataset.length),
      ...(config.mode === "live"
        ? { liveLlmFaithfulness: pct(liveFaithSum, liveFaithCount) }
        : {}),
    },
    categories: Object.fromEntries(
      Object.entries(byCategory).map(([name, c]) => [
        name,
        name === "unanswerable"
          ? {
              questions: c.total,
              abstentionAccuracy: pct(c.abstainOk, c.total),
            }
          : {
              questions: c.total,
              recallAt1: pct(c.r1, c.total),
              recallAt3: pct(c.r3, c.total),
              recallAt5: pct(c.r5, c.total),
              mrr: Number((c.mrr / Math.max(1, c.total)).toFixed(3)),
              contextGroundedness: pct(c.faith, c.total),
            },
      ])
    ),
    misses: perItem.filter((r) => r.answerable && r.evidenceRank === null),
    perItem,
  };

  return summary;
}

function printSummary(summary, label) {
  const { config, metrics, categories, misses } = summary;
  console.log(`\n=== ${label} ===`);
  console.log(
    `Chunking: ${config.chunking} (${config.totalChunks} chunks) | Embeddings: ${config.provider} | Mode: ${config.mode}`
  );
  console.log(`Strategies: ${JSON.stringify(config.strategyCounts)}`);
  console.log(
    `Questions: ${config.totalQuestions} (${config.answerableCount} answerable, ${config.unanswerableCount} unanswerable)`
  );
  console.log("\nOverall Metrics:");
  console.log(`  Evidence Recall@1     : ${metrics.recallAt1}%   (Doc Recall@1: ${metrics.docRecallAt1}%)`);
  console.log(`  Evidence Recall@3     : ${metrics.recallAt3}%   (Doc Recall@3: ${metrics.docRecallAt3}%)`);
  console.log(`  Evidence Recall@5     : ${metrics.recallAt5}%   (Doc Recall@5: ${metrics.docRecallAt5}%)`);
  console.log(`  MRR (Evidence)        : ${metrics.mrr}`);
  console.log(`  Context Groundedness  : ${metrics.contextGroundedness}%  (offline faithfulness proxy)`);
  console.log(`  Abstention Accuracy   : ${metrics.abstentionAccuracy}%  (unanswerable < ${config.abstainThreshold})`);
  console.log(`  False Abstention Rate : ${metrics.falseAbstentionRate}%  (answerable < ${config.abstainThreshold})`);
  console.log(`  Lexical Fallback Rate : ${metrics.lexicalFallbackRate}%`);
  if (metrics.liveLlmFaithfulness !== undefined) {
    console.log(`  Live LLM Faithfulness : ${metrics.liveLlmFaithfulness}%`);
  }

  console.log("\nBy Category:");
  for (const [name, stats] of Object.entries(categories)) {
    if (name === "unanswerable") {
      console.log(`  ${name.padEnd(13)} n=${String(stats.questions).padStart(2)} | Abstention=${stats.abstentionAccuracy}%`);
    } else {
      console.log(
        `  ${name.padEnd(13)} n=${String(stats.questions).padStart(2)} | R@1=${String(stats.recallAt1).padStart(5)}% | R@3=${String(stats.recallAt3).padStart(5)}% | R@5=${String(stats.recallAt5).padStart(5)}% | MRR=${stats.mrr.toFixed(3)} | Grounded=${stats.contextGroundedness}%`
      );
    }
  }

  if (misses.length > 0) {
    console.log(`\nMissed Evidence in Top-${config.topK} (${misses.length}):`);
    for (const m of misses.slice(0, 10)) {
      console.log(`  [${m.id}] (${m.category}) sim=${m.topSimilarity} topDoc=${m.topDocs[0]?.filename ?? "none"} — ${m.question}`);
    }
  } else {
    console.log(`\nMissed Evidence in Top-${config.topK}: 0`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.provider === "gemini" || opts.mode === "live") {
    loadEnvIfNeeded();
  }

  const corpus = loadCorpus();
  const dataset = JSON.parse(fs.readFileSync(DATASET_PATH, "utf-8"));

  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  if (opts.compareBaseline) {
    const baseline = await runEvaluation(corpus, dataset, { ...opts, chunking: "naive" });
    const current = await runEvaluation(corpus, dataset, { ...opts, chunking: "type-aware" });

    printSummary(baseline, "BASELINE: Naive Fixed-Size Chunking (1000 chars, 150 overlap)");
    printSummary(current, "CURRENT: Uveriq File-Type-Aware Chunking");

    console.log("\n=== A/B Delta (type-aware minus naive) ===");
    const delta = (a, b, decimals = 1) => `${a - b >= 0 ? "+" : ""}${(a - b).toFixed(decimals)}`;
    console.log(`  Recall@1             : ${delta(current.metrics.recallAt1, baseline.metrics.recallAt1)} pp`);
    console.log(`  Recall@3             : ${delta(current.metrics.recallAt3, baseline.metrics.recallAt3)} pp`);
    console.log(`  Recall@5             : ${delta(current.metrics.recallAt5, baseline.metrics.recallAt5)} pp`);
    console.log(`  MRR                  : ${delta(current.metrics.mrr, baseline.metrics.mrr, 3)}`);
    console.log(`  Context Groundedness : ${delta(current.metrics.contextGroundedness, baseline.metrics.contextGroundedness)} pp`);
    console.log(`  Abstention Accuracy  : ${delta(current.metrics.abstentionAccuracy, baseline.metrics.abstentionAccuracy)} pp`);

    const outPath = path.join(RESULTS_DIR, "latest.json");
    fs.writeFileSync(
      outPath,
      JSON.stringify({ timestamp: new Date().toISOString(), baseline, current }, null, 2)
    );
    console.log(`\nSaved report to ${path.relative(process.cwd(), outPath)}`);
    return;
  }

  const summary = await runEvaluation(corpus, dataset, opts);
  printSummary(summary, `Uveriq Retrieval Eval (${opts.chunking})`);

  const outPath = path.join(RESULTS_DIR, "latest.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify({ timestamp: new Date().toISOString(), summary }, null, 2)
  );
  console.log(`\nSaved report to ${path.relative(process.cwd(), outPath)}`);
}

main().catch((err) => {
  console.error("Eval failed:", err);
  process.exit(1);
});
