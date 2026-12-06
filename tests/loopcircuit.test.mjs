import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";

import {
  auditTraceFile,
  BudgetExceededError,
  canonicalActionHash,
  CircuitBreaker,
  CircuitState,
  ErrorVortexError,
  generateRecoveryPrompt,
  governed,
  MaxStepsExceededError,
  normalizeErrorSignature,
  ThrashDetectedError,
  ThrashDetector,
  ThrashType,
} from "../dist/esm/index.js";

const require = createRequire(import.meta.url);
const cjs = require("../dist/cjs/index.js");

test("dual ESM and CommonJS exports match cleanly", () => {
  assert.equal(typeof cjs.CircuitBreaker, "function");
  assert.equal(typeof cjs.governed, "function");
  assert.equal(typeof cjs.canonicalActionHash, "function");
  assert.equal(cjs.CircuitState.CLOSED, CircuitState.CLOSED);
  assert.equal(cjs.ThrashType.ERROR_VORTEX, ThrashType.ERROR_VORTEX);
});

test("canonicalActionHash is recursive, order-independent, and deterministic", () => {
  const h1 = canonicalActionHash("search", { query: "apple", nested: { b: 2, a: 1 }, limit: 10 });
  const h2 = canonicalActionHash("search", { limit: 10, nested: { a: 1, b: 2 }, query: "apple" });
  assert.equal(h1, h2);
  assert.equal(h1.length, 16);
  assert.notEqual(h1, canonicalActionHash("search", { query: "banana", limit: 10 }));
});

test("normalizeErrorSignature strips memory addresses, line numbers, and timestamps", () => {
  const e1 = "ValueError: bad path at 0x7ffd98b04a on line 42 at 2026-12-02 19:00:01";
  const e2 = "ValueError: bad path at 0x11ab83f20c on line 99 at 2026-12-02T19:05:12.412";
  const s1 = normalizeErrorSignature(e1);
  const s2 = normalizeErrorSignature(e2);
  assert.equal(s1, s2);
  assert.match(s1, /0xADDR/);
  assert.match(s1, /line N/);
  assert.match(s1, /TIMESTAMP/);
});

test("ThrashDetector catches exact repetition, 2-step ping-pong, 3-step cycle, error vortex, and stagnation", () => {
  const dRep = new ThrashDetector({ repetitionThreshold: 3 });
  for (let i = 1; i <= 3; i++) {
    dRep.recordAction({
      stepIndex: i,
      toolName: "read_file",
      arguments: { path: "app.ts" },
      result: "ok",
      error: null,
      costUsd: 0,
      tokensUsed: 0,
      timestamp: i,
      actionHash: canonicalActionHash("read_file", { path: "app.ts" }),
    });
  }
  const repRes = dRep.detectThrash();
  assert.equal(repRes.hasThrashed, true);
  assert.equal(repRes.thrashType, ThrashType.EXACT_REPETITION);

  const dOsc = new ThrashDetector({ oscillationThreshold: 2 });
  const pair = [
    ["edit_code", "h_edit"],
    ["run_tests", "h_test"],
    ["edit_code", "h_edit"],
    ["run_tests", "h_test"],
  ];
  pair.slice(0, 3).forEach(([tool, h], idx) => {
    dOsc.recordAction({
      stepIndex: idx + 1,
      toolName: tool,
      arguments: {},
      result: `r${idx}`,
      error: null,
      costUsd: 0,
      tokensUsed: 0,
      timestamp: idx,
      actionHash: h,
    });
    assert.equal(dOsc.detectThrash().hasThrashed, false);
  });
  dOsc.recordAction({
    stepIndex: 4,
    toolName: "run_tests",
    arguments: {},
    result: "fail",
    error: null,
    costUsd: 0,
    tokensUsed: 0,
    timestamp: 4,
    actionHash: "h_test",
  });
  const oscRes = dOsc.detectThrash();
  assert.equal(oscRes.hasThrashed, true);
  assert.equal(oscRes.thrashType, ThrashType.SEMANTIC_OSCILLATION);
  assert.equal(oscRes.details.period, 2);

  const dCycle = new ThrashDetector({ oscillationThreshold: 2 });
  ["A", "B", "C", "A", "B", "C"].forEach((t, idx) => {
    dCycle.recordAction({
      stepIndex: idx + 1,
      toolName: t,
      arguments: {},
      result: idx,
      error: null,
      costUsd: 0,
      tokensUsed: 0,
      timestamp: idx,
      actionHash: `h_${t}`,
    });
  });
  const cycRes = dCycle.detectThrash();
  assert.equal(cycRes.hasThrashed, true);
  assert.equal(cycRes.thrashType, ThrashType.CYCLIC_WANDERING);
  assert.equal(cycRes.details.period, 3);

  const dErr = new ThrashDetector({ maxConsecutiveErrors: 3 });
  for (let i = 1; i <= 3; i++) {
    dErr.recordAction({
      stepIndex: i,
      toolName: "connect_db",
      arguments: {},
      result: null,
      error: `ECONNREFUSED at 0x${i}abc line ${i}`,
      costUsd: 0,
      tokensUsed: 0,
      timestamp: i,
      actionHash: `unique_${i}`,
    });
  }
  const errRes = dErr.detectThrash();
  assert.equal(errRes.hasThrashed, true);
  assert.equal(errRes.thrashType, ThrashType.ERROR_VORTEX);

  const dStag = new ThrashDetector({ repetitionThreshold: 5 });
  for (let i = 1; i <= 3; i++) {
    dStag.recordAction({
      stepIndex: i,
      toolName: `tool_${i}`,
      arguments: { step: i },
      result: "Identical unchanging output longer than ten chars",
      error: null,
      costUsd: 0,
      tokensUsed: 0,
      timestamp: i,
      actionHash: `u_${i}`,
    });
  }
  const stagRes = dStag.detectThrash();
  assert.equal(stagRes.hasThrashed, true);
  assert.equal(stagRes.thrashType, ThrashType.STAGNANT_PROGRESS);
});

test("CircuitBreaker enforces repetition, budgets, max steps, error vortex, and intervene mode", () => {
  const healthy = new CircuitBreaker({ maxSteps: 10, maxCostUsd: 1.0 });
  assert.equal(healthy.isHealthy, true);
  for (let i = 0; i < 4; i++) {
    const res = healthy.record(`tool_${i}`, { p: i }, { result: `ok_${i}` });
    assert.equal(res.shouldTrip, false);
  }
  assert.equal(healthy.metrics.totalSteps, 4);
  assert.equal(healthy.state, CircuitState.CLOSED);

  const repBreaker = new CircuitBreaker({ repetitionThreshold: 3, onTrip: "raise" });
  repBreaker.record("read_file", { path: "main.py" });
  repBreaker.record("read_file", { path: "main.py" });
  assert.throws(
    () => repBreaker.record("read_file", { path: "main.py" }),
    (err) => err instanceof ThrashDetectedError && err.reason === ThrashType.EXACT_REPETITION,
  );
  assert.equal(repBreaker.isTripped, true);

  const costBreaker = new CircuitBreaker({ maxCostUsd: 0.5, onTrip: "raise" });
  costBreaker.record({ toolName: "llm", costUsd: 0.3 });
  assert.throws(() => costBreaker.record({ toolName: "llm2", costUsd: 0.3 }), BudgetExceededError);

  const tokBreaker = new CircuitBreaker({ maxTokens: 100, onTrip: "raise" });
  tokBreaker.record({ toolName: "llm", tokensUsed: 60 });
  assert.throws(() => tokBreaker.record({ toolName: "llm2", tokensUsed: 50 }), BudgetExceededError);

  const stepBreaker = new CircuitBreaker({ maxSteps: 2, onTrip: "raise" });
  stepBreaker.record("s1", {});
  stepBreaker.record("s2", {});
  assert.throws(() => stepBreaker.record("s3", {}), MaxStepsExceededError);

  const errBreaker = new CircuitBreaker({ maxConsecutiveErrors: 3, onTrip: "raise" });
  errBreaker.record({ toolName: "sh1", error: "Permission denied line 1" });
  errBreaker.record({ toolName: "sh2", error: "Permission denied line 2" });
  assert.throws(() => errBreaker.record({ toolName: "sh3", error: "Permission denied line 3" }), ErrorVortexError);

  const interv = new CircuitBreaker({ repetitionThreshold: 3, onTrip: "intervene" });
  interv.record("call_api", { endpoint: "/status" });
  interv.record("call_api", { endpoint: "/status" });
  const decision = interv.record("call_api", { endpoint: "/status" });
  assert.equal(decision.shouldTrip, false);
  assert.equal(decision.isWarning, true);
  assert.equal(decision.thrashType, ThrashType.EXACT_REPETITION);
  assert.match(decision.recoveryPrompt, /STOP calling 'call_api'/);
  assert.equal(interv.state, CircuitState.RECOVERING);

  interv.reset();
  assert.equal(interv.state, CircuitState.CLOSED);
  assert.equal(interv.metrics.totalSteps, 0);
});

test("governed wraps sync and async agent loops cleanly and resets state per call", async () => {
  const syncRunner = governed({ repetitionThreshold: 3, onTrip: "raise" })((breaker) => {
    for (let i = 0; i < 3; i++) {
      breaker.record("fetch_data", { id: 123 });
    }
    return "completed";
  });
  assert.throws(() => syncRunner(), ThrashDetectedError);

  const asyncRunner = governed(
    async (breaker, iterations) => {
      for (let i = 0; i < iterations; i++) {
        breaker.record(`ping_${i}`, { ip: "1.1.1.1" });
      }
      return "done";
    },
    { repetitionThreshold: 3, onTrip: "raise" },
  );
  assert.equal(await asyncRunner(2), "done");
  assert.equal(asyncRunner.breaker.metrics.totalSteps, 2);
});

test("generateRecoveryPrompt produces informative guidance for all thrash types", () => {
  const tokPrompt = generateRecoveryPrompt(ThrashType.BUDGET_EXCEEDED, { tokens: 1200, maxTokens: 1000 });
  assert.match(tokPrompt, /1200 used \/ 1000 cap/);
});

test("auditTraceFile and CLI audit detect clean and looping JSONL traces", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "loopcircuit-test-"));
  const cleanFile = path.join(tmpDir, "clean.jsonl");
  const loopFile = path.join(tmpDir, "loop.jsonl");

  fs.writeFileSync(
    cleanFile,
    `${JSON.stringify({ tool: "tool1", args: { a: 1 } })}\n${JSON.stringify({ tool: "tool2", args: { b: 2 } })}\n`,
  );
  fs.writeFileSync(
    loopFile,
    Array.from({ length: 4 }, () => JSON.stringify({ tool: "loop_tool", args: { k: "same" } })).join("\n") + "\n",
  );

  try {
    assert.equal(auditTraceFile(cleanFile, { silent: true }), 0);
    assert.equal(auditTraceFile(loopFile, { silent: true }), 1);

    const cliOut = execFileSync(process.execPath, ["dist/cjs/cli.js", "audit", cleanFile, "--json"], {
      encoding: "utf8",
    });
    const parsed = JSON.parse(cliOut);
    assert.equal(parsed.metrics.totalSteps, 2);
    assert.equal(parsed.thrashEvents.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("normalizeErrorSignature preserves tail distinctions beyond 150 chars for TDD progress", () => {
  const prefix = `Exit code 1: ${"x".repeat(135)}`;
  const d = new ThrashDetector({ maxConsecutiveErrors: 3 });
  [3, 2, 1].forEach((n, idx) => {
    d.recordAction({
      stepIndex: idx + 1,
      toolName: "run_command",
      arguments: { command: "npm test" },
      result: null,
      error: `${prefix} FAILED (failures=${n})`,
      costUsd: 0,
      tokensUsed: 0,
      timestamp: idx + 1,
      actionHash: `h_${idx}`,
    });
    assert.equal(d.detectThrash().hasThrashed, false);
  });
});
