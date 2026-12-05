import { createFileRoute } from "@tanstack/react-router";
import { getBackendCandidates } from "@/lib/backend-url";

function detectHostingPlatform(): string {
  if (typeof process === "undefined") return "Browser";
  if (process.env["VERCEL"] || process.env["VERCEL_ENV"]) return "Vercel Serverless / Edge";
  if (process.env["RENDER"]) return "Render Web Service";
  return "Node SSR Server";
}

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const candidates = getBackendCandidates();
        let backendData: any = null;
        let backendError: string | null = null;
        let activeBackendUrl: string | null = null;

        for (const url of candidates) {
          try {
            const res = await fetch(`${url}/api/health`, {
              signal: AbortSignal.timeout(5000),
            });
            if (res.ok) {
              backendData = await res.json();
              activeBackendUrl = url;
              break;
            } else {
              backendError = `HTTP ${res.status}: ${await res.text()}`;
            }
          } catch (err: any) {
            backendError = err?.message || String(err);
          }
        }

        const isHealthy = Boolean(backendData && backendData.database?.connected);

        return new Response(
          JSON.stringify(
            {
              status: isHealthy ? "healthy" : "degraded",
              frontend: {
                status: "online",
                platform: detectHostingPlatform(),
                timestamp: new Date().toISOString(),
              },
              backend: backendData || {
                connected: false,
                error: backendError,
                attempted_urls: candidates,
              },
              active_backend_url: activeBackendUrl,
            },
            null,
            2,
          ),
          {
            status: isHealthy ? 200 : 503,
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "no-cache, no-store, must-revalidate",
            },
          },
        );
      },
    },
  },
});
