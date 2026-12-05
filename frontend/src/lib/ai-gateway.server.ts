import { getBackendCandidates } from "./backend-url";

export const MISTRAL_MODEL_ID = "mistralai/mistral-large-4-1t-a52b";
export const NEMOTRON_MODEL_ID = "nvidia/nemotron-3.5-super-vl-120b-a12b";
export const MODEL_ID = NEMOTRON_MODEL_ID;

export type LlmTaskType = "fast" | "deep";

export function requireApiKey() {
  return "configured";
}

function logTerminalActivity(
  agent: string,
  success: boolean,
  error?: string | null,
  warningReason?: string | null,
) {
  const now = new Date();
  const date = now.toISOString().split("T")[0];
  const time = now.toTimeString().split(" ")[0];
  const sanitize = (val?: string | null) => {
    if (!val) return "None";
    return String(val).replace(/[\r\n]+/g, " ").replace(/,/g, ";").trim();
  };
  const line = `${date},${time},${sanitize(agent)},${success},${sanitize(error)},${sanitize(warningReason)}`;
  process.stdout.write(line + "\n");
}

function parseJsonResponse<T>(raw: string): T {
  let content = raw.trim();
  if (content.startsWith("```json")) {
    content = content.slice(7);
  } else if (content.startsWith("```")) {
    content = content.slice(3);
  }
  if (content.endsWith("```")) {
    content = content.slice(0, -3);
  }
  content = content.trim();

  try {
    return JSON.parse(content) as T;
  } catch {
    const firstBrace = content.indexOf("{");
    const firstBracket = content.indexOf("[");
    const start =
      firstBrace !== -1 && firstBracket !== -1
        ? Math.min(firstBrace, firstBracket)
        : Math.max(firstBrace, firstBracket);
    const end = Math.max(content.lastIndexOf("}"), content.lastIndexOf("]"));
    if (start !== -1 && end > start) {
      return JSON.parse(content.slice(start, end + 1)) as T;
    }
    throw new Error("Direct LLM response did not contain valid JSON");
  }
}

export async function readSseDeltaContent(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let buffer = "";
  const chunks: string[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const parsed = JSON.parse(data);
        const content = parsed?.choices?.[0]?.delta?.content;
        if (typeof content === "string") {
          chunks.push(content);
        }
      } catch {
        // Ignore partial or malformed SSE lines
      }
    }
  }
  return chunks.join("");
}

async function invokeNvidiaMistralDirect(opts: {
  nvidiaKey: string;
  nvidiaBase: string;
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  maxTokens?: number;
}): Promise<string | null> {
  const model = process.env["NVIDIA_MISTRAL_MODEL"] || MISTRAL_MODEL_ID;
  const res = await fetch(`${opts.nvidiaBase}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.nvidiaKey}`,
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      model,
      messages: opts.messages,
      temperature: opts.temperature ?? 0.5,
      top_p: 1,
      max_tokens: opts.maxTokens ?? 4096,
      frequency_penalty: 0,
      presence_penalty: 0,
      reasoning_effort: process.env["NVIDIA_MISTRAL_REASONING_EFFORT"] || "low",
      stream: true,
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) return null;
  const text = await readSseDeltaContent(res);
  return text || null;
}

async function invokeNvidiaNemotronDirect(opts: {
  nvidiaKey: string;
  nvidiaBase: string;
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  maxTokens?: number;
}): Promise<string | null> {
  const model =
    process.env["NVIDIA_NEMOTRON_MODEL"] ||
    process.env["NVIDIA_MODEL"] ||
    NEMOTRON_MODEL_ID;
  const res = await fetch(`${opts.nvidiaBase}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.nvidiaKey}`,
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      model,
      messages: opts.messages,
      temperature: opts.temperature ?? 1,
      top_p: 0.95,
      max_tokens: opts.maxTokens ?? 16384,
      seed: 42,
      chat_template_kwargs: { enable_thinking: true },
      stream: true,
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) return null;
  const text = await readSseDeltaContent(res);
  return text || null;
}

async function invokeGroqDirect(opts: {
  groqKey: string;
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  maxTokens?: number;
}): Promise<string | null> {
  const groqBase = (process.env["GROQ_BASE_URL"] || "https://api.groq.com/openai/v1").replace(
    /\/+$/,
    "",
  );
  const groqModel = process.env["GROQ_MODEL"] || "openai/gpt-oss-120b";
  const res = await fetch(`${groqBase}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.groqKey}`,
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    },
    body: JSON.stringify({
      model: groqModel,
      messages: opts.messages,
      temperature: opts.temperature ?? 0.4,
      max_tokens: opts.maxTokens ?? 4096,
    }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const msg = data.choices?.[0]?.message;
  return msg?.content || msg?.reasoning || null;
}

async function callDirectLlmFallback(opts: {
  system?: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
  taskType?: LlmTaskType;
}): Promise<string | null> {
  const nvidiaKey = process.env["NVIDIA_API_KEY"]?.trim();
  const nvidiaBase = (
    process.env["NVIDIA_BASE_URL"] || "https://integrate.api.nvidia.com/v1"
  ).replace(/\/+$/, "");
  const groqKey = process.env["GROQ_API_KEY"]?.trim();
  const isDeep = opts.taskType === "deep";

  const messages = [
    ...(opts.system ? [{ role: "system", content: opts.system }] : []),
    { role: "user", content: opts.prompt },
  ];

  const tryMistral = () =>
    nvidiaKey
      ? invokeNvidiaMistralDirect({
          nvidiaKey,
          nvidiaBase,
          messages,
          ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
          ...(opts.maxTokens !== undefined ? { maxTokens: opts.maxTokens } : {}),
        })
      : Promise.resolve(null);

  const tryNemotron = () =>
    nvidiaKey
      ? invokeNvidiaNemotronDirect({
          nvidiaKey,
          nvidiaBase,
          messages,
          ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
          ...(opts.maxTokens !== undefined ? { maxTokens: opts.maxTokens } : {}),
        })
      : Promise.resolve(null);

  const tryGroq = () =>
    groqKey
      ? invokeGroqDirect({
          groqKey,
          messages,
          ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
          ...(opts.maxTokens !== undefined ? { maxTokens: opts.maxTokens } : {}),
        })
      : Promise.resolve(null);

  const runners = isDeep
    ? [tryNemotron, tryMistral, tryGroq]
    : [tryMistral, tryGroq, tryNemotron];

  for (const run of runners) {
    try {
      const text = await run();
      if (text) return text;
    } catch {
      // Try next provider tier
    }
  }

  return null;
}

/**
 * Calls our FastAPI backend powered by NVIDIA Mistral (doc/chat) & NVIDIA Nemotron (reasoning/codegen),
 * with direct LLM fallback if keys are configured on the frontend.
 */
export async function generateJson<T>(opts: {
  system: string;
  prompt: string;
  agentName?: string;
  taskType?: LlmTaskType;
}): Promise<T> {
  const candidates = getBackendCandidates();
  const taskType: LlmTaskType = opts.taskType || "fast";
  let lastError: Error | null = null;

  for (const backendUrl of candidates) {
    try {
      const res = await fetch(`${backendUrl}/api/gateway/generate-json`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system: opts.system,
          prompt: opts.prompt,
          agent_name: opts.agentName || "Yaduk JSON Gateway Agent",
          task_type: taskType,
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        lastError = new Error(`AI Backend Error (${res.status}) at ${backendUrl}: ${err}`);
        continue;
      }

      logTerminalActivity(
        opts.agentName || "Frontend AI Gateway [generate-json]",
        true,
        null,
        null,
      );

      return (await res.json()) as T;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }

  // Fallback directly to NVIDIA NIM / Groq if keys exist in frontend environment
  try {
    const directText = await callDirectLlmFallback({
      system: opts.system,
      prompt: opts.prompt,
      maxTokens: taskType === "deep" ? 16384 : 4096,
      taskType,
    });
    if (directText) {
      logTerminalActivity(
        opts.agentName || "Frontend AI Gateway [generate-json:direct]",
        true,
        null,
        null,
      );
      return parseJsonResponse<T>(directText);
    }
  } catch (directErr) {
    lastError = directErr instanceof Error ? directErr : new Error(String(directErr));
  }

  const errMsg = lastError?.message || "Failed to reach any backend candidate for generateJson";
  logTerminalActivity(
    opts.agentName || "Frontend AI Gateway [generate-json]",
    false,
    errMsg,
    `Reason: ${errMsg}`,
  );
  throw lastError || new Error(errMsg);
}

/**
 * Calls our FastAPI backend for raw code and markdown text generation:
 * - taskType="deep" (default): NVIDIA Nemotron for code generation & complex reasoning
 * - taskType="fast": NVIDIA Mistral for documentation & markdown artifacts
 */
export async function generateText(opts: {
  system?: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
  agentName?: string;
  taskType?: LlmTaskType;
}): Promise<string> {
  const candidates = getBackendCandidates();
  const taskType: LlmTaskType = opts.taskType || "deep";
  let lastError: Error | null = null;

  // Step 1: Attempt native /api/gateway/generate-text on backend candidates
  for (const backendUrl of candidates) {
    try {
      const res = await fetch(`${backendUrl}/api/gateway/generate-text`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system: opts.system,
          prompt: opts.prompt,
          temperature: opts.temperature,
          max_tokens: opts.maxTokens,
          agent_name: opts.agentName || "Yaduk Code Architect Agent",
          task_type: taskType,
        }),
      });

      if (res.status === 404) {
        lastError = new Error(`Route /api/gateway/generate-text not found (404) at ${backendUrl}`);
        continue;
      }

      if (!res.ok) {
        const err = await res.text();
        lastError = new Error(`AI Backend Error (${res.status}) at ${backendUrl}: ${err}`);
        continue;
      }

      logTerminalActivity(
        opts.agentName || "Frontend AI Gateway [generate-text]",
        true,
        null,
        null,
      );

      const data = await res.json();
      return data.text || "";
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }

  // Step 2: Direct LLM fallback if frontend keys exist
  const directText = await callDirectLlmFallback({
    ...(opts.system !== undefined ? { system: opts.system } : {}),
    prompt: opts.prompt,
    ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
    ...(opts.maxTokens !== undefined ? { maxTokens: opts.maxTokens } : {}),
    taskType,
  });
  if (directText) {
    logTerminalActivity(
      opts.agentName || "Frontend AI Gateway [generate-text:direct]",
      true,
      null,
      null,
    );
    return directText;
  }

  // Step 3: Fallback to /api/gateway/generate-json with wrapped JSON format
  try {
    const wrappedPrompt = `${opts.prompt}\n\nIMPORTANT: Return strictly valid JSON in the format: {"generated_text": "<your entire full code or markdown here>"}`;
    const jsonRes = await generateJson<{
      generated_text?: string;
      text?: string;
      code?: string;
    }>({
      system: opts.system || "You are an expert full-stack engineer and code architect.",
      prompt: wrappedPrompt,
      agentName: opts.agentName || "Yaduk Code Architect Agent (JSON Fallback)",
      taskType,
    });

    const fallbackText = jsonRes.generated_text || jsonRes.text || jsonRes.code;
    if (fallbackText) {
      return fallbackText;
    }
    return typeof jsonRes === "string" ? jsonRes : JSON.stringify(jsonRes, null, 2);
  } catch (fallbackErr) {
    const errMsg =
      fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
    logTerminalActivity(
      opts.agentName || "Frontend AI Gateway [generate-text:fallback]",
      false,
      errMsg,
      `Reason: ${errMsg}`,
    );
    throw lastError || fallbackErr;
  }
}
