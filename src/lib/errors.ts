// One error type for everything a caller can do wrong or be refused.
//
// The service functions throw AppError; the REST routes and the MCP tools both
// turn it into their own kind of response, so a refusal reads the same everywhere.

const STATUS = {
  VALIDATION: 400,
  CART_EMPTY: 400,
  CONFIRMATION_INVALID: 400,
  UNAUTHENTICATED: 401,
  BAD_CREDENTIALS: 401,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  RESTAURANT_CLOSED: 409,
  DIFFERENT_RESTAURANT: 409,
  CONFIRMATION_EXPIRED: 409,
  CONFIRMATION_USED: 409,
  CART_CHANGED: 409,
  RECONFIRMATION_REQUIRED: 409,
  OVER_PRICE_LIMIT: 409,
  CANNOT_CANCEL: 409,
  GROUP_CLOSED: 409,
  GROUP_FULL: 409,
  ALLERGEN_CONFLICT: 422,
  DIET_CONFLICT: 422,
  QUANTITY_LIMIT: 422,
  TOO_MANY_REQUESTS: 429,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof STATUS;

export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
    this.status = STATUS[code];
  }
}
