import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { render } from "./render.mjs";

const bundle = { entry: "main-sample.js", preload: ["library.js"] };
const source = {
  "server/app/preview.html": `<!doctype html><html lang="en" class="fonts"><head>
    <meta charset="utf-8"><title>Sample</title>
    <link rel="stylesheet" href="/_next/static/chunks/z.css">
    <link rel="stylesheet" href="/_next/static/chunks/a.css">
    <link rel="preload" href="/_next/static/media/title.woff2" as="font">
    <link rel="preload" href="/_next/static/chunks/next.js" as="script">
    <link rel="icon" href="/icon.svg?brand">
  </head><body class="font-sans"><div hidden>payload</div>
    <div class="sample-shell">Sample workspace • Electric drivetrain</div>
    <script>window.payload = "static/chunks/next.js";</script></body></html>`,
  "static/chunks/z.css": "@font-face{font-family:X;src:url(../media/title.woff2)}",
  "static/chunks/a.css": ".a{color:white}",
  "static/chunks/next.js": '"static/chunks/lazy.js"',
  "static/chunks/lazy.js": '"static/chunks/b.css"',
  "static/chunks/b.css": ".b{color:green}"
};
const fixture = (prefix, patch = {}) => render(bundle, prefix, name => {
  const text = patch[name] ?? source[name];
  assert.equal(typeof text, "string", "Missing fixture file " + name);
  return text;
});

for (const prefix of ["", "/Pipes"]) test("keeps only the sample at " + (prefix || "/"), async () => {
  const { html, sheet, css, fonts } = await fixture(prefix);
  const dom = new JSDOM(html);
  try {
    const doc = dom.window.document;
    const url = prefix + "/_next/static/chunks/";
    assert.equal(doc.documentElement.className, "fonts");
    assert.equal(doc.body.className, "font-sans");
    assert.equal(doc.querySelector("#fabric1-preview [inert] .sample-shell").textContent, "Sample workspace • Electric drivetrain");
    assert.doesNotMatch(html, /payload|next\.js|lazy\.js|TURBOPACK/);
    assert.deepEqual([...fonts], ["title.woff2"]);
    assert.equal(doc.querySelector("link[rel=icon]").getAttribute("href"), prefix + "/icon.svg?brand");
    assert.equal(doc.querySelector("link[as=font]").getAttribute("href"), prefix + "/_next/static/media/title.woff2");
    assert.equal(doc.querySelector("link[rel=modulepreload]").getAttribute("href"), url + "library.js");
    assert.equal(doc.querySelector("script[type=module]").getAttribute("src"), url + bundle.entry);
    assert.equal(css, ["z", "a", "b"].map(name => source["static/chunks/" + name + ".css"]).join("\n"));
    assert.equal(doc.querySelector('link[rel=stylesheet][data-precedence="next"]').getAttribute("href"), url + sheet);
    assert.match(sheet, /^[0-9a-f]{24}\.css$/);
    assert.equal(doc.scripts.length, 2);
    const digest = createHash("sha256").update(doc.scripts[0].textContent).digest("base64");
    const policy = doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
    assert.ok(policy.includes("script-src 'self' 'sha256-" + digest + "'"));
    assert.doesNotMatch(policy, /script-src[^;]*'unsafe-(?:inline|eval)'/);
    assert.match(policy, /connect-src 'none'/);
    assert.match(policy, /form-action 'none'/);
    assert.equal(doc.querySelector("meta[name=robots]").content, "noindex");
  } finally {
    dom.window.close();
  }
});

test("rejects unsafe mount paths, unexpected documents and external dependencies", async () => {
  for (const path of ["//example.org", "/a/b", "/..", "https://example.org", "/a?b"]) {
    await assert.rejects(fixture(path), /PREVIEW_PATH/);
  }
  const page = "server/app/preview.html";
  for (const invalid of ["", "<script>staff()</script>", "<iframe></iframe>"]) {
    await assert.rejects(fixture("", { [page]: source[page].replace("Sample workspace", invalid ? "Sample workspace" + invalid : "") }), /sample workspace/);
  }
  await assert.rejects(fixture("", { [page]: source[page].replace("title.woff2", "unknown.woff2") }), /static asset/);
  for (const uri of ["//example.org/x", "../../../private", "https://example.org/font.woff2"]) {
    await assert.rejects(fixture("", { "static/chunks/b.css": ".b{background:url(" + uri + ")}" }), /CSS asset/);
  }
});
