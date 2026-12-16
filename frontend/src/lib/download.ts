/**
 * Blob download helpers.
 *
 * `downloadExport` (T-271) fetches `/admin/export` as a blob; `downloadFile`
 * fetches any protected binary/text resource (invoice PDF, privacy exports).
 * Both read the filename from `Content-Disposition` when present. Errors
 * keep the normalized `ApiError` (the API client unwraps the JSON envelope
 * out of the blob), so failures surface as toasts, not silent "downloads"
 * of an error page.
 */

import { api } from "@/lib/api";
import type { ExportFormat, ExportQuery } from "@/lib/types";

const EXTENSIONS: Record<ExportFormat, string> = {
  csv: "csv",
  json: "json",
  xlsx: "xlsx",
  pdf: "pdf",
};

/** Pull `filename="..."` out of a Content-Disposition header. */
function filenameFromHeader(header: string | null | undefined, fallback: string): string {
  if (!header) return fallback;
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header);
  if (!match?.[1]) return fallback;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/** Trigger a browser download for an in-memory blob. */
function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoke on the next tick so the download has time to start.
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * Download an admin data export. Returns the filename on success so callers
 * can show a confirmation toast.
 */
export async function downloadExport(query: ExportQuery): Promise<string> {
  const { resource, format, ...params } = query;
  const { data, headers } = await api.get<Blob>("/admin/export", {
    params: { resource, format, ...params },
    responseType: "blob",
    timeout: 60_000,
  });

  const fallback = `bizflow-${resource}-${new Date()
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, "")}.${EXTENSIONS[format]}`;
  const filename = filenameFromHeader(
    headers["content-disposition"] as string | undefined,
    fallback,
  );
  saveBlob(data, filename);
  return filename;
}

/**
 * Fetch a protected binary/text resource as a blob and trigger a browser
 * download (invoice PDF T-255, privacy export files T-257). Returns the
 * saved filename.
 */
export async function downloadFile(
  url: string,
  fallbackFilename: string,
): Promise<string> {
  const response = await api.get(url, { responseType: "blob" });
  const filename = filenameFromHeader(
    response.headers["content-disposition"] as string | undefined,
    fallbackFilename,
  );
  saveBlob(response.data as Blob, filename);
  return filename;
}
