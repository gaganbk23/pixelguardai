// One deadline per "Generate image" click, shared by the browser and the server.
export const CLIENT_LIMIT_MS = 30_000;   // the longest a person waits for an image or an error
export const RENDER_MARGIN_MS = 300;     // the browser stops this early, so the message is on screen by 30 s
export const SERVER_LIMIT_MS = 27_000;   // the server always answers before the browser gives up
export const PROMPT_LIMIT_MS = 4_000;    // Gemma
export const IMAGE_LIMIT_MS = 20_000;    // FLUX
export const RESPOND_RESERVE_MS = 3_000; // decoding and sending the reply
export const TIMEOUT_MESSAGE = 'Image generation exceeded the 30-second limit. Please try again later.';

export class DeadlineError extends Error {
  constructor() { super(TIMEOUT_MESSAGE); this.name = 'DeadlineError'; }
}

// Runs a task under one timer. It rejects at the limit even if the task ignores the abort signal.
export async function withDeadline<T>(ms: number, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    // Reject first, so the deadline is reported rather than the abort it causes.
    timer = setTimeout(() => { reject(new DeadlineError()); controller.abort(); }, Math.max(0, ms));
  });
  try { return await Promise.race([task(controller.signal), expired]); }
  finally { clearTimeout(timer); }
}
