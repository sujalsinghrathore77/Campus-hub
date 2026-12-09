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
  const backendCode = (error as { code?: string })?.code;
  if (
    [
      "08P01","08000","08003","08006","ECONNREFUSED",
      "ECONNRESET",
      "ETIMEDOUT",
      "57P01",
      "53300",
      "57014",
      "55P03",
      "40P01",
      "40001",
    ].includes(backendCode ?? "") || (error instanceof Error && /^(timeout exceeded when trying to connect|Connection terminated unexpectedly|Connection terminated due to connection timeout)/i.test(error.message))
  )
    error = new HttpError(
      503,
      "UNAVAILABLE",
      "The database is unavailable or busy. Retry with the same request key.",
    );
  const known = error instanceof HttpError ? error : null;
  const status = known ? known.status : 500,
    code = known ? known.code : "SERVER_ERROR";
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
          ? known.message
          : "The operation could not be completed. Your request was not reported as successful.",
        requestId,
        retryable:
          status >= 500 ||
          ["REVISION_CONFLICT", "SLOT_CONFLICT"].includes(code),
      },
    },
    {
      status,
      headers: { "Cache-Control": "no-store", "X-Request-ID": requestId, ...(status===503&&code==="UNAVAILABLE"?{"Retry-After":"1"}:{}) },
    },
  );
}
