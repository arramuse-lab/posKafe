import { z, ZodTypeAny } from "zod";
import { unprocessable } from "./errors.js";

export function parseBody<S extends ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw unprocessable(
      "Data permintaan tidak valid",
      "VALIDATION_ERROR",
      parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message
      }))
    );
  }
  return parsed.data;
}
