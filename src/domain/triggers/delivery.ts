import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

export function publicTarget(address: string) {
  if (!isIP(address) || address.includes("%")) return false;
  const ip = ipaddr.process(address);
  if (ip.range() !== "unicast") return false;
  // Accept global IPv6 unicast only. IPv4-mapped addresses were normalized by process().
  return ip.kind() !== "ipv6" || (ip.toByteArray()[0] & 0xe0) === 0x20;
}

const hostname = (url: URL) => url.hostname.replace(/^\[|\]$/g, "");

export function isSafeOutboundUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash) return false;
    if (process.env.NODE_ENV !== "production" && ["http:", "https:"].includes(url.protocol)) return true;
    if (url.protocol !== "https:") return false;
    const host = hostname(url).toLowerCase().replace(/\.$/, "");
    return isIP(host) ? publicTarget(host) : host.includes(".") && !/(^|\.)(localhost|local|internal)$/.test(host);
  } catch { return false; }
}

/** A fresh connection uses the exact address that was checked. Keep the original host for
 * TLS and HTTP. Never follow a redirect or forward signed events to another destination. */
export async function deliverSigned(value: string, headers: Record<string, string>, body: string) {
  if (!isSafeOutboundUrl(value)) return;
  const signal = AbortSignal.timeout(5000);
  if (process.env.NODE_ENV !== "production") {
    await fetch(value, { method: "POST", redirect: "error", headers, body, signal });
    return;
  }
  const url = new URL(value);
  const host = hostname(url);
  const targets = await lookup(host, { all: true });
  if (!targets.length || !targets.every((entry) => publicTarget(entry.address)) || signal.aborted) return;
  await new Promise<void>((resolve, reject) => {
    const req = request({
      hostname: targets[0].address, port: url.port || 443, path: url.pathname + url.search,
      method: "POST", headers: { ...headers, host: url.host }, servername: isIP(host) ? "" : host,
      signal, agent: false, rejectUnauthorized: true
    }, (response) => {
      response.destroy();
      resolve();
    });
    req.on("error", reject);
    req.end(body);
  });
}
