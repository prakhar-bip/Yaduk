/**
 * Resolves candidate backend API URLs across Vercel, Render, and local development.
 */
export function getBackendCandidates(): string[] {
  if (typeof process === "undefined") {
    return ["http://127.0.0.1:8000"];
  }

  const candidates: string[] = [];
  const rawUrl =
    process.env["BACKEND_URL"] ||
    process.env["VITE_BACKEND_URL"] ||
    process.env["VITE_API_URL"];

  if (rawUrl?.trim()) {
    const normalized = rawUrl.trim().replace(/\/+$/, "");
    candidates.push(normalized.startsWith("http") ? normalized : `https://${normalized}`);
  }

  const isHosted = Boolean(
    process.env["VERCEL"] || process.env["VERCEL_ENV"] || process.env["RENDER"],
  );
  if (!isHosted || candidates.length === 0) {
    candidates.push("http://127.0.0.1:8000");
  }

  return Array.from(new Set(candidates));
}

export function getBackendBaseUrl(): string {
  return getBackendCandidates()[0] ?? "http://127.0.0.1:8000";
}
