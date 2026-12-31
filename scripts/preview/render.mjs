import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";

const chunks = "/_next/static/chunks/";
const media = "/_next/static/media/";
const theme = `(()=>{
  let value="dark";
  try {
    const preference=localStorage.getItem("theme");
    if(preference==="light" || (preference==="system" && matchMedia("(prefers-color-scheme: light)").matches))
      value="light";
  } catch {}
  document.documentElement.classList.add(value);
  document.documentElement.style.colorScheme=value;
})();`;

// Restrict the standalone document even on a static host without its own CSP.
// The only inline executable is the theme initializer. A stricter host policy
// still applies (for example, workers can fall back if it disallows WebAssembly).
const themeHash = createHash("sha256").update(theme).digest("base64");
const policy = [
  "default-src 'none'", "connect-src 'none'", "object-src 'none'", "frame-src 'none'",
  "base-uri 'none'", "form-action 'none'", "worker-src 'self'",
  "script-src 'self' 'sha256-" + themeHash + "' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'", "font-src 'self'", "img-src 'self' data:",
  "media-src 'self'"
].join("; ");

// Use the original entry order, then include the sheets reachable from lazy
// views. Traverse the production graph for CSS discovery only. No Next.js
// runtime, server component payload or unrelated route is copied to the site.
async function styles(doc, html, read) {
  const initial = Array.from(doc.querySelectorAll('head link[rel="stylesheet"]'), node => {
    const path = node.getAttribute("href");
    if (!/^\/_next\/static\/chunks\/[a-zA-Z0-9_.~-]+\.css$/.test(path)) throw Error("Unknown stylesheet.");
    return path.slice(chunks.length);
  });
  if (!initial.length) throw Error("No preview styles.");
  const queue = new Set(initial), sources = new Map();
  function discover(text) {
    for (const [, path] of text.matchAll(/\bstatic\/chunks\/([a-zA-Z0-9_.~-]+\.(?:m?js|css))\b/g)) queue.add(path);
  }
  discover(html);
  for (const name of queue) {
    const text = await read("static/chunks/" + name);
    if (name.endsWith(".css")) sources.set(name, text);
    discover(text);
  }
  const deferred = [...sources.keys()].filter(name => !initial.includes(name)).sort();
  const css = [...new Set([...initial, ...deferred])].map(name => sources.get(name)).join("\n")
    // This authenticated welcome screen uses an app route outside the sample.
    .replace(/\.welcome-brand-mark\{[^{}]*\/brand\/companyos-particles\.svg[^{}]*\}/g, "");
  const digest = createHash("sha256").update(css).digest("hex").slice(0, 24);
  const fonts = new Set();
  for (const [, url] of css.matchAll(/\burl\(\s*["']?([^"')\s]+)["']?\s*\)/g)) {
    if (/^data:(font|image)\//.test(url)) continue;
    if (!/^\.\.\/media\/[a-zA-Z0-9_.~-]+\.woff2?$/.test(url)) throw Error("Unbundled CSS asset.");
    fonts.add(url.slice("../media/".length));
  }
  return { css, sheet: digest + ".css", fonts };
}

export async function render({ entry, preload }, prefix = "", read = name => readFile(resolve(".next", name), "utf8")) {
  if (prefix && !/^\/[A-Za-z0-9_-]+$/.test(prefix)) throw Error("Use a single root-relative path segment for PREVIEW_PATH.");
  const html = await read("server/app/preview.html");
  const dom = new JSDOM(html);
  try {
    const doc = dom.window.document;
    const shell = doc.querySelector(".sample-shell");
    if (doc.querySelectorAll(".sample-shell").length !== 1 || !shell.textContent.includes("Electric drivetrain") ||
        !shell.textContent.includes("Sample workspace") || shell.querySelector("script,iframe,object,embed,link,base,meta"))
      throw Error("Missing or invalid sample workspace.");
    const { css, sheet, fonts } = await styles(doc, html, read);
    const head = doc.head;
    const elements = [...head.querySelectorAll('meta[charset], meta[name="viewport"], meta[name="theme-color"], title, meta[name="description"], link[as="font"][rel="preload"], link[rel="icon"]')];
    head.replaceChildren();
    const add = (tag, attributes) => {
      const node = doc.createElement(tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      head.append(node);
      return node;
    };
    add("meta", { charset: "utf-8" });
    add("meta", { "http-equiv": "Content-Security-Policy", content: policy });
    add("meta", { name: "robots", content: "noindex" });
    for (const node of elements) {
      if (node.hasAttribute("charset")) continue;
      if (node.localName === "link") {
        const url = node.getAttribute("href");
        if (node.rel === "icon" ? !/^\/icon\.svg\?[a-zA-Z0-9_.~-]+$/.test(url) :
          !url.startsWith(media) || !fonts.has(url.slice(media.length))) throw Error("Unknown static asset.");
        node.setAttribute("href", prefix + url);
      }
      head.append(node);
    }
    add("script", {}).textContent = theme;
    // Match recoverPreviewStyles in the live editor. An early load failure can
    // predate the listener, so the scan on first mount also needs this marker.
    add("link", { rel: "stylesheet", "data-precedence": "next", href: prefix + chunks + sheet });
    for (const file of preload) add("link", { rel: "modulepreload", href: prefix + chunks + file });
    add("script", { type: "module", src: prefix + chunks + entry });

    // Keep the real prerender visible but inert until the sample's first commit.
    // The editor takes ownership in one render and never hydrates stale buttons.
    const root = doc.createElement("div"), fallback = doc.createElement("div");
    root.id = "fabric1-preview";
    root.className = fallback.className = "contents";
    fallback.setAttribute("inert", "");
    fallback.append(shell);
    root.append(fallback);
    doc.body.replaceChildren(root);
    return { html: dom.serialize(), css, sheet, fonts };
  } finally {
    dom.window.close();
  }
}
