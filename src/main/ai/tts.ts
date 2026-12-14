import OpenAI from 'openai';
import { recordAiCall } from './audit';
import { AiTask, LLMProviderType } from '@shared/types';

export const MAX_TTS_CHARS = 4_000;

export interface TtsAudio {
  audioBase64: string;
  mime: string;
}

/**
 * Sanctioned non-chat model endpoint (the STT precedent): synthesis for
 * the `tts` task, audited like every gateway call. Two flavors:
 * OpenAI-compatible `/audio/speech` (default) and native Gemini
 * `generateContent` (responseModalities AUDIO) for
 * `LLMProviderType.GOOGLE` providers. The Gemini response container is
 * authoritative: a complete WAV (RIFF header, trailing chunks and all)
 * plays as returned, while headerless `audio/L16` PCM is wrapped at the
 * declared rate. Returns base64 audio for renderer-side playback.
 */
export async function synthesizeSpeech(params: {
  apiKey: string;
  apiBase: string;
  model: string;
  text: string;
  /** Optional voice override; when omitted each flavor uses its own default. */
  voice?: string;
  /** Optional speed override; when omitted the provider default applies. */
  speed?: number;
  providerType?: LLMProviderType;
  providerId?: string;
  audit?: boolean;
  /** Cancellation (audioOps seam): aborts the provider request. */
  signal?: AbortSignal;
  /** Provider-configured request budget (ms) — honors the provider row's
   * `timeout` so slow local servers fail bounded instead of hanging on
   * undici's default headers timeout. */
  timeout?: number;
}): Promise<TtsAudio> {
  const text = params.text.slice(0, MAX_TTS_CHARS);
  const startedAt = Date.now();
  try {
    const audio =
      params.providerType === LLMProviderType.GOOGLE
        ? await synthesizeGemini({ ...params, text })
        : await synthesizeOpenAI({ ...params, text });
    if (params.audit !== false) {
      void recordAiCall({
        task: AiTask.TTS,
        providerId: params.providerId,
        model: params.model,
        durationMs: Date.now() - startedAt,
        outcome: 'ok',
      }).catch(() => undefined);
    }
    return audio;
  } catch (error) {
    if (params.audit !== false) {
      void recordAiCall({
        task: AiTask.TTS,
        providerId: params.providerId,
        model: params.model,
        durationMs: Date.now() - startedAt,
        outcome: 'error',
        error: (error as Error).message?.slice(0, 300),
      }).catch(() => undefined);
    }
    throw error;
  }
}

async function synthesizeOpenAI(params: {
  apiKey: string;
  apiBase: string;
  model: string;
  text: string;
  voice?: string;
  speed?: number;
  providerType?: LLMProviderType;
  signal?: AbortSignal;
  timeout?: number;
}): Promise<TtsAudio> {
  const openai = new OpenAI({
    apiKey: params.apiKey || 'local-server',
    baseURL: params.apiBase,
    // The provider's own budget — a cold local TTS server (model load) can
    // exceed undici's default headers timeout, which surfaced as a raw
    // UND_ERR_HEADERS_TIMEOUT instead of a bounded, readable failure.
    ...(params.timeout ? { timeout: params.timeout } : {}),
  });
  const response = await openai.audio.speech.create(
    {
      model: params.model,
      // Per-flavor default voices (the Gemini Kore precedent): ollama's
      // /v1/audio/speech validates Piper-style voices (female, male,
      // female-<language>) and 400s on OpenAI names like alloy.
      voice: (params.voice as 'alloy') || (params.providerType === LLMProviderType.OLLAMA ? 'female' : 'alloy'),
      input: params.text,
      ...(params.speed !== undefined ? { speed: Math.min(4, Math.max(0.25, params.speed)) } : {}),
      // WAV is the one format every /audio/speech server accepts: OpenAI
      // cloud, ollama (mp3 rejected with a 400) and kokoro-class local
      // gateways. Renderer playback is proven by the Gemini flavor.
      response_format: 'wav',
    },
    ...(params.signal ? [{ signal: params.signal }] : [])
  );
  const buffer = await readBoundedBody(response, MAX_TTS_AUDIO_BYTES);
  return { audioBase64: buffer.toString('base64'), mime: 'audio/wav' };
}

const GEMINI_DEFAULT_BASE = 'https://generativelanguage.googleapis.com/v1beta';

/** Gemini's own default when no voice override is given. */
const GEMINI_DEFAULT_VOICE = 'Kore';

const GEMINI_DEFAULT_RATE = 24_000;
const GEMINI_MIN_RATE = 8_000;
const GEMINI_MAX_RATE = 96_000;
/** Base64 body ceiling: ~48 MB decoded, far above one 4000-char utterance. */
const MAX_GEMINI_RESPONSE_BYTES = 64 * 1024 * 1024;
/** The OpenAI-compatible flavour is user-configurable (local/LAN servers too). */
const MAX_TTS_AUDIO_BYTES = 32 * 1024 * 1024;

async function synthesizeGemini(params: {
  apiKey: string;
  apiBase: string;
  model: string;
  text: string;
  voice?: string;
  signal?: AbortSignal;
  timeout?: number;
}): Promise<TtsAudio> {
  const base = (params.apiBase || GEMINI_DEFAULT_BASE).replace(/\/$/, '').replace(/\/openai$/, '');
  const voiceName = params.voice || GEMINI_DEFAULT_VOICE;
  // Compose the cancel signal with the provider budget so both bounds apply.
  const timeoutSignal = params.timeout ? AbortSignal.timeout(params.timeout) : undefined;
  const signal =
    params.signal && timeoutSignal
      ? AbortSignal.any([params.signal, timeoutSignal])
      : (params.signal ?? timeoutSignal);
  const response = await fetch(`${base}/models/${encodeURIComponent(params.model)}:generateContent`, {
    method: 'POST',
    ...(signal ? { signal } : {}),
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': params.apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: params.text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
      },
    }),
  });
  if (!response.ok) {
    throw await geminiApiError(response);
  }
  const payload = (await readProviderJson(response, MAX_GEMINI_RESPONSE_BYTES)) as {
    candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[];
  };
  const inline = payload.candidates?.[0]?.content?.parts?.find((part) => part.inlineData)?.inlineData;
  if (!inline?.data) {
    throw new Error('Gemini returned no audio for this request');
  }
  // The response container decides playback: unary Gemini requests may return
  // a complete WAV (RIFF header plus a trailing metadata chunk) where older
  // preview models return headerless audio/L16 PCM. Wrapping a WAV again turns
  // its header and trailing chunk into noise, so magic wins over the declared
  // mime; a mime that claims WAV without the header is treated as bare PCM.
  if (hasRiffMagic(Buffer.from(inline.data.slice(0, 32), 'base64'))) {
    return { audioBase64: inline.data, mime: 'audio/wav' };
  }
  const mimeType = inline.mimeType ?? '';
  if (mimeType && !/^audio\/(l16|pcm|wav|wave|x-wav|vnd\.wave)(;|$)/i.test(mimeType)) {
    throw new Error(`unsupported audio format: ${mimeType.slice(0, 60)}`);
  }
  const rate = clampSampleRate(Number(/rate=(\d+)/.exec(mimeType)?.[1]));
  return { audioBase64: pcmToWav(Buffer.from(inline.data, 'base64'), rate).toString('base64'), mime: 'audio/wav' };
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(response.headers?.get?.('content-length') ?? null);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error('speech response too large');
  }
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw new Error('speech response too large');
    }
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error('speech response too large');
    }
    chunks.push(value);
  }
  reader.releaseLock();
  return Buffer.concat(chunks);
}

async function readProviderJson(response: Response, maxBytes: number): Promise<unknown> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error('Gemini response too large');
  }
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error('Gemini response too large');
    }
    return JSON.parse(text) as unknown;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error('Gemini response too large');
    }
    chunks.push(value);
  }
  reader.releaseLock();
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

function hasRiffMagic(audio: Buffer): boolean {
  return audio.length >= 12 && audio.toString('latin1', 0, 4) === 'RIFF' && audio.toString('latin1', 8, 12) === 'WAVE';
}

function clampSampleRate(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) {
    return GEMINI_DEFAULT_RATE;
  }
  return Math.min(GEMINI_MAX_RATE, Math.max(GEMINI_MIN_RATE, Math.round(rate)));
}

async function geminiApiError(response: Response): Promise<Error> {
  const body = await response.text().catch(() => '');
  let message = body.slice(0, 200) || `HTTP ${response.status}`;
  try {
    message = (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? message;
  } catch {
    // keep raw text
  }
  const error = new Error(message.slice(0, 200)) as Error & { status?: number };
  error.status = response.status;
  return error;
}

function pcmToWav(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/**
 * Short, renderer-displayable failure text (the raw OpenAI SDK message
 * is "404 status code (no body)" — useless in a notice banner). The
 * full error stays in the main-process log and the AiCall audit row.
 */
export function compactTtsError(error: unknown): string {
  const status = (error as { status?: number } | null)?.status;
  const name = (error as { name?: string } | null)?.name;
  if (status === undefined && (name === 'APIConnectionTimeoutError' || /timed out|HeadersTimeout/i.test((error as Error | null)?.message ?? ''))) {
    return 'no response from the server (timed out)';
  }
  if (typeof status === 'number' && Number.isFinite(status)) {
    if (status === 404) {
      return 'model or endpoint not found (HTTP 404)';
    }
    if (status === 401 || status === 403) {
      return `access denied (HTTP ${status})`;
    }
    if (status === 429) {
      return 'rate limited (HTTP 429)';
    }
    // A 400 names the rejected param and what the server wants (e.g.
    // "voice "alloy" is not supported; use female or male…") — far more
    // actionable than "HTTP 400".
    if (status === 400) {
      const message = (error as Error | null)?.message;
      if (message) {
        return message.replace(/^\d+(\s+status code[^:]*:)?\s*/, '').slice(0, 160) || 'HTTP 400';
      }
      return 'HTTP 400';
    }
    return `HTTP ${status}`;
  }
  const message = typeof error === 'string' ? error : (error as Error | null)?.message;
  return message ? message.slice(0, 120) : 'unknown error';
}
