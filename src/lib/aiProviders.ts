import OpenAI from "openai"
import { isDemo } from "@/lib/demo"

/**
 * Multi-provider AI registry. Every supported provider exposes an OpenAI-SDK
 * compatible chat/completions endpoint, so we keep a single code path and only
 * vary { baseURL, apiKey, model } per provider. Function calling uses the modern
 * `tools`/`tool_calls` shape, which all of these accept (the legacy
 * `functions`/`function_call` shape is NOT accepted by Gemini/Anthropic's compat
 * layers, which is why the chat route migrated to `tools`).
 *
 * Selection: a per-user preference (User.aiProvider) → the AI_PROVIDER env →
 * `groq` default. A provider is only usable if its API key env var is set.
 *
 * MODELS DO NOT LAST. In 2026 the makers switched off the default of four of the five
 * providers, and nobody noticed: the assistant only said that something went wrong. When
 * one goes, `ask` says which now, and `*_MODEL` on the server helps without a release.
 * Where they announce it:
 *   https://console.groq.com/docs/deprecations
 *   https://developers.openai.com/api/docs/deprecations
 *   https://platform.claude.com/docs/en/about-claude/model-deprecations
 *   https://api-docs.deepseek.com/updates/
 *   https://ai.google.dev/gemini-api/docs/deprecations
 */

export type AIProviderId = "groq" | "openai" | "anthropic" | "deepseek" | "gemini"

export const AI_PROVIDER_IDS: AIProviderId[] = [
  "groq",
  "openai",
  "anthropic",
  "deepseek",
  "gemini",
]

export const DEFAULT_PROVIDER: AIProviderId = "groq"

interface ProviderDef {
  id: AIProviderId
  label: string
  apiKeyEnv: string
  modelEnv: string
  insightsModelEnv: string
  /** undefined → OpenAI's default base URL. */
  baseURL?: string
  defaultChatModel: string
  defaultInsightsModel: string
  /** What the most that may be written is called there. */
  limit: "max_tokens" | "max_completion_tokens"
  docsUrl: string
}

const PROVIDERS: Record<AIProviderId, ProviderDef> = {
  groq: {
    id: "groq",
    label: "Groq (gpt-oss)",
    apiKeyEnv: "GROQ_API_KEY",
    modelEnv: "GROQ_MODEL",
    insightsModelEnv: "GROQ_INSIGHTS_MODEL",
    baseURL: "https://api.groq.com/openai/v1",
    defaultChatModel: "openai/gpt-oss-120b",
    defaultInsightsModel: "openai/gpt-oss-20b",
    limit: "max_completion_tokens",
    docsUrl: "https://console.groq.com/",
  },
  openai: {
    id: "openai",
    label: "OpenAI (GPT)",
    apiKeyEnv: "OPENAI_API_KEY",
    modelEnv: "OPENAI_MODEL",
    insightsModelEnv: "OPENAI_INSIGHTS_MODEL",
    baseURL: undefined,
    defaultChatModel: "gpt-6-luna",
    defaultInsightsModel: "gpt-6-luna",
    limit: "max_completion_tokens",
    docsUrl: "https://platform.openai.com/api-keys",
  },
  anthropic: {
    id: "anthropic",
    label: "Claude (Anthropic)",
    apiKeyEnv: "ANTHROPIC_API_KEY",
    modelEnv: "ANTHROPIC_MODEL",
    insightsModelEnv: "ANTHROPIC_INSIGHTS_MODEL",
    // Anthropic's OpenAI-compatibility endpoint (accepts the OpenAI SDK + tools).
    baseURL: "https://api.anthropic.com/v1/",
    defaultChatModel: "claude-haiku-5-5",
    defaultInsightsModel: "claude-haiku-5-5",
    limit: "max_tokens",
    docsUrl: "https://console.anthropic.com/",
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    modelEnv: "DEEPSEEK_MODEL",
    insightsModelEnv: "DEEPSEEK_INSIGHTS_MODEL",
    baseURL: "https://api.deepseek.com",
    defaultChatModel: "deepseek-flash",
    defaultInsightsModel: "deepseek-flash",
    limit: "max_tokens",
    docsUrl: "https://platform.deepseek.com/",
  },
  gemini: {
    id: "gemini",
    label: "Gemini (Google)",
    apiKeyEnv: "GEMINI_API_KEY",
    modelEnv: "GEMINI_MODEL",
    insightsModelEnv: "GEMINI_INSIGHTS_MODEL",
    // Google's OpenAI-compatibility endpoint.
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    defaultChatModel: "gemini-3.6-flash",
    defaultInsightsModel: "gemini-3.6-flash",
    limit: "max_tokens",
    docsUrl: "https://aistudio.google.com/apikey",
  },
}

export function isValidProvider(id?: string | null): id is AIProviderId {
  return !!id && (AI_PROVIDER_IDS as string[]).includes(id)
}

function apiKeyFor(def: ProviderDef): string {
  return (process.env[def.apiKeyEnv] || "").trim()
}

/** An env override wins only if it's non-empty after trimming; else the default. */
function resolveModel(envVar: string, fallback: string): string {
  return (process.env[envVar] || "").trim() || fallback
}

/**
 * Whether a provider has an API key configured (env var set + non-empty). None has in a
 * demo: every question costs, and nothing counts how many a stranger asks.
 */
export function isProviderConfigured(id: AIProviderId): boolean {
  return !isDemo() && apiKeyFor(PROVIDERS[id]).length > 0
}

/**
 * Resolve which provider should actually be used. Preference order:
 *   1. the caller's preference (valid + configured)
 *   2. the AI_PROVIDER env (valid + configured)
 *   3. the `groq` default (configured)
 *   4. the first configured provider, whatever it is
 * Returns null when NO provider has a key — callers surface a friendly error.
 */
export function resolveProviderId(preferred?: string | null): AIProviderId | null {
  const envPref = process.env.AI_PROVIDER
  const ordered: (AIProviderId | undefined)[] = [
    isValidProvider(preferred) ? preferred : undefined,
    isValidProvider(envPref) ? envPref : undefined,
    DEFAULT_PROVIDER,
  ]
  for (const c of ordered) {
    if (c && isProviderConfigured(c)) return c
  }
  return AI_PROVIDER_IDS.find(isProviderConfigured) ?? null
}

export interface ResolvedAIClient {
  client: OpenAI
  providerId: AIProviderId
  label: string
  chatModel: string
  insightsModel: string
}

/**
 * Build an OpenAI-SDK client for the resolved provider, or null when no provider
 * is configured. Model can be overridden per provider via the *_MODEL env vars.
 */
export function getAIClient(preferred?: string | null): ResolvedAIClient | null {
  const id = resolveProviderId(preferred)
  if (!id) return null

  const def = PROVIDERS[id]
  const client = new OpenAI({
    apiKey: apiKeyFor(def),
    ...(def.baseURL ? { baseURL: def.baseURL } : {}),
    // The SDK defaults to a 600s timeout with 2 retries, and it retries the
    // timeout itself — a stalled provider connection locked the chat widget
    // (textarea and send button disabled, no cancel) for up to an hour, and a
    // single chat turn makes up to four calls, one after the other.
    timeout: 60_000,
    maxRetries: 1,
  })

  return {
    client,
    providerId: id,
    label: def.label,
    chatModel: resolveModel(def.modelEnv, def.defaultChatModel),
    insightsModel: resolveModel(def.insightsModelEnv, def.defaultInsightsModel),
  }
}

/**
 * What a model has to be told besides the question, by how its name begins. They all
 * think before they answer, which is slow, and counts as part of the answer. A model
 * that is not in here, because somebody set another one on the server, is told nothing:
 * many answer 400 to a setting that they do not know.
 */
const NEEDS: [name: RegExp, settings: Record<string, unknown>][] = [
  // Cannot stop thinking. It need not send its thoughts along.
  [/^openai\/gpt-oss-/, { reasoning_effort: "low", include_reasoning: false }],
  // Takes tools on this endpoint only when it does not think.
  [/^gpt-6-luna/, { reasoning_effort: "none" }],
  // Refuses a tool that it has to call while it thinks.
  [/^deepseek-/, { reasoning_effort: "none" }],
  // Cannot stop thinking either.
  [/^gemini-3\.6-flash/, { reasoning_effort: "minimal" }],
]
const needsOf = (model: string) => NEEDS.find(([name]) => name.test(model))?.[1]

/** What went wrong at the provider, in words for whoever asked. */
export class AITrouble extends Error {}

function troubleOf(error: unknown, provider: string, model: string, setting: string): AITrouble | null {
  const { status, code, message = "", headers } = (error ?? {}) as {
    status?: number; code?: unknown; message?: string; headers?: Record<string, string | null | undefined>
  }
  if (status === 404 || code === "model_decommissioned" || (status === 400 && /model not exist/i.test(message)))
    return new AITrouble(`${provider} no longer offers the model ${model}. Pick another provider in Settings, or set ${setting} on the server.`)
  if (status === 429) {
    // The SDK has waited and tried again if it is less than a minute. It is more when the
    // questions of a whole day are used up.
    const minutes = Math.ceil(Number(headers?.["retry-after"]) / 60)
    return new AITrouble(
      minutes > 1
        ? `${provider} takes no more questions for the next ${minutes} minutes.`
        : `${provider} takes no more questions for now. Try again in a little while.`,
    )
  }
  // More than the model can read, or at Groq more than it takes in a minute.
  if (status === 413 || code === "context_length_exceeded")
    return new AITrouble(`This is too long for ${provider}. Make it shorter, or pick another provider in Settings.`)
  if (status === 401) return new AITrouble(`${provider} does not accept the key on the server.`)
  // The words of the SDK. It has tried twice by then.
  if (/^(Connection error|Request timed out)/.test(message))
    return new AITrouble(`${provider} does not answer. Try again in a little while.`)
  return null
}

interface Question {
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[]
  /** What it may call. */
  tools?: OpenAI.Chat.Completions.ChatCompletionTool[]
  /** The one of them that it has to call. */
  must?: string
  /** The most that it may write, in tokens, thoughts included. */
  most: number
  /** By the smaller model. It has a limit of its own at Groq, and does for the insights and a sentence or two. */
  insights?: boolean
  /** How long to wait, in milliseconds, for what can be done without. It is not tried again. */
  patience?: number
}

/**
 * Ask the model, and get its message. What differs from one provider to the next is in
 * here and nowhere else. No `temperature`: Claude, and whatever thinks at OpenAI, answers
 * 400 to any but their own.
 */
export async function ask(ai: ResolvedAIClient, { messages, tools, must, most, insights, patience }: Question) {
  const def = PROVIDERS[ai.providerId]
  const model = insights ? ai.insightsModel : ai.chatModel
  // Not the `timeout` of the SDK. That is over as soon as an answer begins, and DeepSeek
  // begins with empty lines, for as long as ten minutes.
  const wait: [{ signal: AbortSignal; maxRetries: number }?] = patience
    ? [{ signal: AbortSignal.timeout(patience), maxRetries: 0 }]
    : []
  try {
    const answer = await ai.client.chat.completions.create({
      model,
      messages,
      ...(tools && { tools, tool_choice: must ? { type: "function", function: { name: must } } : "auto" }),
      [def.limit]: most,
      ...needsOf(model),
    } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming, ...wait)
    return answer.choices[0]?.message
  } catch (error) {
    throw troubleOf(error, def.label.split(" (")[0], model, insights ? def.insightsModelEnv : def.modelEnv) ?? error
  }
}

/** Public-safe provider metadata for the settings UI (never exposes keys). */
export interface ProviderStatus {
  id: AIProviderId
  label: string
  configured: boolean
  docsUrl: string
  model: string
}

export function listProviderStatus(): ProviderStatus[] {
  return AI_PROVIDER_IDS.map((id) => {
    const def = PROVIDERS[id]
    return {
      id,
      label: def.label,
      configured: isProviderConfigured(id),
      docsUrl: def.docsUrl,
      model: resolveModel(def.modelEnv, def.defaultChatModel),
    }
  })
}
