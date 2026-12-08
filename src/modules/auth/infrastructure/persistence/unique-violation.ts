const PG_UNIQUE_VIOLATION = '23505';

/**
 * The unique index a write tripped over, if it failed on one. Drizzle wraps
 * the driver error, so the SQLSTATE and constraint name live somewhere down
 * the `cause` chain.
 */
export function uniqueViolationConstraint(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const candidate = error as {
    code?: unknown;
    constraint?: unknown;
    cause?: unknown;
  };
  if (candidate.code === PG_UNIQUE_VIOLATION) {
    return typeof candidate.constraint === 'string'
      ? candidate.constraint
      : undefined;
  }
  return uniqueViolationConstraint(candidate.cause);
}
