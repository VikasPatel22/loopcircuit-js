/** Base error for all loopcircuit errors. */
export class LoopCircuitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Raised when the agent circuit breaker trips and interrupts execution. */
export class CircuitTrippedError extends LoopCircuitError {
  readonly reason: string;
  readonly metrics: Record<string, unknown>;
  readonly recoveryPrompt: string;

  constructor(
    message: string,
    reason: string,
    metrics: Record<string, unknown> = {},
    recoveryPrompt = "",
  ) {
    super(message);
    this.reason = reason;
    this.metrics = metrics;
    this.recoveryPrompt = recoveryPrompt;
  }
}

/** Raised when repetitive loops or oscillation patterns are identified. */
export class ThrashDetectedError extends CircuitTrippedError {}

/** Raised when cumulative dollar spend or token limits are exceeded. */
export class BudgetExceededError extends CircuitTrippedError {}

/** Raised when the loop exceeds maximum permissible execution steps. */
export class MaxStepsExceededError extends CircuitTrippedError {}

/** Raised when an agent gets trapped repeatedly triggering the same error. */
export class ErrorVortexError extends CircuitTrippedError {}
