import { CircuitBreaker } from "./circuit.js";
import { CircuitBreakerOptions } from "./types.js";

export interface GovernedOptions extends CircuitBreakerOptions {
  breaker?: CircuitBreaker;
}

export type GovernedFunction<TArgs extends unknown[], TReturn> = ((
  ...args: TArgs
) => TReturn) & { breaker: CircuitBreaker };

/**
 * Wraps a sync or async agent runner with an automatically reset CircuitBreaker passed as final argument
 * (or accessible via `wrapped.breaker`).
 *
 * Supports both `governed(options)(fn)` and `governed(fn, options)`.
 */
export function governed<TArgs extends unknown[], TReturn>(
  fn: (breaker: CircuitBreaker, ...args: TArgs) => TReturn,
  options?: GovernedOptions,
): GovernedFunction<TArgs, TReturn>;
export function governed<TArgs extends unknown[], TReturn>(
  options?: GovernedOptions,
): (fn: (breaker: CircuitBreaker, ...args: TArgs) => TReturn) => GovernedFunction<TArgs, TReturn>;
export function governed<TArgs extends unknown[], TReturn>(
  fnOrOptions: ((breaker: CircuitBreaker, ...args: TArgs) => TReturn) | GovernedOptions = {},
  maybeOptions: GovernedOptions = {},
) {
  const wrap = (
    targetFn: (breaker: CircuitBreaker, ...args: TArgs) => TReturn,
    opts: GovernedOptions,
  ): GovernedFunction<TArgs, TReturn> => {
    const activeBreaker = opts.breaker ?? new CircuitBreaker(opts);
    const wrapped = function (this: unknown, ...args: TArgs): TReturn {
      activeBreaker.reset();
      return targetFn.call(this, activeBreaker, ...args);
    } as GovernedFunction<TArgs, TReturn>;
    wrapped.breaker = activeBreaker;
    return wrapped;
  };

  if (typeof fnOrOptions === "function") {
    return wrap(fnOrOptions, maybeOptions);
  }
  return (targetFn: (breaker: CircuitBreaker, ...args: TArgs) => TReturn) => wrap(targetFn, fnOrOptions);
}
