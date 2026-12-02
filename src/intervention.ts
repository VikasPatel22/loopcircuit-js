import { ThrashType } from "./types.js";

/**
 * Synthesizes an authoritative, structured system intervention prompt designed
 * to break LLMs out of cyclic loops, error traps, or budget overruns.
 */
export function generateRecoveryPrompt(thrashType: ThrashType, details: Record<string, unknown> = {}): string {
  const header = "[SYSTEM GOVERNANCE · LOOP INTERVENTION TRIGGERED]";

  switch (thrashType) {
    case ThrashType.EXACT_REPETITION: {
      const tool = String(details.toolName ?? "the tool");
      const count = Number(details.repeatCount ?? 3);
      return [
        header,
        `You have called tool '${tool}' with identical parameters ${count} times in succession.`,
        "ACTION MANDATE:",
        `1. Immediately STOP calling '${tool}' with these parameters.`,
        "2. You must either try a completely different tool or strategy, or report the roadblock to the user.",
        "3. Do NOT repeat the previous action.",
      ].join("\n");
    }

    case ThrashType.SEMANTIC_OSCILLATION: {
      const cycleTools = Array.isArray(details.cycleTools)
        ? details.cycleTools.join(" -> ")
        : "Action A -> Action B";
      return [
        header,
        `You are caught in an alternating ping-pong loop: [${cycleTools}].`,
        "ACTION MANDATE:",
        "1. Break the oscillation pattern immediately.",
        "2. Reflect on why the cycle is recurring instead of making progress.",
        "3. Switch to a non-cyclical strategy or ask the user for clarification.",
      ].join("\n");
    }

    case ThrashType.CYCLIC_WANDERING: {
      const cycleTools = Array.isArray(details.cycleTools)
        ? details.cycleTools.join(" -> ")
        : "A -> B -> C";
      return [
        header,
        `You are wandering in a periodic multi-step loop: [${cycleTools}].`,
        "ACTION MANDATE:",
        "1. Halt this cycle. Re-evaluate your primary objective from first principles.",
        "2. Summarize what has failed so far and propose an alternative path.",
      ].join("\n");
    }

    case ThrashType.ERROR_VORTEX: {
      const tool = String(details.tool ?? "the tool");
      const err = String(details.errorSignature ?? "unknown failure");
      const count = Number(details.consecutiveErrors ?? 3);
      return [
        header,
        `Tool '${tool}' has failed ${count} times consecutively with the same error:`,
        `'${err}'`,
        "ACTION MANDATE:",
        "1. Do NOT retry this exact command or invocation.",
        "2. Diagnose why the error is persistent (e.g. invalid path, wrong syntax, or missing dependency).",
        "3. Pivot to an alternate diagnostic or reporting tool.",
      ].join("\n");
    }

    case ThrashType.STAGNANT_PROGRESS:
      return [
        header,
        "Your last several actions produced identical output with zero state delta.",
        "ACTION MANDATE:",
        "1. Re-read the user instructions to ensure you are progressing toward the goal.",
        "2. Change your query or action parameters to produce meaningful forward progress.",
      ].join("\n");

    case ThrashType.BUDGET_EXCEEDED: {
      if ("tokens" in details || "maxTokens" in details) {
        const tokens = Number(details.tokens ?? 0);
        const maxTokens = Number(details.maxTokens ?? 0);
        return [
          header,
          `The allotted token budget has been reached (${tokens} used / ${maxTokens} cap).`,
          "ACTION MANDATE:",
          "1. Cease all further expensive API and tool invocations immediately.",
          "2. Deliver your best current answer or summary of progress to the user now.",
        ].join("\n");
      }
      const cost = Number(details.costUsd ?? 0);
      const maxCost = Number(details.maxCostUsd ?? 0);
      return [
        header,
        `The allotted execution budget has been reached ($${cost.toFixed(4)} spent / $${maxCost.toFixed(4)} cap).`,
        "ACTION MANDATE:",
        "1. Cease all further expensive API and tool invocations immediately.",
        "2. Deliver your best current answer or summary of progress to the user now.",
      ].join("\n");
    }

    case ThrashType.STEP_LIMIT_EXCEEDED: {
      const steps = Number(details.steps ?? 0);
      const maxSteps = Number(details.maxSteps ?? 0);
      return [
        header,
        `Maximum step execution depth reached (${steps} / ${maxSteps} steps).`,
        "ACTION MANDATE:",
        "1. Conclude your execution loop.",
        "2. Synthesize your findings and output your final result.",
      ].join("\n");
    }

    default:
      return `${header}\nExecution loop detected. Please re-evaluate your plan and change strategy.`;
  }
}
