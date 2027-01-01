/** RFC 6750 section 2.1. A single credential with one or more SP separators.
 * A browser session is never an implicit alternative to a malformed header. */
export function readBearer(request: Pick<Request, "headers">): string | null {
  const header = request.headers.get("authorization");
  return header?.match(/^Bearer +([a-zA-Z0-9._~+/-]+=*)$/i)?.[1] ?? null;
}
