// The language model behind Genie: Gemini on the free tier, with backups.
//
// A free-tier model can answer "overloaded" at any moment, or keep a request
// waiting for a long time before saying so. So each request goes down a list
// of models: one that fails, or has not started answering within the limit,
// is skipped and the next one is tried. A model that just failed is moved to
// the back of the list for a minute, so the rest of the turn does not wait
// for it again.

import { createGoogle } from "@ai-sdk/google";
import { APICallError, wrapLanguageModel, type LanguageModel } from "ai";

// Tried in this order. Chosen by measuring which models answer on the free
// tier (21 Dec 2026): on a busy evening only one or two of them were up at any
// moment, and which ones changed minute by minute.
// Override with GENIE_MODELS="model-a,model-b".
const DEFAULT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-flash-lite-latest",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.5-flash",
];

const STREAM_START_LIMIT_MS = 8_000; // streaming: time allowed before the reply starts (a healthy model takes about 2 s)
const FULL_REPLY_LIMIT_MS = 30_000; // non-streaming: time allowed for the whole reply
const REST_AFTER_FAILURE_MS = 60_000;

export function genieModelIds(): string[] {
  const configured = (process.env.GENIE_MODELS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return configured.length > 0 ? configured : DEFAULT_MODELS;
}

class ModelTimeoutError extends Error {}

// When each model last failed. Kept in memory, so it lasts as long as this server instance.
const failedAt = new Map<string, number>();

/** Healthy models first, in the configured order; ones that failed in the last minute go last. */
export function tryOrder<Model extends { modelId: string }>(
  models: Model[],
  failures: Map<string, number> = failedAt,
  now = Date.now(),
): Model[] {
  const resting = (model: Model) => now - (failures.get(model.modelId) ?? -Infinity) < REST_AFTER_FAILURE_MS;
  return [...models.filter((model) => !resting(model)), ...models.filter(resting)];
}

/** Run one model call, giving up if it takes longer than the limit. */
async function withTimeLimit<Result>(
  run: (signal: AbortSignal) => PromiseLike<Result>,
  limitMs: number,
  callerSignal: AbortSignal | undefined,
): Promise<Result> {
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), limitMs);
  try {
    return await run(callerSignal ? AbortSignal.any([callerSignal, limit.signal]) : limit.signal);
  } catch (error) {
    if (limit.signal.aborted && !callerSignal?.aborted) throw new ModelTimeoutError("The model took too long to answer.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Try each model in turn and return the first answer. If none answers, throw the last error. */
async function firstThatAnswers<Model extends { modelId: string }, Result>(
  models: Model[],
  call: (model: Model, signal: AbortSignal) => PromiseLike<Result>,
  limitMs: number,
  callerSignal: AbortSignal | undefined,
): Promise<Result> {
  let lastError: unknown = new Error("No model is configured.");
  for (const model of tryOrder(models)) {
    const started = Date.now();
    try {
      const result = await withTimeLimit((signal) => call(model, signal), limitMs, callerSignal);
      failedAt.delete(model.modelId);
      return result;
    } catch (error) {
      if (callerSignal?.aborted) throw error; // the customer pressed Stop or left
      lastError = error;
      failedAt.set(model.modelId, Date.now());
      // One line in the server log per skipped model, so slow days can be diagnosed.
      const reason =
        error instanceof ModelTimeoutError
          ? "no answer in time"
          : APICallError.isInstance(error)
            ? `status ${error.statusCode}`
            : String(error);
      console.warn(`[genie] ${model.modelId} skipped after ${Date.now() - started} ms: ${reason}`);
    }
  }
  throw lastError;
}

export function genieModel(): LanguageModel {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set. Copy .env.example to .env.local and fill it in.");

  const google = createGoogle({ apiKey });
  const models = genieModelIds().map((id) => google(id));

  return wrapLanguageModel({
    model: models[0],
    middleware: {
      specificationVersion: "v4",
      // Streaming calls (the chat page).
      wrapStream: ({ params }) =>
        firstThatAnswers(
          models,
          (model, signal) => model.doStream({ ...params, abortSignal: signal }),
          STREAM_START_LIMIT_MS,
          params.abortSignal,
        ),
      // Non-streaming calls (scripts).
      wrapGenerate: ({ params }) =>
        firstThatAnswers(
          models,
          (model, signal) => model.doGenerate({ ...params, abortSignal: signal }),
          FULL_REPLY_LIMIT_MS,
          params.abortSignal,
        ),
    },
  });
}
