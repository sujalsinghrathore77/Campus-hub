export type ErrorCode =
  | "VALIDATION"
  | "PERMISSION"
  | "CONFLICT"
  | "NOT_FOUND"
  | "STORAGE_READ"
  | "STORAGE_WRITE"
  | "STORAGE_CORRUPT"
  | "UNEXPECTED";
export type ErrorContext = { feature: string; operation: string };
/** Context must contain identifiers of code paths only, never user input. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly context: ErrorContext,
  ) {
    super(message);
    this.name = "AppError";
  }
}
export function diagnose(error: AppError) {
  if (import.meta.env.DEV && import.meta.env.MODE !== "test")
    console.error(
      `[CampusEvent] ${error.context.feature}/${error.context.operation}: ${error.code}`,
    );
}
export function appError(
  code: ErrorCode,
  message: string,
  feature: string,
  operation: string,
) {
  const error = new AppError(code, message, { feature, operation });
  diagnose(error);
  return error;
}
export function unexpectedError(feature: string, operation: string) {
  return appError(
    "UNEXPECTED",
    "Something went wrong. Retry without resetting your saved data.",
    feature,
    operation,
  );
}
