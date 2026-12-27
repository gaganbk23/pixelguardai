import type { ErrorCode } from '../../types';
export const configured = () => Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN);
export class ProviderError extends Error {
  // Set when Cloudflare rejects a request. `safeMessage` is the message without provider text;
  // `detail` is redacted provider text for server logs and test scripts.
  status?: number;
  safeMessage?: string;
  detail?: string;
  providerCodes?: number[];
  requestId?: string;
  ray?: string;
  code?: ErrorCode;
  timedOut?: boolean;
  network?: boolean;
}
const TRANSIENT = [408, 429, 500, 502, 503, 504];
// True when the model never gave an answer: too slow, unreachable or overloaded. A reply that could not be used is not this.
export const unavailable = (e: unknown) => e instanceof ProviderError && (!!e.timedOut || !!e.network || TRANSIENT.includes(e.status!));
// Reads a failed response once: a short redacted explanation, Cloudflare's codes and request IDs.
async function explain(res: Response) {
  let text = await res.text().catch(() => '');
  let providerCodes: number[] = [];
  try {
    const j = JSON.parse(text);
    const errors = [j.errors, j.error].flat().filter(Boolean);
    providerCodes = errors.map((e: any) => Number(e.code)).filter(Number.isInteger);
    const found = errors.map((e: any) => typeof e === 'string' ? e : [e.code, e.message].filter(Boolean).join(': '));
    text = found.filter(Boolean).join('; ') || String(j.message ?? text);
  } catch {}
  for (const secret of [process.env.CLOUDFLARE_API_TOKEN, process.env.CLOUDFLARE_ACCOUNT_ID]) if (secret) text = text.replaceAll(secret, '[redacted]');
  // Data URIs are removed at any length, so a shortened echo of the image is not logged either.
  const detail = text.replace(/Bearer\s+[^\s"']+/gi, 'Bearer [redacted]').replace(/(base64,)[A-Za-z0-9+/=\\]+/gi, '$1[data removed]').replace(/[A-Za-z0-9+/=]{200,}/g, '[data removed]').slice(0, 1200) || '(empty response)';
  // Some Cloudflare messages end with the request ID in brackets.
  const requestId = res.headers.get('cf-ai-req-id') ?? detail.match(/\(([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\)/i)?.[1];
  return { detail, providerCodes, requestId, ray: res.headers.get('cf-ray') ?? undefined };
}
const timedOut = (phase: string) => Object.assign(new ProviderError(`${phase}: the request timed out.`), { timedOut: true });
// A retry pause that ends early when the caller's deadline passes.
const pause = (ms: number, signal?: AbortSignal) => new Promise<void>(resolve => {
  if (signal?.aborted) return resolve();
  const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
  const timer = setTimeout(done, ms);
  signal?.addEventListener('abort', done);
});
// Rejects as soon as the signal aborts, even if the work itself ignores it.
const untilAborted = <T>(work: Promise<T>, signal: AbortSignal) => new Promise<T>((resolve, reject) => {
  const stop = () => reject(signal.reason);
  if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
  work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
});
// Shared transport only. Retries are opt-in, so image calls are never silently repeated.
// `signal` carries the caller's remaining time; 90 s is the ceiling for requests without a deadline.
export async function call(phase: string, path: string, body: FormData | object, retries = 0, signal?: AbortSignal): Promise<any> {
  if (!configured()) throw new ProviderError(`${phase}: provider not configured.`);
  const form = body instanceof FormData;
  for (let attempt = 0; ; attempt++) {
    const retry = async () => { await pause(1000 * 2 ** attempt, signal); if (signal?.aborted) throw timedOut(phase); };
    if (signal?.aborted) throw timedOut(phase);
    const limit = AbortSignal.timeout(90_000);
    const combined = signal ? AbortSignal.any([signal, limit]) : limit;
    let res: Response;
    try {
      res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/${path}`, {
        method: 'POST', signal: combined,
        headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, ...(form ? {} : { 'Content-Type': 'application/json' }) },
        body: form ? body : JSON.stringify(body),
      });
    } catch (e: any) {
      if (e?.name === 'TimeoutError' || combined.aborted) throw timedOut(phase);
      if (attempt < retries) { await retry(); continue; }
      console.error('[cloudflare]', phase, 'network', String(e?.cause?.code ?? e?.name));
      throw Object.assign(new ProviderError(`${phase}: the request failed (network error).`), { network: true });
    }
    if (!res.ok) {
      if (attempt < retries && TRANSIENT.includes(res.status) && !signal?.aborted) { await retry(); continue; }
      const why = res.status === 429 ? 'rate or daily limit reached (HTTP 429).'
        : res.status === 401 || res.status === 403 ? `authentication failed (HTTP ${res.status}). Check the account ID and API token.`
        : `provider returned HTTP ${res.status}.`;
      const info = await explain(res);
      // Provider text never goes into `message`. Image calls are logged by the image engine.
      if (!path.startsWith('run/')) console.error('[cloudflare]', phase, `HTTP ${res.status}`, info.detail, `request=${info.requestId ?? 'none'}`, `ray=${info.ray ?? 'none'}`);
      const message = `${phase}: ${why}`;
      throw Object.assign(new ProviderError(message), { status: res.status, safeMessage: message, ...info });
    }
    // The same limit covers reading the reply.
    const data: any = await untilAborted(res.json(), combined).catch((e: any) => {
      if (e?.name === 'TimeoutError' || combined.aborted) throw timedOut(phase);
      return null;
    });
    if (combined.aborted) throw timedOut(phase);
    if (!data) throw new ProviderError(`${phase}: invalid provider response.`);
    console.info('[usage]', phase, data.model ?? '', `HTTP ${res.status}`, JSON.stringify(data.usage ?? data.result?.usage ?? 'not reported'));
    return data;
  }
}
export async function chatJson(phase: string, model: string, messages: object[], extra: object = {}, retries = 0, signal?: AbortSignal): Promise<any> {
  const data = await call(phase, 'v1/chat/completions', {
    model,
    messages,
    max_tokens: 4096,
    temperature: 0.1,
    response_format: { type: 'json_object' },
    ...extra,
  }, retries, signal);
  const raw = data.choices?.[0]?.message?.content;
  if (raw && typeof raw === 'object') return raw;
  const text = String(raw ?? '').replace(/```json\s*/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(text);
  } catch {
    try {
      return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    } catch {
      console.error(`[${phase}] Invalid JSON raw output:`, text.slice(0, 500));
      throw new ProviderError(`${phase}: the model did not return valid JSON.`);
    }
  }
}