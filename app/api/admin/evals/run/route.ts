// ============================================================================
// FEATURE: Admin API — Run Retrieval Eval (Offline or Online)
// Executes evals/run-eval.mjs directly and returns structured metrics,
// category breakdown, A/B deltas, and missed questions for live insights.
// ============================================================================

import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/session";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const RESULTS_PATH = path.join(process.cwd(), "evals", "results", "latest.json");
const SCRIPT_PATH = path.join(process.cwd(), "evals", "run-eval.mjs");

function handleAuthError(err: unknown) {
  if (err instanceof UnauthorizedError) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (err instanceof ForbiddenError) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return null;
}

export async function GET() {
  try {
    await requirePlatformAdmin();
    if (!fs.existsSync(RESULTS_PATH)) {
      return NextResponse.json({ report: null });
    }
    const raw = fs.readFileSync(RESULTS_PATH, "utf-8");
    return NextResponse.json({ report: JSON.parse(raw) });
  } catch (err) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    return NextResponse.json({ error: "Failed to read eval results" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await requirePlatformAdmin();
  } catch (err) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    return NextResponse.json({ error: "Auth error" }, { status: 500 });
  }

  const body = await req.json().catch(() => ({}));
  const mode: "offline" | "online" = body?.mode === "online" ? "online" : "offline";
  const abstainThreshold =
    typeof body?.abstainThreshold === "number" && body.abstainThreshold >= 0 && body.abstainThreshold <= 1
      ? body.abstainThreshold
      : 0.25;

  const args = [SCRIPT_PATH, "--compare-baseline", `--abstain-threshold=${abstainThreshold}`];
  if (mode === "online") {
    const hasGemini = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
    const hasGroq = Boolean(process.env.GROQ_API_KEY);
    if (!hasGemini && !hasGroq) {
      return NextResponse.json(
        {
          error:
            "Online retrieval eval requires GEMINI_API_KEY (for dense 384-dim embeddings) and/or GROQ_API_KEY (for live LLM faithfulness judging). Configure keys in .env.local or run the offline eval.",
        },
        { status: 400 }
      );
    }
    if (hasGemini) args.push("--provider=gemini");
    args.push("--mode=live");
  }

  const startedAt = Date.now();
  try {
    const { stdout } = await execFileAsync(process.execPath, args, {
      cwd: process.cwd(),
      timeout: 55_000,
      maxBuffer: 4 * 1024 * 1024,
      env: process.env,
    });

    if (!fs.existsSync(RESULTS_PATH)) {
      return NextResponse.json({ error: "Eval finished but no report file was produced." }, { status: 500 });
    }
    const report = JSON.parse(fs.readFileSync(RESULTS_PATH, "utf-8"));
    return NextResponse.json({
      mode,
      durationMs: Date.now() - startedAt,
      report,
      stdout: stdout.slice(-4000),
    });
  } catch (err: any) {
    const stderr = String(err?.stderr ?? err?.message ?? "Eval execution failed").slice(0, 1200);
    return NextResponse.json(
      {
        error:
          mode === "online"
            ? `Online retrieval eval failed (check network access / API keys): ${stderr}`
            : `Offline retrieval eval failed: ${stderr}`,
      },
      { status: 500 }
    );
  }
}
