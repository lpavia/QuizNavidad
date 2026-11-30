import { z } from "zod";
import { formatZodError } from "@quiz/shared";

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, "not_found", `${what} no encontrada`);

/** Valida `data` con `schema` o lanza un 400 con los errores legibles. */
export function parseOr400<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(400, "validation_error", "Datos inválidos", {
      issues: result.error.issues.map((i) => ({ path: i.path, message: i.message })),
      messages: formatZodError(result.error),
    });
  }
  return result.data;
}
