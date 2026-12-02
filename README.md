# loopcircuit (JavaScript / TypeScript)

[![Version](https://img.shields.io/badge/version-v0.1.0-3178C6.svg)](https://github.com/VikasPatel22/loopcircuit-js)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](#)

Autonomous agent loop governor, circuit-breaker, and anti-thrashing engine for AI agents and LLM execution pipelines.

Zero runtime dependencies. Framework-agnostic. Runs identically in **Node.js**, **VS Code Extensions**, **Cloudflare Workers**, **Deno**, **Bun**, and browsers.

---

## Key Capabilities

- **Cycle & Oscillation Detection**: Catches consecutive exact repetitions (`EXACT_REPETITION`), 2-step ping-pong oscillation (`SEMANTIC_OSCILLATION`), and periodic multi-step loops (`CYCLIC_WANDERING`) via recursive order-independent SHA-256 hashing.
- **Error Vortex Recognition**: Normalizes stack traces (memory addresses, line numbers, timestamps) to detect recurring root-cause failures (`ERROR_VORTEX`).
- **Stagnation Detection**: Flags consecutive non-empty identical outputs producing zero forward progress (`STAGNANT_PROGRESS`).
- **Multi-Policy Responses (`onTrip`)**:
  - `"raise"`: Immediately throws typed errors (`ThrashDetectedError`, `BudgetExceededError`, `MaxStepsExceededError`, `ErrorVortexError`).
  - `"intervene"`: Returns a structured corrective `recoveryPrompt` to inject into the LLM conversation.
  - `"warn"` / `"silent"`: Half-opens the breaker while recording violations.
- **Hard Spend, Token & Step Caps**: Enforces `maxCostUsd`, `maxTokens`, and `maxSteps`.
- **Dual ESM + CommonJS + Full TypeScript `.d.ts` + CLI Tracer (`loopcircuit audit`)**.

---

## Installation

```bash
# Install directly from GitHub (auto-compiles ESM + CJS)
npm install github:VikasPatel22/loopcircuit-js

# Or clone to inspect, customize, and run tests
git clone https://github.com/VikasPatel22/loopcircuit-js.git
cd loopcircuit-js && npm install && npm test
```

---

## Quickstart

### Interactive Circuit Breaker (TypeScript / ESM / CJS)

```ts
import { CircuitBreaker } from "loopcircuit";

const breaker = new CircuitBreaker({
  maxSteps: 20,
  maxCostUsd: 2.0,
  repetitionThreshold: 3,
  onTrip: "intervene", // Injects corrective prompt instead of throwing
});

for (const step of agentSteps) {
  const intervention = breaker.record({
    toolName: step.tool,
    arguments: step.args,
    result: step.output,
    error: step.error,
    costUsd: step.cost,
    tokensUsed: step.tokens,
  });

  if (intervention.isWarning) {
    agentMessages.push({ role: "user", content: intervention.recoveryPrompt });
  }
}
```

### Functional `governed()` Wrapper

```ts
import { governed } from "loopcircuit";

const runAgentLoop = governed(
  async (breaker, task: string) => {
    while (true) {
      const action = await planNext(task);
      const output = await execute(action);
      breaker.record(action.tool, action.args, { result: output });
    }
  },
  { maxSteps: 15, maxCostUsd: 1.0, onTrip: "raise" },
);
```

---

## CLI Trace Auditor

Audit JSONL agent logs for infinite loops, oscillations, and spend:

```bash
npx loopcircuit audit agent_run.jsonl
npx loopcircuit audit agent_run.jsonl --max-cost 2.50 --json
```

---

## License

MIT License
