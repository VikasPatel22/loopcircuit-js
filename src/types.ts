/** Current state of the agent execution circuit breaker. */
export enum CircuitState {
  CLOSED = "closed",
  HALF_OPEN = "half_open",
  OPEN = "open",
  RECOVERING = "recovering",
}

/** Categorization of agent loop failure patterns. */
export enum ThrashType {
  EXACT_REPETITION = "exact_repetition",
  SEMANTIC_OSCILLATION = "semantic_oscillation",
  CYCLIC_WANDERING = "cyclic_wandering",
  ERROR_VORTEX = "error_vortex",
  STAGNANT_PROGRESS = "stagnant_progress",
  STEP_LIMIT_EXCEEDED = "step_limit_exceeded",
  BUDGET_EXCEEDED = "budget_exceeded",
}

export type TripPolicy = "raise" | "intervene" | "warn" | "silent";

/** An immutable audit snapshot of a single agent step. */
export interface ActionRecord {
  readonly stepIndex: number;
  readonly toolName: string;
  readonly arguments: Record<string, unknown>;
  readonly result: unknown;
  readonly error: string | null;
  readonly costUsd: number;
  readonly tokensUsed: number;
  readonly timestamp: number;
  readonly actionHash: string;
}

export interface RecordActionInput {
  toolName: string;
  arguments?: Record<string, unknown>;
  result?: unknown;
  error?: string | null;
  costUsd?: number;
  tokensUsed?: number;
}

/** Actionable decision returned by the circuit breaker following an action record. */
export interface Intervention {
  shouldTrip: boolean;
  isWarning: boolean;
  thrashType: ThrashType | null;
  reason: string;
  recoveryPrompt: string;
  confidence: number;
  details: Record<string, unknown>;
}

export interface ViolationEntry {
  step: number;
  thrashType: ThrashType;
  reason: string;
  details: Record<string, unknown>;
}

export interface CircuitMetrics {
  totalSteps: number;
  totalCostUsd: number;
  totalTokens: number;
  thrashEventsCount: number;
  interventionsCount: number;
  state: CircuitState;
  historyLength: number;
  violations: ViolationEntry[];
  toJSON(): Record<string, unknown>;
}

export interface CircuitBreakerOptions {
  maxSteps?: number;
  maxCostUsd?: number;
  maxTokens?: number;
  repetitionThreshold?: number;
  oscillationThreshold?: number;
  maxConsecutiveErrors?: number;
  onTrip?: TripPolicy;
  windowSize?: number;
}

export function createMetricsObject(data: Omit<CircuitMetrics, "toJSON">): CircuitMetrics {
  return {
    ...data,
    toJSON() {
      return {
        totalSteps: this.totalSteps,
        totalCostUsd: Number(this.totalCostUsd.toFixed(5)),
        totalTokens: this.totalTokens,
        thrashEventsCount: this.thrashEventsCount,
        interventionsCount: this.interventionsCount,
        state: this.state,
        historyLength: this.historyLength,
        violations: this.violations,
      };
    },
  };
}
