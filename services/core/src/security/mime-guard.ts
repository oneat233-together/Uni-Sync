/**
 * mime-guard.ts — MIME type allowlist and upload safety checks.
 */

export const ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set([
  // Office documents
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",   // .docx
  "application/vnd.openxmlformats-officedocument.presentationml.presentation", // .pptx
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",         // .xlsx
  "application/msword",                 // .doc
  "application/vnd.ms-excel",           // .xls
  "application/vnd.ms-powerpoint",      // .ppt
  "application/vnd.oasis.opendocument.text",         // .odt
  "application/vnd.oasis.opendocument.spreadsheet",  // .ods
  "application/vnd.oasis.opendocument.presentation", // .odp
  // PDF
  "application/pdf",
  // Images
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "image/tiff",
  "image/bmp",
  "image/vnd.adobe.photoshop", // .psd
  // Code / text
  "text/plain",
  "text/csv",
  "text/markdown",
  "text/html",
  "text/css",
  "application/json",
  "application/javascript",
  "application/typescript",
  "text/x-python",
  "text/x-java-source",
  "text/x-csrc",
  "text/x-c++src",
  "text/x-sql",
  "text/x-rust",
  "text/x-go",
  // CAD / binary (Tier-1 files, locked for single-writer)
  "application/octet-stream",           // .dwg, .blend, .kicad_pcb, etc.
  "application/x-blender",
  "model/step",
  "model/iges",
  // Archives (upload only — not executed)
  "application/zip",
  "application/x-zip-compressed",
  "application/x-rar-compressed",
  "application/x-7z-compressed",
  "application/x-tar",
  "application/gzip",
  // Notebook / data science
  "application/x-ipynb+json",           // Jupyter notebook
  "application/x-hdf",                  // .h5
  // Audio / video (for media students)
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/x-flac",
  "video/mp4",
  "video/x-msvideo",
  "video/quicktime",
  "video/webm",
]);

export const BLOCKED_EXTENSIONS: ReadonlySet<string> = new Set([
  ".exe",
  ".bat",
  ".cmd",
  ".com",
  ".msi",
  ".dll",
  ".ps1",
  ".vbs",
  ".jar",
  ".sh",
  ".bash",
  ".zsh",
  ".fish",
  ".csh",
  ".cgi",
  ".app",
  ".scr",
  ".pif",
  ".gadget",
  ".hta",
  ".wsf",
  ".reg",
  ".inf",
]);

/**
 * Returns true if the filename extension is not blocked AND the MIME type is on the allowlist.
 * Defends against extension spoofing (.exe renamed to .docx) by checking both.
 */
export function isSafeUpload(filename: string, mimetype: string): boolean {
  // Extract the final extension, normalised to lowercase
  const lastDot = filename.lastIndexOf(".");
  const ext = lastDot >= 0 ? filename.slice(lastDot).toLowerCase() : "";

  if (BLOCKED_EXTENSIONS.has(ext)) return false;

  // Strip charset / boundary qualifiers: "text/plain; charset=utf-8" → "text/plain"
  const normalizedMime = mimetype.split(";")[0].trim().toLowerCase();

  if (!ALLOWED_MIME_TYPES.has(normalizedMime)) return false;

  return true;
}

/**
 * Sanitize a filename:
 * - Removes path traversal sequences (../, ..\, leading /)
 * - Strips null bytes
 * - Normalizes Unicode to NFC
 * - Collapses consecutive dots and spaces
 * - Trims to 255 characters (filesystem limit)
 */
export function sanitizeFilename(filename: string): string {
  // 1. Normalize Unicode
  let name = filename.normalize("NFC");

  // 2. Strip null bytes
  name = name.replace(/\0/g, "");

  // 3. Remove path separators and traversal
  name = name.replace(/[/\\]/g, "_");
  name = name.replace(/\.{2,}/g, ".");

  // 4. Remove leading dots (hidden file conventions on Unix)
  name = name.replace(/^\.+/, "");

  // 5. Remove control characters
  // eslint-disable-next-line no-control-regex
  name = name.replace(/[\x00-\x1f\x7f]/g, "");

  // 6. Collapse multiple spaces/underscores
  name = name.replace(/\s+/g, " ").trim();

  // 7. Enforce max length while preserving extension
  if (name.length > 255) {
    const ext = name.slice(name.lastIndexOf("."));
    const base = name.slice(0, name.lastIndexOf("."));
    name = base.slice(0, 255 - ext.length) + ext;
  }

  // Fallback for empty result
  if (!name) name = "unnamed_file";

  return name;
}
