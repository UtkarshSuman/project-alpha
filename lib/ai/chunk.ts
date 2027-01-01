// ============================================================================
// FEATURE: File-Type-Aware Chunking Strategies for RAG
// Uses specialized chunking per data format to maximize retrieval accuracy:
// - CSV / TSV (tables): RFC-4180 aware row-group chunking with repeated headers
// - Markdown (.md):     heading-aware section chunking with breadcrumb context
// - JSON (.json):       record/key-aware structural chunking
// - PDF (.pdf):         page-tagged chunking with inline table detection
// - TXT / default:      recursive paragraph -> sentence -> word chunking
//
// Shared by BOTH RAG Chatbots and Tool Agent isolated knowledge bases.
// ============================================================================

export type ChunkStrategy =
  | "table_rows"
  | "markdown_sections"
  | "json_records"
  | "pdf_pages"
  | "recursive_text";

export type ChunkResult = {
  chunks: string[];
  strategy: ChunkStrategy;
};

/**
 * Legacy helper kept for backward compatibility.
 * Now delegates to recursive paragraph -> sentence -> word chunking.
 */
export function chunkText(text: string, chunkSize = 1000, overlap = 150): string[] {
  return recursiveSplitText(text, chunkSize, overlap);
}

/**
 * Primary entry point — chooses the optimal chunking strategy based on
 * fileType (and optional per-page PDF array).
 */
export function chunkDocumentByType(input: {
  text: string;
  fileType: string;
  pages?: string[];
  filename?: string;
}): ChunkResult {
  const ft = (input.fileType || "txt").toLowerCase().trim();

  if (ft === "csv") {
    return {
      chunks: chunkTabularText(input.text, ",", input.filename),
      strategy: "table_rows",
    };
  }

  if (ft === "tsv") {
    return {
      chunks: chunkTabularText(input.text, "\t", input.filename),
      strategy: "table_rows",
    };
  }

  if (ft === "md" || ft === "markdown") {
    return {
      chunks: chunkMarkdown(input.text, 1000, 150),
      strategy: "markdown_sections",
    };
  }

  if (ft === "json") {
    return {
      chunks: chunkJson(input.text, 900),
      strategy: "json_records",
    };
  }

  if (ft === "pdf") {
    const pages = input.pages && input.pages.length > 0 ? input.pages : [input.text];
    return {
      chunks: chunkPdfPages(pages, 1100, 180),
      strategy: "pdf_pages",
    };
  }

  // TXT / default: handle embedded pipe tables + recursive prose chunking
  return {
    chunks: chunkPlainTextWithTables(input.text, 900, 150),
    strategy: "recursive_text",
  };
}

// ---------------------------------------------------------------------------
// 1. Recursive Paragraph -> Sentence -> Word Splitter
// ---------------------------------------------------------------------------
function recursiveSplitText(text: string, maxChars: number, overlap: number): string[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  // Try splitting by paragraph -> newline -> sentence -> whitespace
  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const units: string[] = [];
  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      units.push(para);
      continue;
    }

    const lines = para
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (line.length <= maxChars) {
        units.push(line);
        continue;
      }

      const sentences = line.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [line];
      for (const s of sentences) {
        const clean = s.trim();
        if (!clean) continue;
        if (clean.length <= maxChars) {
          units.push(clean);
        } else {
          // Last-resort sliding window on very long sentence/run-on text
          let start = 0;
          while (start < clean.length) {
            const end = Math.min(start + maxChars, clean.length);
            units.push(clean.slice(start, end).trim());
            if (end === clean.length) break;
            start = Math.max(start + 1, end - overlap);
          }
        }
      }
    }
  }

  // Merge units into chunks up to maxChars, carrying trailing overlap
  const chunks: string[] = [];
  let current = "";

  for (const unit of units) {
    const candidate = current ? `${current}\n\n${unit}` : unit;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) chunks.push(current.trim());
      if (overlap > 0 && current.length > overlap) {
        const tail = current.slice(-overlap).trimStart();
        const withOverlap = `${tail}\n\n${unit}`;
        current = withOverlap.length <= maxChars ? withOverlap : unit;
      } else {
        current = unit;
      }
    }
  }

  if (current.trim()) chunks.push(current.trim());
  return chunks.filter((c) => c.length > 0);
}

// ---------------------------------------------------------------------------
// 2. CSV / TSV Table Chunking (RFC-4180 aware, repeats headers in every chunk)
// ---------------------------------------------------------------------------
function parseDelimitedRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const input = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function chunkTabularText(text: string, delimiter: string, filename?: string): string[] {
  const rows = parseDelimitedRows(text, delimiter);
  if (rows.length === 0) return [];

  const headers = rows[0];
  const dataRows = rows.slice(1);
  const label = filename ? `[Table: ${filename}]\n` : "";

  if (dataRows.length === 0) {
    return [`${label}Columns: ${headers.join(", ")}`];
  }

  const MAX_CHARS = 700;
  const MAX_ROWS_PER_CHUNK = 6;
  const chunks: string[] = [];
  let buffer: string[] = [];
  let bufLen = label.length;

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    const pairs = headers
      .map((h, idx) => {
        const val = (row[idx] ?? "").trim();
        if (!val) return null;
        return `${h || `col_${idx + 1}`}: ${val}`;
      })
      .filter(Boolean)
      .join(", ");
    const rowLine = `Row ${i + 1}: ${pairs}`;

    if (
      buffer.length > 0 &&
      (bufLen + rowLine.length + 1 > MAX_CHARS || buffer.length >= MAX_ROWS_PER_CHUNK)
    ) {
      chunks.push(`${label}${buffer.join("\n")}`);
      buffer = [];
      bufLen = label.length;
    }

    buffer.push(rowLine);
    bufLen += rowLine.length + 1;
  }

  if (buffer.length > 0) {
    chunks.push(`${label}${buffer.join("\n")}`);
  }

  return chunks;
}

// ---------------------------------------------------------------------------
// 3. Markdown Heading-Aware Section Chunking (keeps breadcrumbs & code/tables)
// ---------------------------------------------------------------------------
function chunkMarkdown(text: string, maxChars = 1000, overlap = 150): string[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const sections: Array<{ breadcrumb: string; body: string }> = [];
  const headingStack: Array<{ level: number; title: string }> = [];
  let currentBody: string[] = [];
  let inCodeFence = false;

  const flush = () => {
    const body = currentBody.join("\n").trim();
    if (!body) return;
    const breadcrumb = headingStack.map((h) => h.title).join(" > ");
    sections.push({ breadcrumb, body });
    currentBody = [];
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      inCodeFence = !inCodeFence;
      currentBody.push(line);
      continue;
    }

    if (!inCodeFence) {
      const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        flush();
        const level = headingMatch[1].length;
        const title = headingMatch[2].trim();
        while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
          headingStack.pop();
        }
        headingStack.push({ level, title });
        continue;
      }
    }

    currentBody.push(line);
  }
  flush();

  if (sections.length === 0) {
    return recursiveSplitText(text, maxChars, overlap);
  }

  const chunks: string[] = [];
  for (const sec of sections) {
    const prefix = sec.breadcrumb ? `[Section: ${sec.breadcrumb}]\n` : "";
    const budget = Math.max(300, maxChars - prefix.length);
    const subChunks =
      sec.body.length <= budget
        ? [sec.body]
        : chunkPlainTextWithTables(sec.body, budget, Math.min(overlap, 120));

    for (const sc of subChunks) {
      chunks.push(`${prefix}${sc}`.trim());
    }
  }

  return chunks.filter(Boolean);
}

// ---------------------------------------------------------------------------
// 4. JSON Record/Key-Aware Chunking
// ---------------------------------------------------------------------------
function chunkJson(text: string, maxChars = 900): string[] {
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    return recursiveSplitText(text, maxChars, 120);
  }

  const chunks: string[] = [];

  if (Array.isArray(parsed)) {
    let buffer: string[] = [];
    let len = 0;

    for (let i = 0; i < parsed.length; i++) {
      const itemStr = `Record ${i + 1}: ${JSON.stringify(parsed[i])}`;
      if (buffer.length > 0 && len + itemStr.length + 1 > maxChars) {
        chunks.push(buffer.join("\n"));
        buffer = [];
        len = 0;
      }
      if (itemStr.length > maxChars) {
        chunks.push(...recursiveSplitText(itemStr, maxChars, 80));
      } else {
        buffer.push(itemStr);
        len += itemStr.length + 1;
      }
    }
    if (buffer.length > 0) chunks.push(buffer.join("\n"));
    return chunks;
  }

  if (parsed && typeof parsed === "object") {
    for (const [key, val] of Object.entries(parsed)) {
      const prefix = `[Key: ${key}]\n`;
      const valStr = typeof val === "string" ? val : JSON.stringify(val, null, 2);
      const budget = Math.max(300, maxChars - prefix.length);
      if (valStr.length <= budget) {
        chunks.push(`${prefix}${valStr}`);
      } else {
        for (const sub of recursiveSplitText(valStr, budget, 100)) {
          chunks.push(`${prefix}${sub}`);
        }
      }
    }
    return chunks.filter(Boolean);
  }

  return [String(parsed)];
}

// ---------------------------------------------------------------------------
// 5. PDF Page-Aware Chunking (preserves [Page N] + keeps tables intact)
// ---------------------------------------------------------------------------
function chunkPdfPages(pages: string[], maxChars = 1100, overlap = 180): string[] {
  const chunks: string[] = [];

  for (let i = 0; i < pages.length; i++) {
    const pageText = (pages[i] ?? "").trim();
    if (!pageText) continue;

    const prefix = pages.length > 1 ? `[Page ${i + 1}]\n` : "";
    const budget = Math.max(350, maxChars - prefix.length);
    const pageChunks = chunkPlainTextWithTables(pageText, budget, overlap);

    for (const pc of pageChunks) {
      chunks.push(`${prefix}${pc}`.trim());
    }
  }

  return chunks.filter(Boolean);
}

// ---------------------------------------------------------------------------
// 6. Plain Text with Inline Table Detection (pipe/tab/multi-column tables)
// ---------------------------------------------------------------------------
function isTableLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  // Markdown/ASCII pipe table line: | col1 | col2 |
  if ((t.match(/\|/g) ?? []).length >= 2) return true;
  // Tab-separated table line
  if ((t.match(/\t/g) ?? []).length >= 2) return true;
  return false;
}

function chunkPlainTextWithTables(text: string, maxChars: number, overlap: number): string[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: Array<{ isTable: boolean; lines: string[] }> = [];

  for (const line of lines) {
    const tableRow = isTableLine(line);
    const last = blocks[blocks.length - 1];
    if (last && last.isTable === tableRow) {
      last.lines.push(line);
    } else {
      blocks.push({ isTable: tableRow, lines: [line] });
    }
  }

  const chunks: string[] = [];

  for (const block of blocks) {
    const joined = block.lines.join("\n").trim();
    if (!joined) continue;

    if (block.isTable && block.lines.length >= 2) {
      // Keep table header repeated across table chunks
      const header = block.lines[0].trim();
      const bodyLines = block.lines
        .slice(1)
        .filter((l) => !/^\s*\|?[\s:-]+\|[\s|:-]*$/.test(l)); // skip markdown separator |---|---|
      let buf: string[] = [];
      let len = header.length + 1;

      for (const bl of bodyLines) {
        if (buf.length > 0 && len + bl.length + 1 > maxChars) {
          chunks.push(`${header}\n${buf.join("\n")}`);
          buf = [];
          len = header.length + 1;
        }
        buf.push(bl.trim());
        len += bl.length + 1;
      }
      if (buf.length > 0) chunks.push(`${header}\n${buf.join("\n")}`);
    } else {
      chunks.push(...recursiveSplitText(joined, maxChars, overlap));
    }
  }

  return chunks.filter(Boolean);
}
