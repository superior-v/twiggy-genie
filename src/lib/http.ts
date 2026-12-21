// Small helpers that keep the REST route files short.

import { unstable_rethrow } from "next/navigation";
import { z, ZodError } from "zod";

import { AppError } from "./errors";

/** Turn anything thrown into a JSON error response of the shape { error: { code, message } }. */
export function errorResponse(error: unknown): Response {
  if (error instanceof AppError) {
    return Response.json(
      { error: { code: error.code, message: error.message, ...error.details } },
      { status: error.status },
    );
  }
  if (error instanceof ZodError) {
    const problems = error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
    return Response.json(
      { error: { code: "VALIDATION", message: "Some fields are invalid.", problems } },
      { status: 400 },
    );
  }
  console.error(error); // unexpected: log it, tell the caller nothing internal
  return Response.json(
    { error: { code: "INTERNAL", message: "Something went wrong on our side." } },
    { status: 500 },
  );
}

/** Wrap a route handler so that thrown errors become JSON error responses. */
export function handle<Context>(
  handler: (request: Request, context: Context) => Promise<Response>,
) {
  return async (request: Request, context: Context): Promise<Response> => {
    try {
      return await handler(request, context);
    } catch (error) {
      // Next.js signals some things by throwing (for example "this route reads
      // request headers, so it cannot be prerendered"). Those are not our errors.
      unstable_rethrow(error);
      return errorResponse(error);
    }
  };
}

/** Read a JSON body and check it against a schema. */
export async function readJson<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<z.infer<Schema>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new AppError("VALIDATION", "The request body must be JSON.");
  }
  return schema.parse(body);
}
