// Pure HTTP, half-duplex streaming, multipart/base64 framing, and WebSocket transport utilities.

export function normalizeEndpoint(endpoint = "") {
  const trimmed = endpoint.trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function fetchJson(url, options, { label = "", onHeaders } = {}) {
  const resp = await fetch(url, options);
  onHeaders?.(resp);
  if (!resp.ok) throw new Error(`${label ? `${label} ` : ""}HTTP ${resp.status}: ${await resp.text()}`);
  return resp.json();
}

export function postHalfDuplexJson({ url, headers, body, onBytes, onUploadComplete, onHeaders }) {
  return fetchJson(
    url,
    { method: "POST", headers, body: body.pipeThrough(meterStream({ onBytes, onComplete: onUploadComplete })), duplex: "half" },
    { onHeaders },
  );
}

const textDecoder = new TextDecoder();
const decodeWsJson = (data) => JSON.parse(typeof data === "string" ? data : textDecoder.decode(data));

// Generic WebSocket session driver handling handshake, JSON/binary framing, metering callbacks, and cleanup.
export async function runWebSocketSession({
  url, protocols, binaryType, audioStream, parseMessage = decodeWsJson,
  onOpen, onReady, onMessage, onChunk, onEnd, onCleanup, onState, onTx, onResult,
}) {
  onState?.("connecting");
  const ws = protocols ? new WebSocket(url, protocols) : new WebSocket(url);
  if (binaryType) ws.binaryType = binaryType;

  let markReady;
  const ready = new Promise((r) => (markReady = r));
  let settled = false;
  let ctx;

  const result = new Promise((resolve, reject) => {
    const finish = (text) => {
      if (settled) return;
      settled = true;
      onResult?.();
      resolve(text);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    ctx = { ws, sendJson: (payload) => ws.send(JSON.stringify(payload)), ready: () => markReady(), finish, fail };

    if (onOpen) ws.onopen = () => onOpen(ctx);
    ws.onmessage = (ev) => {
      try {
        onMessage(parseMessage ? parseMessage(ev.data) : ev.data, ctx);
      } catch (err) {
        fail(err);
      }
    };
    ws.onerror = () => fail("WebSocket error");
    ws.onclose = (e) => fail(`WebSocket closed before result (${e.code}${e.reason ? " " + e.reason : ""})`);
  });
  result.catch(() => {}); // avoid unhandled-rejection noise; awaited below

  try {
    await Promise.race([ready, result]);
    if (settled) return await result;
    onReady?.(ctx);

    onState?.("streaming");
    let sent = 0;
    for await (const chunk of audioStream) {
      if (settled || ws.readyState !== WebSocket.OPEN) break;
      if (!chunk.byteLength) continue;
      const tx = onChunk(chunk, ctx);
      if (tx) onTx?.(tx);
      sent += chunk.byteLength;
    }
    if (settled || ws.readyState !== WebSocket.OPEN) return await result;
    if (!sent) throw new Error("No audio recorded");

    const tail = onEnd(ctx);
    if (tail) onTx?.(tail);
    onState?.("committed, awaiting transcript");
    return await result;
  } finally {
    onCleanup?.();
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
  }
}

export function createMultipartRequest({ url, headers, fields, file, audioStream }) {
  const boundary = "----FormBoundary" + Math.random().toString(36).slice(2);
  return {
    url,
    headers: { ...headers, "Content-Type": `multipart/form-data; boundary=${boundary}` },
    body: buildMultipartStream({ boundary, fields, file, audioStream }),
  };
}

export function buildMultipartStream({ boundary, fields, file, audioStream }) {
  const CRLF = "\r\n";
  const encoder = new TextEncoder();
  const fieldParts = fields
    .map(
      ({ name, value, contentType }) =>
        `--${boundary}${CRLF}Content-Disposition: form-data; name="${name}"${CRLF}` +
        (contentType ? `Content-Type: ${contentType}${CRLF}` : "") +
        `${CRLF}${value}${CRLF}`,
    )
    .join("");
  const filePart =
    `--${boundary}${CRLF}Content-Disposition: form-data; name="${file.name}"; filename="${file.filename}"${CRLF}` +
    `Content-Type: ${file.contentType}${CRLF}${CRLF}`;

  return new ReadableStream({
    async start(ctrl) {
      ctrl.enqueue(encoder.encode(fieldParts + filePart));
      for await (const chunk of audioStream) ctrl.enqueue(chunk);
      ctrl.enqueue(encoder.encode(`${CRLF}--${boundary}--${CRLF}`));
      ctrl.close();
    },
  });
}

// Streams a binary payload as 3-byte-aligned inline base64 wrapped between preamble and epilogue strings.
export function buildBase64WrappedStream({ preamble, epilogue, audioStream }) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(ctrl) {
      ctrl.enqueue(encoder.encode(preamble));
      let carry = new Uint8Array(0);
      for await (const chunk of audioStream) {
        if (!chunk.byteLength) continue;
        let combined = chunk;
        if (carry.byteLength) {
          combined = new Uint8Array(carry.byteLength + chunk.byteLength);
          combined.set(carry);
          combined.set(chunk, carry.byteLength);
        }
        const aligned = combined.byteLength - (combined.byteLength % 3);
        if (aligned > 0) ctrl.enqueue(encoder.encode(bytesToBase64(combined.subarray(0, aligned))));
        carry = aligned < combined.byteLength ? combined.slice(aligned) : new Uint8Array(0);
      }
      if (carry.byteLength > 0) ctrl.enqueue(encoder.encode(bytesToBase64(carry)));
      ctrl.enqueue(encoder.encode(epilogue));
      ctrl.close();
    },
  });
}

export function meterStream({ onBytes, onComplete } = {}) {
  return new TransformStream({
    transform(chunk, ctrl) {
      onBytes?.(chunk.byteLength);
      ctrl.enqueue(chunk);
    },
    flush() {
      onComplete?.();
    },
  });
}

export function createPushStream() {
  let controller;
  const stream = new ReadableStream({ start: (ctrl) => (controller = ctrl) });
  return { stream, push: (chunk) => controller.enqueue(chunk), close: () => controller.close() };
}

export function streamFromChunks(chunks) {
  return new ReadableStream({
    start(ctrl) {
      chunks.forEach((chunk) => ctrl.enqueue(chunk));
      ctrl.close();
    },
  });
}
