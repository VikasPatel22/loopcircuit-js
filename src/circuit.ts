import { canonicalActionHash, ThrashDetector } from "./detector.js";
import {
  BudgetExceededError,
  CircuitTrippedError,
  ErrorVortexError,
  MaxStepsExceededError,
  ThrashDetectedError,
} from "./exceptions.js";
import { generateRecoveryPrompt } from "./intervention.js";
import {
  ActionRecord,
  CircuitBreakerOptions,
  CircuitMetrics,
  CircuitState,
  createMetricsObject,
  Intervention,
  RecordActionInput,
  ThrashType,
  TripPolicy,
  ViolationEntry,
} from "./types.js";

type ErrorCtor = new (
  message: string,
  reason: string,
  metrics?: Record<string, unknown>,
  recoveryPrompt?: string,
) => CircuitTrippedError;

/**
 * Enterprise-grade, zero-dependency circuit breaker and reliability governor for AI agent loops.
 * Protects against infinite loops, oscillating state traps, error cascades, and budget blowouts.
 */
export class CircuitBreaker {
  readonly maxSteps: number;
  readonly maxCostUsd: number;
  readonly maxTokens: number;
  readonly onTrip: TripPolicy;
  readonly detector: ThrashDetector;

  private _state: CircuitState = CircuitState.CLOSED;
  private _stepCounter = 0;
  private _totalCostUsd = 0.0;
  private _totalTokens = 0;
  private _thrashEventsCount = 0;
  private _interventionsCount = 0;
  private _lastIntervention: Intervention | null = null;
  private _history: ActionRecord[] = [];
  private _violations: ViolationEntry[] = [];

  constructor(options: CircuitBreakerOptions = {}) {
    this.maxSteps = options.maxSteps ?? 30;
    this.maxCostUsd = options.maxCostUsd ?? 5.0;
    this.maxTokens = options.maxTokens ?? 200_000;
    this.onTrip = options.onTrip ?? "raise";
    this.detector = new ThrashDetector({
      repetitionThreshold: options.repetitionThreshold ?? 3,
      oscillationThreshold: options.oscillationThreshold ?? 2,
      maxConsecutiveErrors: options.maxConsecutiveErrors ?? 3,
      windowSize: options.windowSize ?? 15,
    });
  }

  get state(): CircuitState {
    return this._state;
  }

  get isHealthy(): boolean {
    return this._state === CircuitState.CLOSED || this._state === CircuitState.HALF_OPEN;
  }

  get isTripped(): boolean {
    return this._state === CircuitState.OPEN;
  }

  get lastIntervention(): Intervention | null {
    return this._lastIntervention;
  }

  /**
   * Records an agent step using either an options object or positional parameters.
   */
  record(input: RecordActionInput): Intervention;
  record(
    toolName: string,
    args?: Record<string, unknown>,
    opts?: Omit<RecordActionInput, "toolName" | "arguments">,
  ): Intervention;
  record(
    toolOrInput: string | RecordActionInput,
    argsArg?: Record<string, unknown>,
    optsArg?: Omit<RecordActionInput, "toolName" | "arguments">,
  ): Intervention {
    const input: RecordActionInput =
      typeof toolOrInput === "string"
        ? { toolName: toolOrInput, arguments: argsArg ?? {}, ...optsArg }
        : toolOrInput;

    const costUsd = Math.max(0.0, input.costUsd ?? 0.0);
    const tokensUsed = Math.max(0, input.tokensUsed ?? 0);

    this._stepCounter += 1;
    this._totalCostUsd += costUsd;
    this._totalTokens += tokensUsed;

    const args = input.arguments ?? {};
    const actionHash = canonicalActionHash(input.toolName, args);

    const record: ActionRecord = Object.freeze({
      stepIndex: this._stepCounter,
      toolName: input.toolName,
      arguments: args,
      result: input.result ?? null,
      error: input.error ?? null,
      costUsd,
      tokensUsed,
      timestamp: Date.now() / 1000,
      actionHash,
    });

    this._history.push(record);
    this.detector.recordAction(record);

    if (this._totalCostUsd > this.maxCostUsd) {
      return this.handleTrip(
        ThrashType.BUDGET_EXCEEDED,
        `Financial budget exceeded: $${this._totalCostUsd.toFixed(4)} > $${this.maxCostUsd.toFixed(4)}`,
        { costUsd: this._totalCostUsd, maxCostUsd: this.maxCostUsd },
        BudgetExceededError,
      );
    }

    if (this._totalTokens > this.maxTokens) {
      return this.handleTrip(
        ThrashType.BUDGET_EXCEEDED,
        `Token budget exceeded: ${this._totalTokens} > ${this.maxTokens} tokens`,
        { tokens: this._totalTokens, maxTokens: this.maxTokens },
        BudgetExceededError,
      );
    }

    if (this._stepCounter > this.maxSteps) {
      return this.handleTrip(
        ThrashType.STEP_LIMIT_EXCEEDED,
        `Execution step limit exceeded: ${this._stepCounter} > ${this.maxSteps} steps`,
        { steps: this._stepCounter, maxSteps: this.maxSteps },
        MaxStepsExceededError,
      );
    }

    const thrash = this.detector.detectThrash();
    if (thrash.hasThrashed && thrash.thrashType) {
      const ErrClass = thrash.thrashType === ThrashType.ERROR_VORTEX ? ErrorVortexError : ThrashDetectedError;
      return this.handleTrip(thrash.thrashType, thrash.reason, thrash.details, ErrClass);
    }

    this._state = CircuitState.CLOSED;
    return {
      shouldTrip: false,
      isWarning: false,
      thrashType: null,
      reason: "",
      recoveryPrompt: "",
      confidence: 1.0,
      details: {},
    };
  }

  private handleTrip(
    thrashType: ThrashType,
    reason: string,
    details: Record<string, unknown>,
    ErrClass: ErrorCtor,
  ): Intervention {
    this._thrashEventsCount += 1;
    const recoveryPrompt = generateRecoveryPrompt(thrashType, details);

    this._violations.push({
      step: this._stepCounter,
      thrashType,
      reason,
      details,
    });

    if (this.onTrip === "raise") {
      this._state = CircuitState.OPEN;
      const intervention: Intervention = {
        shouldTrip: true,
        isWarning: false,
        thrashType,
        reason,
        recoveryPrompt,
        confidence: 1.0,
        details,
      };
      this._lastIntervention = intervention;
      throw new ErrClass(reason, thrashType, this.metrics.toJSON(), recoveryPrompt);
    }

    if (this.onTrip === "intervene") {
      this._state = CircuitState.RECOVERING;
      this._interventionsCount += 1;
      const intervention: Intervention = {
        shouldTrip: false,
        isWarning: true,
        thrashType,
        reason,
        recoveryPrompt,
        confidence: 1.0,
        details,
      };
      this._lastIntervention = intervention;
      return intervention;
    }

    if (this.onTrip === "warn") {
      this._state = CircuitState.HALF_OPEN;
      const intervention: Intervention = {
        shouldTrip: false,
        isWarning: true,
        thrashType,
        reason,
        recoveryPrompt,
        confidence: 1.0,
        details,
      };
      this._lastIntervention = intervention;
      return intervention;
    }

    this._state = CircuitState.HALF_OPEN;
    return {
      shouldTrip: false,
      isWarning: false,
      thrashType: null,
      reason: "",
      recoveryPrompt: "",
      confidence: 1.0,
      details: {},
    };
  }

  get metrics(): CircuitMetrics {
    return createMetricsObject({
      totalSteps: this._stepCounter,
      totalCostUsd: this._totalCostUsd,
      totalTokens: this._totalTokens,
      thrashEventsCount: this._thrashEventsCount,
      interventionsCount: this._interventionsCount,
      state: this._state,
      historyLength: this._history.length,
      violations: [...this._violations],
    });
  }

  reset(): void {
    this._state = CircuitState.CLOSED;
    this._stepCounter = 0;
    this._totalCostUsd = 0.0;
    this._totalTokens = 0;
    this._thrashEventsCount = 0;
    this._interventionsCount = 0;
    this._lastIntervention = null;
    this._history.length = 0;
    this._violations.length = 0;
    this.detector.history.length = 0;
  }

  /** Run a scoped async/sync function with this breaker passed as argument. */
  withBreaker<T>(fn: (breaker: CircuitBreaker) => T): T {
    return fn(this);
  }
}
