import {AI_TEXT_CHARACTERS} from '../../lib/ai/longContext.mjs';
import type { MaterialPayload } from "./forgeTypes";

// Qualification reviews upload in 5MB parts and may be substantially larger
// than the former browser-only 20MB ceiling. Oversized extracted text is rejected explicitly.
const MAX_FILE_BYTES = 512 * 1024 * 1024;
const MAX_EXTRACTED_CHARACTERS = AI_TEXT_CHARACTERS;
class MaterialContextLimitError extends Error {constructor(){super('材料文字超过单次可处理容量，请拆分文件后重试。尚未截断或提交这份材料。');}}

function extensionOf(name: string) {
  return name.toLowerCase().split(".").pop() ?? "";
}

function normalizeText(value: string) {
  return value
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

function completeMaterialText(value: string) {
  const normalized = normalizeText(value);
  if (normalized.length <= MAX_EXTRACTED_CHARACTERS) return normalized;
  throw new MaterialContextLimitError();
}

function decodeXmlText(value: string) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function readPdf(file: File) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const document = await pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
  }).promise;
  const pages: string[] = [];
  const locations: string[] = [];
  let extractedCharacters = 0;

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const text = await page.getTextContent();
    const positioned = text.items.flatMap((item) => {
      if (typeof item !== "object" || !item || !("str" in item)) return [];
      const value = String(item.str ?? "").trim();
      if (!value) return [];
      const transform = "transform" in item && Array.isArray(item.transform)
        ? item.transform.map(Number)
        : [];
      return [{
        value,
        x: Number.isFinite(transform[4]) ? transform[4] : 0,
        y: Number.isFinite(transform[5]) ? transform[5] : 0,
        width: "width" in item && Number.isFinite(Number(item.width)) ? Number(item.width) : 0,
        height: "height" in item && Number.isFinite(Number(item.height)) ? Math.abs(Number(item.height)) : Math.abs(transform[3] || 10),
      }];
    });
    const ordered = [...positioned].sort((left, right) => right.y - left.y || left.x - right.x);
    const lines: Array<{ y: number; height: number; items: typeof positioned }> = [];
    for (const item of ordered) {
      const previous = lines.at(-1);
      const tolerance = Math.max(2, Math.min(6, item.height * 0.45));
      if (!previous || Math.abs(previous.y - item.y) > tolerance) {
        lines.push({ y: item.y, height: item.height, items: [item] });
      } else {
        previous.items.push(item);
        previous.height = Math.max(previous.height, item.height);
      }
    }
    const pageText = lines.map((line) => {
      const row = [...line.items].sort((left, right) => left.x - right.x);
      let result = "";
      let rightEdge = 0;
      for (const item of row) {
        const gap = result ? item.x - rightEdge : 0;
        if (result && gap > Math.max(1.5, line.height * 0.18)) result += gap > line.height * 1.8 ? "    " : " ";
        result += item.value;
        rightEdge = Math.max(rightEdge, item.x + item.width);
      }
      return result.trimEnd();
    }).filter(Boolean).join("\n");
    if (pageText.trim()) {
      pages.push(`[第 ${pageNumber} 页]\n${pageText}`);
      locations.push(`第 ${pageNumber} 页`);
      extractedCharacters += pageText.length;
    }
    if (extractedCharacters > MAX_EXTRACTED_CHARACTERS) throw new MaterialContextLimitError();
  }

  return { text: pages.join("\n\n"), locations };
}

async function readDocx(file: File) {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({
    arrayBuffer: await file.arrayBuffer(),
  });
  return {
    text: result.value,
    locations: ["正文"],
  };
}

async function readWorkbook(file: File) {
  const excelReader = await import("read-excel-file");
  const readXlsxFile = excelReader.default;
  try {
    const sheetNames = await excelReader.readSheetNames(file);
    const sections: string[] = [];
    const locations: string[] = [];

    for (const sheetName of sheetNames) {
      const rows = await readXlsxFile(file, { sheet: sheetName });
      const text = rows
        .map((row) =>
          row
            .map((cell) =>
              cell instanceof Date ? cell.toISOString() : String(cell ?? ""),
            )
            .join(" | "),
        )
        .filter((row) => row.replace(/\|/g, "").trim())
        .join("\n");
      if (!text.trim()) continue;
      sections.push(`[工作表：${sheetName}]\n${text}`);
      locations.push(`工作表：${sheetName}`);
      if (sections.join("\n").length > MAX_EXTRACTED_CHARACTERS) throw new MaterialContextLimitError();
    }

    return { text: sections.join("\n\n"), locations };
  } catch (error) {
    if(error instanceof MaterialContextLimitError)throw error;
    throw new Error(`“${file.name}”不是可读取的 .xlsx 工作簿。请不要把 .xls、.xlsb 或 .csv 直接改名为 .xlsx；如文件有密码，请先另存为无密码的 .xlsx 后再上传。`);
  }
}

async function readPptx(file: File) {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((left, right) => {
      const leftNumber = Number(left.match(/slide(\d+)/)?.[1] ?? 0);
      const rightNumber = Number(right.match(/slide(\d+)/)?.[1] ?? 0);
      return leftNumber - rightNumber;
    });
  const slides: string[] = [];
  const locations: string[] = [];

  for (const slideName of slideNames) {
    const slideNumber = Number(slideName.match(/slide(\d+)/)?.[1] ?? 0);
    const xml = await zip.file(slideName)?.async("text");
    if (!xml) continue;
    const text = Array.from(xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g))
      .map((match) => decodeXmlText(match[1]))
      .join(" ");
    if (text.trim()) {
      slides.push(`[第 ${slideNumber} 页]\n${text}`);
      locations.push(`第 ${slideNumber} 页`);
    }
    if (slides.join("\n").length > MAX_EXTRACTED_CHARACTERS) throw new MaterialContextLimitError();
  }

  return { text: slides.join("\n\n"), locations };
}

export const supportedMaterialExtensions =
  ".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.json,.xml,.rtf,.log,.eml,.html,.htm";
export const supportedDeliverableMaterialExtensions = supportedMaterialExtensions;

async function readHtml(file: File) {
  // Template contents stay inert and disconnected: no scripts run or resources load.
  const template = document.createElement("template");
  template.innerHTML = await file.text();
  template.content.querySelectorAll("script,style,template,noscript,iframe,object,embed,head,title,svg").forEach((node) => node.remove());
  template.content.querySelectorAll("br").forEach((node) => node.replaceWith("\n"));
  template.content.querySelectorAll("h1,h2,h3,h4,h5,h6,p,div,section,article,header,footer,li,tr,blockquote,pre,hr,dt,dd").forEach((node) => {
    node.before("\n");
    node.append("\n");
  });
  template.content.querySelectorAll("td,th").forEach((node) => node.append("\t"));
  const text = (template.content.textContent ?? "").split("\n").map((line) => line.trimEnd()).filter(Boolean).join("\n");
  return { text, locations: ["正文"] };
}

export const extractDeliverableMaterial = extractProjectMaterial;

export async function extractProjectMaterial(file: File): Promise<MaterialPayload> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`${file.name} 超过 512MB，请拆分后再上传。`);
  }

  const extension = extensionOf(file.name);
  let extracted: { text: string; locations: string[] };

  const html = ["html", "htm"].includes(extension);
  if (html) {
    extracted = await readHtml(file);
  } else if (extension === "pdf") {
    extracted = await readPdf(file);
  } else if (extension === "docx") {
    extracted = await readDocx(file);
  } else if (extension === "xlsx") {
    extracted = await readWorkbook(file);
  } else if (extension === "pptx") {
    extracted = await readPptx(file);
  } else if (["txt", "md", "csv", "json", "xml", "rtf", "log", "eml"].includes(extension)) {
    extracted = {
      text: await file.text(),
      locations: ["全文"],
    };
  } else {
    throw new Error(
      `${file.name} 暂不支持。请上传 PDF、DOCX、XLSX、PPTX、TXT、Markdown、CSV、JSON、XML、RTF、LOG、EML 或 HTML。`,
    );
  }

  const content = completeMaterialText(extracted.text);
  if (!content) {
    throw new Error(`${file.name} 没有提取到可读取的文字。`);
  }

  return {
    id: crypto.randomUUID(),
    name: file.name,
    mimeType: html ? "text/html; charset=utf-8" : file.type || `application/${extension}`,
    size: file.size,
    addedAt: new Date().toISOString(),
    status: "ready",
    excerpt: content.slice(0, 1_400),
    locations: extracted.locations.slice(0, 12),
    content,
  };
}
