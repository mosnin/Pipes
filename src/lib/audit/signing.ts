import { createHash, createPrivateKey, createPublicKey } from "node:crypto";

/** Only the server reads this installation's dedicated Ed25519 key. Keep
 * deployment checks about key shape separate from the signing operation. */
export function auditSigner(encoded = process.env.FABRIC_AUDIT_SIGNING_KEY) {
  const pem = encoded?.replaceAll("\\n", "\n").trim();
  if (!pem || pem.length > 4096 || !pem.startsWith("-----BEGIN PRIVATE KEY-----") || !pem.endsWith("-----END PRIVATE KEY-----")) return null;
  try {
    const key = createPrivateKey(pem);
    if (key.asymmetricKeyType !== "ed25519") return null;
    const pub = createPublicKey(key);
    const kid = createHash("sha256").update(pub.export({ type: "spki", format: "der" })).digest("hex");
    return { key, kid, publicKey: pub.export({ type: "spki", format: "pem" }).toString() };
  } catch { return null; }
}
