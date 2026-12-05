import { createServerFn } from "@tanstack/react-start";
import { getBackendBaseUrl } from "./backend-url";
import type { JourneyState } from "./types";

export function isPersistentAuthToken(token: string | null | undefined): token is string {
  return Boolean(
    token &&
      !token.startsWith("local_jwt_") &&
      !token.startsWith("guest_token_"),
  );
}

type ServerLoadResult = {
  exists: boolean;
  state: JourneyState | null;
  updatedAt: string | null;
  unauthorized?: boolean;
  error?: boolean;
};

export const serverLoadJourney = createServerFn({ method: "POST" })
  .validator((data: { token: string }) => data)
  .handler(async ({ data }): Promise<ServerLoadResult> => {
    const base = getBackendBaseUrl();
    try {
      const res = await fetch(`${base}/api/journey`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${data.token}`,
        },
      });
      if (res.status === 401) {
        return { exists: false, state: null, updatedAt: null, unauthorized: true };
      }
      if (!res.ok) {
        return { exists: false, state: null, updatedAt: null, error: true };
      }
      const body = (await res.json()) as {
        exists?: boolean;
        state?: JourneyState | null;
        updated_at?: string | null;
      };
      return {
        exists: Boolean(body.exists),
        state: body.state ?? null,
        updatedAt: body.updated_at ?? null,
      };
    } catch {
      return { exists: false, state: null, updatedAt: null, error: true };
    }
  });

export const serverSaveJourney = createServerFn({ method: "POST" })
  .validator((data: { token: string; state: JourneyState }) => data)
  .handler(async ({ data }): Promise<{ ok: boolean; updatedAt?: string | null }> => {
    const base = getBackendBaseUrl();
    try {
      const res = await fetch(`${base}/api/journey`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${data.token}`,
        },
        body: JSON.stringify({ state: data.state }),
      });
      if (!res.ok) {
        return { ok: false };
      }
      const body = (await res.json()) as { updated_at?: string | null };
      return { ok: true, updatedAt: body.updated_at ?? null };
    } catch {
      return { ok: false };
    }
  });

export const serverDeleteJourney = createServerFn({ method: "POST" })
  .validator((data: { token: string }) => data)
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const base = getBackendBaseUrl();
    try {
      const res = await fetch(`${base}/api/journey`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${data.token}`,
        },
      });
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  });

export async function apiLoadJourney(token: string): Promise<ServerLoadResult> {
  if (!isPersistentAuthToken(token)) {
    return { exists: false, state: null, updatedAt: null };
  }
  return serverLoadJourney({ data: { token } });
}

export async function apiSaveJourney(
  token: string,
  state: JourneyState,
): Promise<{ ok: boolean; updatedAt?: string | null }> {
  if (!isPersistentAuthToken(token)) {
    return { ok: false };
  }
  return serverSaveJourney({ data: { token, state } });
}

export async function apiDeleteJourney(token: string): Promise<{ ok: boolean }> {
  if (!isPersistentAuthToken(token)) {
    return { ok: false };
  }
  return serverDeleteJourney({ data: { token } });
}
