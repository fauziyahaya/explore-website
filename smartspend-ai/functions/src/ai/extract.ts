import {
  GEMINI_RECEIPT_RESPONSE_SCHEMA,
  normaliseAiReceipt,
  parseOcrText,
  RECEIPT_EXTRACTION_PROMPT,
  type ExtractedReceipt,
} from '@smartspend/core';
import { logger } from 'firebase-functions';
import { GoogleAuth } from 'google-auth-library';

export type Fetch = typeof fetch;

export interface ExtractOptions {
  geminiApiKey?: string;
  geminiModel: string;
  /** Enable Cloud Vision OCR fallback (uses the function's service account). */
  visionFallback: boolean;
  today: string;
  defaultCurrency: string;
  fetchImpl?: Fetch;
  visionToken?: () => Promise<string>;
}

export class ExtractionError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly status?: number) {
    super(message);
  }
}

const SUPPORTED = new Set(['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp', 'application/pdf']);

/**
 * Receipt extraction pipeline:
 *   1. Gemini multimodal structured extraction (JSON schema, temperature 0)
 *   2. Fallback: Cloud Vision OCR text -> deterministic parser
 * Either way, the output passes through core normalisation/validation, which
 * never fills in missing values.
 */
export async function extractReceipt(file: Buffer, mimeType: string, opts: ExtractOptions): Promise<ExtractedReceipt> {
  if (!SUPPORTED.has(mimeType)) throw new ExtractionError(`Unsupported file type ${mimeType}.`, false);
  if (file.length > 15 * 1024 * 1024) throw new ExtractionError('File is larger than 15 MB.', false);
  const f = opts.fetchImpl ?? fetch;
  let geminiError: ExtractionError | null = null;

  if (opts.geminiApiKey) {
    // Google retires model IDs regularly. If the configured model no longer exists,
    // fall back to the "latest" aliases, which always point at a current Flash model.
    for (const model of geminiModelsToTry(opts.geminiModel)) {
      try {
        const raw = await callGemini(file, mimeType, opts.geminiApiKey, model, f);
        return normaliseAiReceipt(raw, { model, today: opts.today, defaultCurrency: opts.defaultCurrency });
      } catch (e) {
        geminiError = e instanceof ExtractionError ? e : new ExtractionError(`AI reply could not be read (${model}): ${String((e as Error).message ?? e).slice(0, 200)}`, true);
        logger.warn('Gemini extraction failed', { model, error: String((e as Error).message ?? e).slice(0, 500) });
        if (!(e instanceof ExtractionError && isModelUnavailable(e))) break;
      }
    }
  }
  if (opts.visionFallback) {
    let text: string;
    try {
      text = await callVision(file, mimeType, f, opts.visionToken);
    } catch (e) {
      logger.warn('Vision OCR fallback failed', { error: String((e as Error).message ?? e).slice(0, 500) });
      // Report the AI's own reason first: it is the main reader, Vision is only the backup.
      if (geminiError instanceof ExtractionError) {
        throw new ExtractionError(`${geminiError.message} (Backup OCR also failed: ${(e as Error).message})`, geminiError.retryable, geminiError.status);
      }
      throw e;
    }
    if (!text.trim()) throw new ExtractionError('No text could be read from this image. Please retake the photo with better lighting.', false);
    const r = normaliseAiReceipt(parseOcrText(text), { model: 'cloud-vision+rules', today: opts.today, defaultCurrency: opts.defaultCurrency, rawText: text });
    if (geminiError) r.aiFallbackReason = geminiError.message;
    else if (!opts.geminiApiKey) r.aiFallbackReason = 'No AI key is configured on the server.';
    return r;
  }
  if (geminiError) throw geminiError;
  throw new ExtractionError('No AI extraction provider is configured (set GEMINI_API_KEY or enable Vision).', false);
}

/** Pull Google's human-readable message out of an error body. */
function geminiErrorText(body: string): string {
  try {
    const msg = (JSON.parse(body) as { error?: { message?: string } }).error?.message;
    if (msg) return msg.slice(0, 300);
  } catch {
    /* not JSON */
  }
  return body.slice(0, 300) || 'no details';
}

export const GEMINI_FALLBACK_MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest'];

export function geminiModelsToTry(configured: string): string[] {
  return [...new Set([configured, ...GEMINI_FALLBACK_MODELS].filter(Boolean))];
}

/** A retired or unknown model ID comes back as 404, or as 400 naming the model. */
function isModelUnavailable(e: ExtractionError): boolean {
  return e.status === 404 || (e.status === 400 && /model/i.test(e.message) && /not (found|supported)|deprecated|retired|unknown/i.test(e.message));
}

export async function callGemini(file: Buffer, mimeType: string, apiKey: string, model: string, f: Fetch): Promise<unknown> {
  return callGeminiParts([{ text: RECEIPT_EXTRACTION_PROMPT }, { inline_data: { mime_type: mimeType, data: file.toString('base64') } }], apiKey, model, f);
}

/** Send the receipt prompt plus content parts; returns the parsed JSON reply. Also used by scripts/check-gemini.ts. */
export async function callGeminiParts(parts: unknown[], apiKey: string, model: string, f: Fetch = fetch): Promise<unknown> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  let res: Response;
  try {
    res = await f(url, {
      method: 'POST',
      // A key pasted with a stray space or newline makes the header invalid, so trim it.
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: GEMINI_RECEIPT_RESPONSE_SCHEMA },
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (e) {
    throw new ExtractionError(`AI request could not be sent (${model}): ${(e as Error).message}`, true);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new ExtractionError(`AI request failed (${res.status}, ${model}): ${geminiErrorText(body)}`, res.status >= 500 || res.status === 429, res.status);
  }
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }>;
    promptFeedback?: { blockReason?: string };
  };
  const text = (json.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
  if (!text) {
    const why = json.promptFeedback?.blockReason ?? json.candidates?.[0]?.finishReason ?? 'no reason given';
    throw new ExtractionError(`AI returned no answer (${model}: ${why}).`, true);
  }
  try {
    // Some models wrap JSON in a ```json fence despite responseMimeType.
    return JSON.parse(text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, ''));
  } catch {
    throw new ExtractionError(`AI returned text that is not valid JSON (${model}): ${text.slice(0, 120)}`, true);
  }
}

let auth: GoogleAuth | null = null;
async function defaultVisionToken(): Promise<string> {
  auth ??= new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-vision'] });
  const client = await auth.getClient();
  const t = await client.getAccessToken();
  if (!t.token) throw new ExtractionError('Could not obtain a Vision API token.', true);
  return t.token;
}

export async function callVision(file: Buffer, mimeType: string, f: Fetch, token = defaultVisionToken): Promise<string> {
  const isPdf = mimeType === 'application/pdf';
  const url = `https://vision.googleapis.com/v1/${isPdf ? 'files' : 'images'}:annotate`;
  const request = isPdf
    ? { inputConfig: { content: file.toString('base64'), mimeType }, features: [{ type: 'DOCUMENT_TEXT_DETECTION' }], pages: [1, 2, 3, 4, 5] }
    : { image: { content: file.toString('base64') }, features: [{ type: 'DOCUMENT_TEXT_DETECTION' }], imageContext: { languageHints: ['en', 'ms'] } };
  const res = await f(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
    body: JSON.stringify({ requests: [request] }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new ExtractionError(`Vision OCR request failed (${res.status}): ${geminiErrorText(body)}`, res.status >= 500 || res.status === 429, res.status);
  }
  const json = (await res.json()) as {
    responses?: Array<{ fullTextAnnotation?: { text?: string }; responses?: Array<{ fullTextAnnotation?: { text?: string } }> }>;
  };
  const r = json.responses?.[0];
  if (isPdf) return (r?.responses ?? []).map((p) => p.fullTextAnnotation?.text ?? '').join('\n');
  return r?.fullTextAnnotation?.text ?? '';
}
