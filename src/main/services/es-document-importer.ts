/** 履歴書・ESファイルをElectron Main内で読み取り、ES欄に分ける。元ファイルは保存しない。 */
import { createRequire } from "node:module";
import { extname } from "node:path";
import mammoth from "mammoth";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createWorker } from "tesseract.js";

import { AppError } from "../app-error.ts";
import {
  ES_BODY_HARD_LIMIT,
  ES_DOCUMENT_MAX_BYTES,
  ES_KINDS,
  type EsDocumentImportInput,
  type EsDocumentImportResult,
  type EsItem,
  type EsKind,
} from "../../shared/types.ts";

const MAX_PDF_PAGES = 20;
const MAX_DOCX_EXPANDED_BYTES = 50 * 1024 * 1024;
const MAX_DOCX_ENTRIES = 2_000;
const MAX_IMAGE_PIXELS = 24_000_000;
const MAX_EXTRACTED_CHARACTERS = ES_BODY_HARD_LIMIT * ES_KINDS.length;
const OCR_TIMEOUT_MS = 90_000;
const require = createRequire(import.meta.url);

type JapaneseOcrData = { langPath: string; gzip: boolean };

const HEADING_PATTERNS: { kind: EsKind; pattern: RegExp }[] = [
  { kind: "self_pr", pattern: /^(?:自己\s*PR|自己アピール|Self\s*PR)(?:\s+(.*)|(?:を教えてください|を説明してください|について教えてください|について))?$/iu },
  { kind: "gakuchika", pattern: /^(?:ガクチカ|学生時代に力を入れたこと|学生時代に頑張ったこと|学生時代の経験)(?:\s+(.*)|(?:を教えてください|について教えてください|について))?$/u },
  { kind: "motivation", pattern: /^(?:志望動機|志望理由|応募理由|応募動機)(?:\s+(.*)|(?:を教えてください|について教えてください|について))?$/u },
  { kind: "career", pattern: /^(?:履歴書|職務経歴|経歴|学歴|職歴|保有資格|資格)(?:\s+(.*)|(?:を教えてください|について教えてください|について))?$/u },
];

function asBuffer(data: Uint8Array | ArrayBuffer): Buffer {
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

function decodeText(data: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data).replace(/^\uFEFF/u, "");
  } catch {
    try {
      return new TextDecoder("shift_jis").decode(data).replace(/^\uFEFF/u, "");
    } catch {
      throw new AppError("E_VALIDATION", "テキストを読み取れません。UTF-8またはShift-JISのファイルを選んでください。");
    }
  }
}

function assertFileSignature(extension: string, data: Buffer): void {
  if (extension === ".pdf") {
    if (!data.subarray(0, 1024).includes(Buffer.from("%PDF-"))) {
      throw new AppError("E_VALIDATION", "PDFファイルとして読み取れません。ファイルを確認してください。");
    }
  } else if (extension === ".docx") {
    if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) {
      throw new AppError("E_VALIDATION", "Wordファイルとして読み取れません。DOCX形式を選んでください。");
    }
  } else if (extension === ".png") {
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (!data.subarray(0, 8).equals(signature)) {
      throw new AppError("E_VALIDATION", "PNG画像として読み取れません。ファイルを確認してください。");
    }
  } else if (extension === ".jpg" || extension === ".jpeg") {
    if (data.length < 3 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) {
      throw new AppError("E_VALIDATION", "JPG画像として読み取れません。ファイルを確認してください。");
    }
  }
}

/** DOCXはZIP形式。サイズ申告値を見てから展開し、極端な圧縮ファイルを拒否する。 */
function assertDocxArchiveLimits(data: Buffer): void {
  if (data.length < 22) {
    throw new AppError("E_VALIDATION", "DOCXファイルの構造を読み取れません。ファイルを確認してください。");
  }
  const minimumOffset = Math.max(0, data.length - 65_557);
  let endOffset = -1;
  for (let offset = data.length - 22; offset >= minimumOffset; offset -= 1) {
    if (data.readUInt32LE(offset) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) {
    throw new AppError("E_VALIDATION", "DOCXファイルの構造を読み取れません。ファイルを確認してください。");
  }
  const commentLength = data.readUInt16LE(endOffset + 20);
  if (endOffset + 22 + commentLength > data.length) {
    throw new AppError("E_VALIDATION", "DOCXファイルの構造を読み取れません。ファイルを確認してください。");
  }

  const entryCount = data.readUInt16LE(endOffset + 10);
  const centralSize = data.readUInt32LE(endOffset + 12);
  const centralOffset = data.readUInt32LE(endOffset + 16);
  if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff || entryCount > MAX_DOCX_ENTRIES) {
    throw new AppError("E_VALIDATION", "このDOCXファイルの構造には対応していません。");
  }
  if (centralOffset + centralSize > endOffset) {
    throw new AppError("E_VALIDATION", "DOCXファイルの構造を読み取れません。ファイルを確認してください。");
  }

  let offset = centralOffset;
  let expandedBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > endOffset || data.readUInt32LE(offset) !== 0x02014b50) {
      throw new AppError("E_VALIDATION", "DOCXファイルの構造を読み取れません。ファイルを確認してください。");
    }
    const compressedSize = data.readUInt32LE(offset + 20);
    const uncompressedSize = data.readUInt32LE(offset + 24);
    const nameLength = data.readUInt16LE(offset + 28);
    const extraLength = data.readUInt16LE(offset + 30);
    const commentLength = data.readUInt16LE(offset + 32);
    const nextOffset = offset + 46 + nameLength + extraLength + commentLength;
    if (nextOffset > endOffset || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw new AppError("E_VALIDATION", "このDOCXファイルの構造には対応していません。");
    }
    expandedBytes += uncompressedSize;
    if (expandedBytes > MAX_DOCX_EXPANDED_BYTES) {
      throw new AppError("E_VALIDATION", "展開後のDOCXが大きすぎます。内容を分けて読み込んでください。");
    }
    offset = nextOffset;
  }
  if (offset !== centralOffset + centralSize) {
    throw new AppError("E_VALIDATION", "DOCXファイルの構造を読み取れません。ファイルを確認してください。");
  }
}

function imagePixelCount(extension: string, data: Buffer): number | null {
  if (extension === ".png" && data.length >= 24) {
    return data.readUInt32BE(16) * data.readUInt32BE(20);
  }
  if (extension !== ".jpg" && extension !== ".jpeg") return null;

  const startOfFrameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset + 4 < data.length) {
    if (data[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = data[offset + 1];
    offset += 2;
    if (marker === undefined || marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > data.length) break;
    const segmentLength = data.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > data.length) break;
    if (startOfFrameMarkers.has(marker) && segmentLength >= 7) {
      return data.readUInt16BE(offset + 3) * data.readUInt16BE(offset + 5);
    }
    offset += segmentLength;
  }
  return null;
}

async function extractPdf(data: Buffer): Promise<string> {
  const loadingTask = getDocument({ data: new Uint8Array(data), useSystemFonts: true });
  try {
    const document = await loadingTask.promise;
    if (document.numPages > MAX_PDF_PAGES) {
      throw new AppError("E_VALIDATION", `PDFは${MAX_PDF_PAGES}ページ以内のものを選んでください。`);
    }
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(content.items.map((item) => {
        if (!("str" in item)) return "";
        return item.str + ("hasEOL" in item && item.hasEOL ? "\n" : " ");
      }).join(""));
      page.cleanup();
    }
    return pages.join("\n");
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("E_VALIDATION", "PDFを読み取れません。パスワード保護されていないPDFを選んでください。");
  } finally {
    try {
      await loadingTask.destroy();
    } catch {
      // Preserve the useful parse result or error if PDF.js cleanup fails.
    }
  }
}

async function extractOcr(data: Buffer): Promise<{ text: string; confidence: number }> {
  const japaneseData = require("@tesseract.js-data/jpn") as JapaneseOcrData;
  const workerPath = require.resolve("tesseract.js/src/worker-script/node/index.js");
  const worker = await createWorker("jpn", 1, {
    workerPath,
    langPath: japaneseData.langPath,
    gzip: japaneseData.gzip,
    cacheMethod: "none",
  });
  let timeoutHandle: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new AppError("E_VALIDATION", "画像の読み取りに時間がかかりすぎました。画像を小さくして再度お試しください。")), OCR_TIMEOUT_MS);
    });
    const result = await Promise.race([worker.recognize(data), timeout]);
    return { text: result.data.text, confidence: Math.round(result.data.confidence) };
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    await worker.terminate();
  }
}

async function extractText(extension: string, data: Buffer): Promise<{ text: string; method: "text" | "ocr"; confidence: number | null }> {
  if (extension === ".txt" || extension === ".md") {
    return { text: decodeText(data), method: "text", confidence: null };
  }
  if (extension === ".docx") {
    assertDocxArchiveLimits(data);
    try {
      const result = await mammoth.extractRawText({ buffer: data });
      return { text: result.value, method: "text", confidence: null };
    } catch {
      throw new AppError("E_VALIDATION", "Wordの内容を読み取れません。DOCXファイルが壊れていないか確認してください。");
    }
  }
  if (extension === ".pdf") {
    return { text: await extractPdf(data), method: "text", confidence: null };
  }
  const result = await extractOcr(data);
  return { text: result.text, method: "ocr", confidence: result.confidence };
}

function normalizeHeading(line: string): string {
  return line
    .replace(/^\s*(?:(?:問|Q)\s*\d+|\d+)[.)、:：\s]*/iu, "")
    .replace(/^(?:設問|質問)\s*\d+[.)、:：\s]*/u, "")
    .replace(/^[\s■◆●※・▪*#]+/u, "")
    .replace(/[【〔［「『]/gu, " ")
    .replace(/[】〕］」』]/gu, " ")
    .replace(/[（(][^）)]*[）)]/gu, " ")
    .replace(/[：:]/gu, " ")
    .replace(/ＰＲ/gu, "PR")
    .replace(/\s+/gu, " ")
    .trim();
}

function fallbackKind(fileName: string, text: string): EsKind {
  const hint = `${fileName} ${text.slice(0, 300)}`;
  if (/履歴書|職務経歴|学歴|職歴|保有資格|資格|resume|curriculum vitae/iu.test(hint)) return "career";
  if (/志望動機|志望理由|応募理由|応募動機/iu.test(hint)) return "motivation";
  if (/ガクチカ|学生時代に力を入れた|学生時代に頑張った/iu.test(hint)) return "gakuchika";
  if (/自己PR|自己アピール|self.?pr/iu.test(hint)) return "self_pr";
  return "self_pr";
}

function splitIntoItems(fileName: string, text: string): { items: EsItem[]; warnings: string[] } {
  const sections: Record<EsKind, string[]> = { self_pr: [], gakuchika: [], motivation: [], career: [] };
  const preamble: string[] = [];
  const warnings: string[] = [];
  let currentKind: EsKind | null = null;
  let headingCount = 0;

  for (const rawLine of text.replace(/\r\n?/gu, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      if (currentKind && sections[currentKind].length > 0) sections[currentKind].push("");
      continue;
    }
    const normalized = normalizeHeading(line);
    let match: { kind: EsKind; content: string } | undefined;
    for (const candidate of HEADING_PATTERNS) {
      const result = candidate.pattern.exec(normalized);
      if (result) {
        match = { kind: candidate.kind, content: result[1]?.trim() ?? "" };
        break;
      }
    }
    if (match) {
      currentKind = match.kind;
      headingCount += 1;
      if (match.content) sections[currentKind].push(match.content);
    } else if (currentKind) {
      sections[currentKind].push(line);
    } else {
      preamble.push(line);
    }
  }

  if (headingCount === 0) {
    const kind = fallbackKind(fileName, text);
    sections[kind] = [text.trim()];
    const label = fieldsLabel(kind);
    warnings.push(`見出しを判別できなかったため、全文を「${label}」に仮置きしました。保存前に内容を確認してください。`);
  } else if (preamble.length > 0) {
    const firstKind = ES_KINDS.find((kind) => sections[kind].length > 0) ?? "self_pr";
    sections[firstKind] = [...preamble, "", ...sections[firstKind]];
    warnings.push("見出しより前の文章も最初の項目に含めています。保存前に確認してください。");
  }

  const items = ES_KINDS.map((kind) => {
    const body = sections[kind].join("\n").trim();
    if (body.length > ES_BODY_HARD_LIMIT) {
      warnings.push(`「${fieldsLabel(kind)}」の文章が上限を超えたため、${ES_BODY_HARD_LIMIT.toLocaleString()}文字まで読み込みました。`);
    }
    return { kind, body: body.slice(0, ES_BODY_HARD_LIMIT) };
  });
  return { items, warnings };
}

function fieldsLabel(kind: EsKind): string {
  switch (kind) {
    case "self_pr": return "自己PR";
    case "gakuchika": return "学生時代に力を入れたこと";
    case "motivation": return "志望動機";
    case "career": return "経歴・学歴・資格";
  }
}

export async function importEsDocument(input: EsDocumentImportInput): Promise<EsDocumentImportResult> {
  const extension = extname(input.fileName).toLowerCase();
  const supported = new Set([".pdf", ".docx", ".txt", ".md", ".png", ".jpg", ".jpeg"]);
  if (!supported.has(extension)) {
    throw new AppError("E_VALIDATION", "PDF、DOCX、TXT、MD、PNG、JPGのいずれかを選んでください。");
  }

  const data = asBuffer(input.data);
  if (data.length === 0 || data.length > ES_DOCUMENT_MAX_BYTES) {
    throw new AppError("E_VALIDATION", "ファイルは15MB以下のものを選んでください。");
  }
  assertFileSignature(extension, data);

  const isImage = extension === ".png" || extension === ".jpg" || extension === ".jpeg";
  if (isImage) {
    const pixels = imagePixelCount(extension, data);
    if (pixels !== null && pixels > MAX_IMAGE_PIXELS) {
      throw new AppError("E_VALIDATION", "画像の解像度が大きすぎます。小さくしてから読み込んでください。");
    }
  }

  const extracted = await extractText(extension, data);
  const normalizedText = extracted.text.split("\u0000").join("").trim();
  if (!normalizedText) {
    const message = extension === ".pdf"
      ? "PDFから文字を読み取れません。スキャンPDFの場合はページをPNGまたはJPGで追加してください。"
      : "書類から文字を読み取れませんでした。画像が鮮明か、文章を含むファイルか確認してください。";
    throw new AppError("E_VALIDATION", message);
  }
  if (normalizedText.length > MAX_EXTRACTED_CHARACTERS) {
    throw new AppError("E_VALIDATION", "読み取った文章が長すぎます。書類を分けて追加してください。");
  }

  const { items, warnings } = splitIntoItems(input.fileName, normalizedText);
  if (extracted.confidence !== null && extracted.confidence < 60) {
    warnings.push("画像の読み取り精度が低い可能性があります。文章を確認してから保存してください。");
  }

  return {
    fileName: input.fileName,
    method: extracted.method,
    items,
    recognizedCharacters: normalizedText.replace(/\s/gu, "").length,
    confidence: extracted.confidence,
    warnings,
  };
}
