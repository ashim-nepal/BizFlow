/**
 * Admin data export download (T-271).
 *
 * Fetches `/admin/export` as a blob, reads the filename the server sent in
 * `Content-Disposition`, and hands it to the browser's download manager.
 * Errors keep the normalized `ApiError` (the API client unwraps the JSON
 * envelope out of the blob), so failures surface as toasts, not silent
 * "downloads" of an error page.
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
function filenameFromHeader(header: string | undefined, fallback: string): string {
  if (!header) return fallback;
  const match = /filename="?([^";]+)"?/i.exec(header);
  return match?.[1] ?? fallback;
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
 * Download an export. Returns the filename on success so callers can
 * show a confirmation toast.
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
