export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export function assert(
  value: unknown,
  status: number,
  code: string,
  message: string,
): asserts value {
  if (!value) throw new HttpError(status, code, message);
}
export function safeFailure(
  error: unknown,
  requestId: string,
  operation = "request",
): Response {
  const known = error instanceof HttpError;
  const status = known ? error.status : 500,
    code = known ? error.code : "SERVER_ERROR";
  console.error(
    JSON.stringify({
      operation,
      requestId,
      code,
      status,
      errorType: error instanceof Error ? error.name : "unknown",
    }),
  );
  return Response.json(
    {
      error: {
        code,
        message: known
          ? error.message
          : "The operation could not be completed. Your request was not reported as successful.",
        requestId,
        retryable: status>=500 || ["REVISION_CONFLICT","SLOT_CONFLICT"].includes(code),
      },
    },
    {
      status,
      headers: { "Cache-Control": "no-store", "X-Request-ID": requestId },
    },
  );
}
