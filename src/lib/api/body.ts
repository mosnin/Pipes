import { HttpError } from "./errors";

/** Count real bytes as they arrive, including transfers without Content-Length. */
export async function boundedJson(request: Pick<Request,"headers"|"body">, maximum = 262_144): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > maximum) throw new HttpError(413, "too_large", "This request is too large.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "invalid_json", "Send a JSON object.");
  let bytes = 0;
  let text = "";
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > maximum) {
        await reader.cancel();
        throw new HttpError(413, "too_large", "This request is too large.");
      }
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "invalid_json", "Send a complete JSON object.");
  } finally {
    reader.releaseLock();
  }
}
