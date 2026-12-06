// Hardened JSON-over-HTTP client shared by the remote AI adapters
// (assessment and conversation). Everything received is untrusted:
// - one total deadline aborts the HTTP request itself (including the body);
// - redirects are refused, never followed;
// - only a 200 application/json response of at most maxBytes is read;
// - errors carry a code only, never the request, the body or the key.
// Callers validate the parsed body against their own strict schema.

export const MAX_RESPONSE_BYTES = 16 * 1024;

export class AiProviderError extends Error {
  constructor(code, details = {}) {
    super(`AI provider error: ${code}`);
    this.name = 'AiProviderError';
    this.code = code;
    Object.assign(this, details);
  }
}

export function errorForStatus(status) {
  if (status === 401 || status === 403) return 'AI_AUTH_FAILED';
  if (status === 429) return 'AI_RATE_LIMITED';
  if (status >= 500) return 'AI_UPSTREAM_ERROR';
  if (status >= 300 && status < 400) return 'AI_REDIRECT_REFUSED';
  return 'AI_BAD_STATUS';
}

const transportCode = (error) =>
  error?.name === 'TimeoutError' || error?.name === 'AbortError'
    ? 'AI_TIMEOUT'
    : 'AI_UNREACHABLE';

async function readLimitedJson(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new AiProviderError('AI_RESPONSE_TOO_LARGE');
  const reader = response.body?.getReader();
  if (!reader) throw new AiProviderError('AI_INVALID_OUTPUT');
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new AiProviderError('AI_RESPONSE_TOO_LARGE');
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AiProviderError('AI_INVALID_OUTPUT');
  }
}

export function createRemoteJsonClient({
  baseUrl,
  apiKey,
  timeoutMs = 19_500,
  maxBytes = MAX_RESPONSE_BYTES,
  fetchImpl = globalThis.fetch,
}) {
  const endpoint = (path) => new URL(path, baseUrl).toString();
  const headers = (extra = {}) => ({
    accept: 'application/json',
    ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    ...extra,
  });

  async function call(path, init) {
    try {
      return await fetchImpl(endpoint(path), {
        ...init,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new AiProviderError(transportCode(error));
    }
  }

  return {
    // POSTs a JSON body and returns the parsed (still untrusted) JSON answer.
    async postJson(path, body) {
      const response = await call(path, {
        method: 'POST',
        headers: headers({ 'content-type': 'application/json' }),
        body: JSON.stringify(body),
      });
      if (response.status !== 200) {
        await response.body?.cancel().catch(() => {});
        throw new AiProviderError(errorForStatus(response.status), {
          status: response.status,
        });
      }
      if (
        !/^application\/json\b/i.test(
          response.headers.get('content-type') ?? '',
        )
      )
        throw new AiProviderError('AI_INVALID_OUTPUT');
      try {
        return await readLimitedJson(response, maxBytes);
      } catch (error) {
        if (error instanceof AiProviderError) throw error;
        throw new AiProviderError(transportCode(error));
      }
    },

    // Reachability only (no citizen text involved).
    async health(path) {
      try {
        const response = await call(path, {
          method: 'GET',
          headers: headers(),
        });
        await response.body?.cancel().catch(() => {});
        return { reachable: response.status === 200, status: response.status };
      } catch (error) {
        return { reachable: false, code: error.code ?? 'AI_UNREACHABLE' };
      }
    },
  };
}
