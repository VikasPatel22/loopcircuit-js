import { ActionRecord, ThrashType } from "./types.js";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Pure zero-dependency SHA-256 digest (runs identically in Node.js, Workers, Deno, Bun, and Browsers). */
function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

function normalizeValue(val: unknown): unknown {
  if (val === null || val === undefined) {
    return null;
  }
  if (Array.isArray(val)) {
    return val.map((item) => normalizeValue(item));
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = normalizeValue(obj[key]);
    }
    return sorted;
  }
  if (typeof val === "number" || typeof val === "string" || typeof val === "boolean") {
    return val;
  }
  return String(val);
}

/**
 * Computes a deterministic, order-independent 16-char SHA-256 hash for a tool call.
 * Sorts object keys recursively to avoid false positives from parameter ordering.
 */
export function canonicalActionHash(toolName: string, args: Record<string, unknown> = {}): string {
  const payload = normalizeValue({
    tool: toolName.trim().toLowerCase(),
    args: normalizeValue(args),
  });
  const encoded = JSON.stringify(payload);
  return sha256Hex(encoded).slice(0, 16);
}

/**
 * Strips transient pointers, line numbers, memory addresses, and timestamps
 * to extract the structural root cause signature of an error.
 */
export function normalizeErrorSignature(error: string): string {
  if (!error) {
    return "";
  }
  const s = error
    .replace(/0x[0-9a-fA-F]+/g, "0xADDR")
    .replace(/line \d+/gi, "line N")
    .replace(/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?/g, "TIMESTAMP")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length <= 150) {
    return s;
  }
  const digest = sha256Hex(s.slice(136)).slice(0, 8);
  return `${s.slice(0, 136)}..#${digest}`;
}

export interface ThrashDetectionResult {
  hasThrashed: boolean;
  thrashType: ThrashType | null;
  reason: string;
  details: Record<string, unknown>;
}

export interface ThrashDetectorOptions {
  repetitionThreshold?: number;
  oscillationThreshold?: number;
  maxConsecutiveErrors?: number;
  windowSize?: number;
}

/**
 * High-performance sliding-window detector for agent execution loops and stalls.
 */
export class ThrashDetector {
  readonly repetitionThreshold: number;
  readonly oscillationThreshold: number;
  readonly maxConsecutiveErrors: number;
  readonly windowSize: number;
  readonly history: ActionRecord[] = [];

  constructor(options: ThrashDetectorOptions = {}) {
    this.repetitionThreshold = Math.max(2, options.repetitionThreshold ?? 3);
    this.oscillationThreshold = Math.max(2, options.oscillationThreshold ?? 2);
    this.maxConsecutiveErrors = Math.max(2, options.maxConsecutiveErrors ?? 3);
    this.windowSize = Math.max(2, options.windowSize ?? 12);
  }

  recordAction(action: ActionRecord): void {
    this.history.push(action);
    if (this.history.length > this.windowSize) {
      this.history.shift();
    }
  }

  detectThrash(): ThrashDetectionResult {
    if (this.history.length < 2) {
      return { hasThrashed: false, thrashType: null, reason: "", details: {} };
    }

    const errorCheck = this.checkErrorVortex();
    if (errorCheck.hasThrashed) return errorCheck;

    const repCheck = this.checkExactRepetition();
    if (repCheck.hasThrashed) return repCheck;

    const oscCheck = this.checkCycleOscillation();
    if (oscCheck.hasThrashed) return oscCheck;

    const stagCheck = this.checkResultStagnation();
    if (stagCheck.hasThrashed) return stagCheck;

    return { hasThrashed: false, thrashType: null, reason: "", details: {} };
  }

  private checkExactRepetition(): ThrashDetectionResult {
    const n = this.history.length;
    const latest = this.history[n - 1];
    let repeatCount = 1;

    for (let i = n - 2; i >= 0; i--) {
      if (this.history[i].actionHash === latest.actionHash) {
        repeatCount++;
      } else {
        break;
      }
    }

    if (repeatCount >= this.repetitionThreshold) {
      return {
        hasThrashed: true,
        thrashType: ThrashType.EXACT_REPETITION,
        reason: `Agent executed tool '${latest.toolName}' with identical arguments ${repeatCount} times in a row.`,
        details: {
          repeatCount,
          toolName: latest.toolName,
          actionHash: latest.actionHash,
        },
      };
    }

    return { hasThrashed: false, thrashType: null, reason: "", details: {} };
  }

  private checkCycleOscillation(): ThrashDetectionResult {
    const hashes = this.history.map((rec) => rec.actionHash);
    const n = hashes.length;

    for (const period of [2, 3, 4]) {
      const requiredLen = period * this.oscillationThreshold;
      if (n < requiredLen) continue;

      const cycleCandidate = hashes.slice(n - period);
      let matchesCycle = true;

      for (let offset = period; offset < requiredLen; offset += period) {
        const start = n - offset - period;
        const segment = hashes.slice(start, start + period);
        for (let k = 0; k < period; k++) {
          if (segment[k] !== cycleCandidate[k]) {
            matchesCycle = false;
            break;
          }
        }
        if (!matchesCycle) break;
      }

      if (matchesCycle) {
        const toolsInCycle = this.history.slice(n - period).map((r) => r.toolName);
        const thrashType = period === 2 ? ThrashType.SEMANTIC_OSCILLATION : ThrashType.CYCLIC_WANDERING;
        const cycleStr = toolsInCycle.join(" -> ");
        return {
          hasThrashed: true,
          thrashType,
          reason: `Agent is stuck in an oscillating loop of period ${period}: [${cycleStr}] repeated ${this.oscillationThreshold} times.`,
          details: {
            period,
            cycleTools: toolsInCycle,
            repetitions: this.oscillationThreshold,
          },
        };
      }
    }

    return { hasThrashed: false, thrashType: null, reason: "", details: {} };
  }

  private checkErrorVortex(): ThrashDetectionResult {
    const n = this.history.length;
    const latestError = this.history[n - 1].error;
    if (!latestError) {
      return { hasThrashed: false, thrashType: null, reason: "", details: {} };
    }

    const latestSig = normalizeErrorSignature(latestError);
    let consecutiveErrors = 1;

    for (let i = n - 2; i >= 0; i--) {
      const err = this.history[i].error;
      if (err && normalizeErrorSignature(err) === latestSig) {
        consecutiveErrors++;
      } else {
        break;
      }
    }

    if (consecutiveErrors >= this.maxConsecutiveErrors) {
      const tool = this.history[n - 1].toolName;
      return {
        hasThrashed: true,
        thrashType: ThrashType.ERROR_VORTEX,
        reason: `Agent trapped in error vortex: tool '${tool}' failed ${consecutiveErrors} consecutive times with error: '${latestSig}'.`,
        details: {
          consecutiveErrors,
          errorSignature: latestSig,
          tool,
        },
      };
    }

    return { hasThrashed: false, thrashType: null, reason: "", details: {} };
  }

  private checkResultStagnation(): ThrashDetectionResult {
    const n = this.history.length;
    if (n < 3) {
      return { hasThrashed: false, thrashType: null, reason: "", details: {} };
    }

    const last3 = this.history.slice(n - 3);
    const strs = last3
      .filter((r) => r.result !== null && r.result !== undefined)
      .map((r) => String(r.result).slice(0, 200));

    if (strs.length === 3 && strs[0] === strs[1] && strs[1] === strs[2] && strs[0].length > 10) {
      return {
        hasThrashed: true,
        thrashType: ThrashType.STAGNANT_PROGRESS,
        reason: "Agent progress is stagnant: consecutive actions produced identical output with zero state delta.",
        details: { stagnantSteps: 3 },
      };
    }

    return { hasThrashed: false, thrashType: null, reason: "", details: {} };
  }
}
