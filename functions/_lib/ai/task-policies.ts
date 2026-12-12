import type { GenerateAIInput } from "../../../src/lib/ai/types.ts";

export interface AITaskPolicy {
  timeoutMs: number;
  totalBudgetMs: number;
  maxOutputTokens: number;
  temperature: number;
}

export const TASK_POLICIES: Record<string, Partial<AITaskPolicy>> = {
  default: { timeoutMs: 30_000, totalBudgetMs: 75_000, maxOutputTokens: 1_500, temperature: 0.5 },
  "notes-summary": { maxOutputTokens: 1_200, temperature: 0.3 },
  "portfolio-review": { maxOutputTokens: 3_000, temperature: 0.2 },
  "market-agent-close-review": { timeoutMs: 80_000, totalBudgetMs: 90_000, maxOutputTokens: 4_800, temperature: 0 },
  "market-agent-answer": { timeoutMs: 80_000, totalBudgetMs: 90_000, maxOutputTokens: 2_600, temperature: 0.2 },
  "market-agent-financial-tool-plan": { timeoutMs: 12_000, totalBudgetMs: 12_000, maxOutputTokens: 80, temperature: 0 },
  "market-agent-thesis-impact": { timeoutMs: 12_000, totalBudgetMs: 12_000, maxOutputTokens: 1_200, temperature: 0 },
  "holdings-parse": { maxOutputTokens: 2_400, temperature: 0 },
  // Finish the edition or return a fallback before Signal's 120s stream deadline.
  "signal-editorial-filter": { timeoutMs: 100_000, totalBudgetMs: 110_000, maxOutputTokens: 8_000, temperature: 0 },
  "signal-briefing": { timeoutMs: 100_000, totalBudgetMs: 110_000, maxOutputTokens: 12_000, temperature: 0 },
  "signal-annotation-reply": { timeoutMs: 20_000, totalBudgetMs: 40_000, maxOutputTokens: 1_200, temperature: 0.1 },
  "signal-memory-extraction": { timeoutMs: 20_000, totalBudgetMs: 40_000, maxOutputTokens: 800, temperature: 0 },
  "signal-memory-consolidation": { timeoutMs: 30_000, totalBudgetMs: 60_000, maxOutputTokens: 1_600, temperature: 0 },
  "yuzi-turn": { timeoutMs: 25_000, totalBudgetMs: 55_000, maxOutputTokens: 700, temperature: 0.72 },
};

export function resolveTaskPolicy(input: GenerateAIInput): AITaskPolicy {
  const defaults = TASK_POLICIES.default as AITaskPolicy;
  const task = TASK_POLICIES[input.task] ?? {};
  const fixedTemperature = input.task === "market-agent-financial-tool-plan" || input.task === "market-agent-thesis-impact";
  return {
    ...defaults,
    ...task,
    ...(input.temperature === undefined || fixedTemperature ? {} : { temperature: input.temperature }),
    ...(input.maxOutputTokens === undefined ? {} : {
      maxOutputTokens: Math.min(input.maxOutputTokens, task.maxOutputTokens ?? defaults.maxOutputTokens),
    }),
  };
}
