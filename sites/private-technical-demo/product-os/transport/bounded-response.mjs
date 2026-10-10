// Adapted from the authenticated legacy donor; see README.md for exact provenance.
export async function readBoundedResponseBytes(
  response,
  options,
) {
  const { maxBytes, minBytes = 0, errorMessage } = options;
  const declaredHeader = response.headers.get("content-length");
  const declared = declaredHeader === null ? null : Number(declaredHeader);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 ||
    !Number.isSafeInteger(minBytes) || minBytes < 0 || minBytes > maxBytes ||
    !response.body) {
    throw new Error(errorMessage);
  }
  if (declared !== null && (!/^\d+$/.test(declaredHeader) || !Number.isSafeInteger(declared) || declared < 0 ||
    declared > maxBytes)) {
    try {
      await response.body.cancel("response_too_large");
    } catch {
      // A locked or already-failed stream is still rejected below.
    }
    throw new Error(errorMessage);
  }

  let reader;
  try { reader = response.body.getReader(); } catch { throw new Error(errorMessage); }
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new Error(errorMessage);
      total += value.byteLength;
      if (!Number.isSafeInteger(total) || total > maxBytes) {
        await reader.cancel("response_too_large");
        throw new Error(errorMessage);
      }
      // Do not retain unlimited empty chunks, or mutable producer-owned views.
      if (value.byteLength > 0) chunks.push(new Uint8Array(value));
    }
  } catch {
    try { await reader.cancel("response_invalid"); } catch { /* Keep the public error stable. */ }
    throw new Error(errorMessage);
  } finally {
    reader.releaseLock();
  }

  const contentEncoding = response.headers.get("content-encoding")
    ?.trim().toLowerCase();
  const declaredDescribesStream = !contentEncoding || contentEncoding === "identity";
  if (total < minBytes ||
    (declaredDescribesStream && declared !== null && declared !== total)) {
    throw new Error(errorMessage);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readBoundedResponseText(
  response,
  options,
) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      await readBoundedResponseBytes(response, options),
    );
  } catch {
    throw new Error(options.errorMessage);
  }
}

