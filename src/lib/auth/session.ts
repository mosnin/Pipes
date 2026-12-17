/**
 * Only allow same-origin relative paths as post-login destinations (no open
 * redirects). The path must start with a single "/" and hold no backslash or
 * control character: browsers drop tab and newline and read "\" as "/", so
 * "/\t/evil.example" would otherwise leave the site. The result is also parsed
 * as a URL and must stay on the same origin.
 */
export function safeReturnTo(value: string | null | undefined, fallback = "/dashboard"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  const base = "https://return-to.invalid";
  try {
    if (new URL(value, base).origin !== base) return fallback;
  } catch {
    return fallback;
  }
  return value;
}
