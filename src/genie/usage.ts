// How much model work one Genie turn took. The server adds it up and sends it
// with the reply; the chat page shows it and the eval script uses it for cost.

export type TurnUsage = {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  models: string[]; // the models that answered, in case the first choice was busy
};

type FinishedStep = {
  usage: { inputTokens?: number | undefined; outputTokens?: number | undefined };
  response: { modelId: string };
};

/** A running total for one turn: call add() after each model call, then read total(). */
export function usageCounter() {
  const totals = { modelCalls: 0, inputTokens: 0, outputTokens: 0 };
  const models = new Set<string>();
  return {
    add(step: FinishedStep) {
      totals.modelCalls += 1;
      totals.inputTokens += step.usage.inputTokens ?? 0;
      totals.outputTokens += step.usage.outputTokens ?? 0;
      models.add(step.response.modelId);
    },
    total: (): TurnUsage => ({ ...totals, models: [...models] }),
  };
}
