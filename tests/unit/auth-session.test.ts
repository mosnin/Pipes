import { describe, expect, it } from "vitest";
import { safeReturnTo } from "@/lib/auth/session";

describe("safeReturnTo", () => {
  it("keeps same-origin relative paths", () => {
    expect(safeReturnTo("/systems/sys_1")).toBe("/systems/sys_1");
  });

  it("blocks open redirects", () => {
    expect(safeReturnTo("https://evil.example")).toBe("/dashboard");
    expect(safeReturnTo("//evil.example")).toBe("/dashboard");
    expect(safeReturnTo("/\\evil.example")).toBe("/dashboard");
    expect(safeReturnTo(null)).toBe("/dashboard");
  });

  it("blocks paths a URL parser turns into another host", () => {
    // Browsers and the WHATWG URL parser drop tab and newline and read a
    // backslash as a slash, so each of these lands on evil.example.
    for (const bad of ["/\t/evil.example", "/\n/evil.example", "/\r\n/evil.example", "/\t\\evil.example", "\\/evil.example", "/\t/\t/evil.example"]) {
      expect(safeReturnTo(bad)).toBe("/dashboard");
      expect(new URL(safeReturnTo(bad), "https://pipes.test").host).toBe("pipes.test");
    }
  });

  it("keeps the query and fragment of a same-origin path", () => {
    expect(safeReturnTo("/oauth/authorize?client_id=a&state=b#x")).toBe("/oauth/authorize?client_id=a&state=b#x");
  });
});
