export { CircuitBreaker } from "./circuit.js";
export { canonicalActionHash, normalizeErrorSignature, ThrashDetector } from "./detector.js";
export type { ThrashDetectionResult, ThrashDetectorOptions } from "./detector.js";
export {
  BudgetExceededError,
  CircuitTrippedError,
  ErrorVortexError,
  LoopCircuitError,
  MaxStepsExceededError,
  ThrashDetectedError,
} from "./exceptions.js";
export { governed } from "./governor.js";
export type { GovernedFunction, GovernedOptions } from "./governor.js";
export { generateRecoveryPrompt } from "./intervention.js";
export { CircuitState, ThrashType } from "./types.js";
export type {
  ActionRecord,
  CircuitBreakerOptions,
  CircuitMetrics,
  Intervention,
  RecordActionInput,
  TripPolicy,
  ViolationEntry,
} from "./types.js";
export { auditTraceFile } from "./cli.js";
export type { AuditedEvent, AuditTraceOptions } from "./cli.js";
