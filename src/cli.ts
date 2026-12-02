import fs from "node:fs";
import path from "node:path";
import { CircuitBreaker } from "./circuit.js";
import { ThrashType } from "./types.js";

export interface AuditTraceOptions {
  maxSteps?: number;
  maxCost?: number;
  repeatLimit?: number;
  json?: boolean;
  silent?: boolean;
}

export interface AuditedEvent {
  line: number;
  step: number;
  type: ThrashType;
  reason: string;
}

/**
 * Replays an agent execution log (.jsonl) through CircuitBreaker to detect thrash patterns.
 * Returns exit code 0 when clean, 1 when thrash/budget events occurred or file missing.
 */
export function auditTraceFile(filePath: string, options: AuditTraceOptions = {}): number {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    if (!options.silent) {
      console.error(`Error: Trace file not found: ${filePath}`);
    }
    return 1;
  }

  const breaker = new CircuitBreaker({
    maxSteps: options.maxSteps ?? 30,
    maxCostUsd: options.maxCost ?? 5.0,
    repetitionThreshold: options.repeatLimit ?? 3,
    onTrip: "intervene",
  });

  const events: AuditedEvent[] = [];
  const rawLines = fs.readFileSync(resolved, "utf8").split(/\r?\n/);

  let lineNum = 0;
  for (const raw of rawLines) {
    const line = raw.trim();
    if (!line) continue;
    lineNum += 1;

    let item: Record<string, unknown>;
    try {
      item = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }

    const tool = String(item.tool ?? item.tool_name ?? item.toolName ?? item.action ?? "unknown");
    const args = (item.args ?? item.arguments ?? {}) as Record<string, unknown>;
    const result = item.result ?? item.observation;
    const error = item.error != null ? String(item.error) : null;
    const costUsd = Number(item.cost ?? item.cost_usd ?? item.costUsd ?? 0) || 0;
    const tokensUsed = Number(item.tokens ?? item.tokens_used ?? item.tokensUsed ?? 0) || 0;

    const intervention = breaker.record({
      toolName: tool,
      arguments: args,
      result,
      error,
      costUsd,
      tokensUsed,
    });

    if (intervention.thrashType) {
      events.push({
        line: lineNum,
        step: breaker.metrics.totalSteps,
        type: intervention.thrashType,
        reason: intervention.reason,
      });
    }
  }

  const metrics = breaker.metrics.toJSON();
  if (!options.silent) {
    if (options.json) {
      console.log(JSON.stringify({ metrics, thrashEvents: events }, null, 2));
    } else {
      const bar = "=".repeat(65);
      console.log(bar);
      console.log("loopcircuit Trace Audit Summary");
      console.log(bar);
      console.log(`Total Steps Replayed:  ${metrics.totalSteps}`);
      console.log(`Total Cost Incurred:   $${Number(metrics.totalCostUsd).toFixed(4)}`);
      console.log(`Tokens Consumed:       ${metrics.totalTokens}`);
      console.log(`Thrash Events Caught:  ${events.length}`);
      console.log(`Final Circuit State:   ${String(metrics.state).toUpperCase()}`);
      if (events.length > 0) {
        console.log("\n[!] DETECTED FAILURE PATTERNS:");
        for (const ev of events) {
          console.log(`  - Step ${ev.step} (line ${ev.line}): [${ev.type.toUpperCase()}] ${ev.reason}`);
        }
      } else {
        console.log("\nTrace is clean: No repetitive loops, oscillations, or vortex traps found.");
      }
      console.log(bar);
    }
  }

  return events.length === 0 ? 0 : 1;
}

export function main(argv: string[] = process.argv.slice(2)): number {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    console.log("Usage: loopcircuit audit <trace.jsonl> [--max-steps 30] [--max-cost 5.0] [--repeat-limit 3] [--json]");
    return argv.length === 0 ? 1 : 0;
  }

  if (argv[0] !== "audit" || !argv[1]) {
    console.error("Error: Expected `loopcircuit audit <file.jsonl>`");
    return 1;
  }

  const file = argv[1];
  const opts: AuditTraceOptions = {};
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--max-steps" && argv[i + 1]) {
      opts.maxSteps = Number(argv[++i]);
    } else if (arg === "--max-cost" && argv[i + 1]) {
      opts.maxCost = Number(argv[++i]);
    } else if (arg === "--repeat-limit" && argv[i + 1]) {
      opts.repeatLimit = Number(argv[++i]);
    } else if (arg === "--json") {
      opts.json = true;
    }
  }

  return auditTraceFile(file, opts);
}

if (typeof require !== "undefined" && require.main === module) {
  process.exitCode = main();
}
