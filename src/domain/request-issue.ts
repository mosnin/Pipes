/**
 * An intentional, user-facing validation message. Construct only at the point of
 * rejection. Never wrap a caught exception, provider response or document in it.
 */
export class RequestIssue extends Error {
  constructor(message: string, readonly status?: 400 | 403 | 404 | 409 | 422 | 503) {
    super(message);
  }
}
