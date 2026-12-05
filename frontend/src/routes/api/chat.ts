import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, streamText, type UIMessage } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

import { detectTopic, getTopicPrompt, type TopicType } from "@/lib/mentor-knowledge";
import { getBackendCandidates } from "@/lib/backend-url";
import { MISTRAL_MODEL_ID, readSseDeltaContent } from "@/lib/ai-gateway.server";
import type { Blueprint, StudentProfile } from "@/lib/types";

type Body = {
  messages?: unknown;
  message?: string;
  context?: {
    profile?: StudentProfile;
    blueprint?: Blueprint;
  };
  currentTopic?: TopicType;
  history?: Array<{ role: string; content: string }>;
};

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

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as Body;

          // Case 1: Direct atomic chat request from Mentor UI
          if (body.message) {
            const userPrompt = body.message;
            const messages = (body.history || []).map((h) => ({
              role: h.role,
              content: h.content,
            }));
            messages.push({ role: "user", content: userPrompt });

            const currentTopic: TopicType = body.currentTopic || "getting_started";
            const activeTopic = detectTopic(userPrompt, currentTopic);
            const profile = body.context?.profile;
            const blueprint = body.context?.blueprint;
            const systemPrompt = getTopicPrompt(blueprint, profile, activeTopic);

            const nvidiaKey = process.env["NVIDIA_API_KEY"]?.trim() || "";
            const nvidiaBase = (
              process.env["NVIDIA_BASE_URL"] || "https://integrate.api.nvidia.com/v1"
            ).replace(/\/+$/, "");
            const mistralModel = process.env["NVIDIA_MISTRAL_MODEL"] || MISTRAL_MODEL_ID;
            const groqKey = process.env["GROQ_API_KEY"]?.trim() || "";

            // Strategy A: Direct NVIDIA NIM Mistral model (primary chatbot engine)
            if (nvidiaKey) {
              try {
                const mistralRes = await fetch(`${nvidiaBase}/chat/completions`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${nvidiaKey}`,
                    Accept: "text/event-stream",
                  },
                  body: JSON.stringify({
                    model: mistralModel,
                    messages: [
                      {
                        role: "system",
                        content: systemPrompt,
                      },
                      ...messages,
                    ],
                    max_tokens: 4096,
                    temperature: 0.5,
                    top_p: 1,
                    frequency_penalty: 0,
                    presence_penalty: 0,
                    reasoning_effort: process.env["NVIDIA_MISTRAL_REASONING_EFFORT"] || "low",
                    stream: true,
                  }),
                  signal: AbortSignal.timeout(45000),
                });

                if (mistralRes.ok) {
                  const reply = await readSseDeltaContent(mistralRes);
                  if (reply) {
                    logTerminalActivity(
                      `Yaduk Chat Mentor Agent (NVIDIA Mistral: ${mistralModel} [${activeTopic}])`,
                      true,
                      null,
                      null,
                    );
                    return new Response(JSON.stringify({ text: reply, activeTopic }), {
                      status: 200,
                      headers: { "Content-Type": "application/json" },
                    });
                  }
                }
              } catch (mistralErr: any) {
                logTerminalActivity(
                  "Yaduk Chat Mentor Agent (NVIDIA Mistral)",
                  false,
                  mistralErr?.message || String(mistralErr),
                  "Direct NVIDIA Mistral failed, routing to Backend API Gateway",
                );
              }
            }

            // Strategy B: Route through FastAPI Backend API Gateway (routes to Mistral -> Groq -> Nemotron)
            for (const backendUrl of getBackendCandidates()) {
              try {
                const gwRes = await fetch(`${backendUrl}/api/gateway/chat`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    messages,
                    context: { profile, blueprint, activeTopic },
                    system: systemPrompt,
                  }),
                  signal: AbortSignal.timeout(30000),
                });

                if (gwRes.ok) {
                  const gwData = await gwRes.json();
                  if (gwData.text) {
                    logTerminalActivity(
                      `Yaduk Chat Mentor Agent (Backend Gateway [${activeTopic}])`,
                      true,
                      null,
                      null,
                    );
                    return new Response(JSON.stringify({ text: gwData.text, activeTopic }), {
                      status: 200,
                      headers: { "Content-Type": "application/json" },
                    });
                  }
                }
              } catch (gwErr: any) {
                logTerminalActivity(
                  "Yaduk Chat Mentor Agent (Backend Gateway Fallback)",
                  false,
                  gwErr?.message || String(gwErr),
                  `Backend gateway (${backendUrl}) timed out or failed`,
                );
              }
            }

            // Strategy C: Optional Groq fallback if GROQ_API_KEY is configured
            if (groqKey) {
              try {
                const groqBase = (
                  process.env["GROQ_BASE_URL"] || "https://api.groq.com/openai/v1"
                ).replace(/\/+$/, "");
                const groqModel = process.env["GROQ_MODEL"] || "openai/gpt-oss-120b";
                const groqRes = await fetch(`${groqBase}/chat/completions`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${groqKey}`,
                    "User-Agent":
                      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
                  },
                  body: JSON.stringify({
                    model: groqModel,
                    messages: [
                      {
                        role: "system",
                        content: systemPrompt,
                      },
                      ...messages,
                    ],
                    max_tokens: 2048,
                    temperature: 0.6,
                  }),
                  signal: AbortSignal.timeout(20000),
                });

                if (groqRes.ok) {
                  const groqData = await groqRes.json();
                  const choice = groqData.choices?.[0]?.message;
                  const reply = choice?.content || choice?.reasoning || "";
                  if (reply) {
                    logTerminalActivity(
                      `Yaduk Chat Mentor Agent (Groq Fallback: ${groqModel} [${activeTopic}])`,
                      true,
                      null,
                      null,
                    );
                    return new Response(JSON.stringify({ text: reply, activeTopic }), {
                      status: 200,
                      headers: { "Content-Type": "application/json" },
                    });
                  }
                }
              } catch (groqErr: any) {
                logTerminalActivity(
                  "Yaduk Chat Mentor Agent (Groq Error)",
                  false,
                  groqErr?.message || String(groqErr),
                  "Groq fallback request failed",
                );
              }
            }

            // Strategy D: Resilient default mentor guidance (strictly structured)
            const fallbackText =
              activeTopic === "ui_ux_design"
                ? `### 🎨 Visual & Contrast Verdict\nYour active theme provides high-contrast WCAG AA readability for your engineering capstone.\n\n### 📐 Design System Rationale\n- **Color Palette:** The primary deep tone establishes executive credibility while the accent draws focus to core actions.\n- **Typography:** The pairing provides clean tabular data scanning and clear heading hierarchy.\n\n### 🛠️ Recommended Styling Tweak\n🎯 **Tailwind / CSS Tweak:** Ensure interactive buttons use \`hover:opacity-90 active:scale-98 transition-all\` for responsive tactile feedback.\n\n> 💡 **Design Evaluator Tip:** Emphasize to evaluators that high contrast and accessible data tables were deliberate engineering decisions.`
                : `### 🎯 Core Verdict\nFocus on establishing a verified walking skeleton first: connect your backend database and expose one working API endpoint before expanding your UI.\n\n### ⚙️ Technical Breakdown\n- **Backend Persistence:** Verify migrations and entity relationships early to avoid downstream schema refactors.\n- **API Contracts:** Define strict request/response shapes with TypeScript to ensure end-to-end type safety.\n\n### 🚀 Immediate Next Move\n🎯 **What to do next:** Run your local server and confirm the primary health-check and entity CRUD endpoints respond with HTTP 200.\n\n> 💡 **Supervisor / Viva Tip:** Explain to evaluators that you adopted an API-first methodology to de-risk system integration early.`;

            return new Response(
              JSON.stringify({
                text: fallbackText,
                activeTopic,
              }),
              {
                status: 200,
                headers: { "Content-Type": "application/json" },
              },
            );
          }

          // Case 2: Streaming format (for AI SDK useChat)
          if (!Array.isArray(body.messages)) {
            logTerminalActivity(
              "Yaduk Chat Mentor Agent",
              false,
              "BadRequest: Missing message or messages",
              "Request body missing valid message parameter",
            );
            return new Response("Message parameter is required", { status: 400 });
          }

          const currentTopic: TopicType = body.currentTopic || "getting_started";
          const rawMsgs = Array.isArray(body.messages) ? body.messages : [];
          const lastUserMsg = (rawMsgs as any[]).slice(-1)[0]?.content || "";
          const activeTopic = detectTopic(typeof lastUserMsg === "string" ? lastUserMsg : "", currentTopic);
          const profile = body.context?.profile;
          const blueprint = body.context?.blueprint;
          const systemPrompt = getTopicPrompt(blueprint, profile, activeTopic);

          const nvidiaKey = process.env["NVIDIA_API_KEY"]?.trim() || "";
          const groqKey = process.env["GROQ_API_KEY"]?.trim() || "";

          // Primary Streaming via NVIDIA NIM Mistral
          if (nvidiaKey) {
            const nvidiaBase = (
              process.env["NVIDIA_BASE_URL"] || "https://integrate.api.nvidia.com/v1"
            ).replace(/\/+$/, "");
            const mistralModel = process.env["NVIDIA_MISTRAL_MODEL"] || MISTRAL_MODEL_ID;

            const provider = createOpenAICompatible({
              name: "nvidia-mistral",
              baseURL: nvidiaBase,
              headers: {
                Authorization: `Bearer ${nvidiaKey}`,
              },
              transformRequestBody: (args) => ({
                ...args,
                reasoning_effort: process.env["NVIDIA_MISTRAL_REASONING_EFFORT"] || "low",
              }),
            });

            const result = streamText({
              model: provider(mistralModel),
              system: systemPrompt,
              messages: await convertToModelMessages(body.messages as UIMessage[]),
              temperature: 0.5,
              topP: 1,
              maxOutputTokens: 4096,
            });

            logTerminalActivity(
              `Yaduk Chat Mentor Agent (NVIDIA Mistral: ${mistralModel} [${activeTopic}])`,
              true,
              null,
              null,
            );

            return result.toUIMessageStreamResponse({
              originalMessages: body.messages as UIMessage[],
            });
          }

          // Fallback Streaming via Groq if NVIDIA_API_KEY is not configured
          if (groqKey) {
            const groqModel = process.env["GROQ_MODEL"] || "openai/gpt-oss-120b";
            const provider = createOpenAICompatible({
              name: "groq",
              baseURL: process.env["GROQ_BASE_URL"] || "https://api.groq.com/openai/v1",
              headers: {
                Authorization: `Bearer ${groqKey}`,
                "User-Agent":
                  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
              },
            });

            const result = streamText({
              model: provider(groqModel),
              system: systemPrompt,
              messages: await convertToModelMessages(body.messages as UIMessage[]),
            });

            logTerminalActivity(
              `Yaduk Chat Mentor Agent (Groq: ${groqModel} [${activeTopic}])`,
              true,
              null,
              null,
            );

            return result.toUIMessageStreamResponse({
              originalMessages: body.messages as UIMessage[],
            });
          }

          return new Response(
            JSON.stringify({
              error: "Missing NVIDIA_API_KEY or GROQ_API_KEY for streaming chat.",
            }),
            { status: 503, headers: { "Content-Type": "application/json" } },
          );
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : String(err);
          logTerminalActivity("Yaduk Chat Mentor Agent (Error)", false, errMsg, `Reason: ${errMsg}`);
          return new Response(JSON.stringify({ error: errMsg }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
    },
  },
});
