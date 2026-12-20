import { describe, expect, it } from 'vitest';
import { extractReceipt, geminiModelsToTry } from '../src/ai/extract';

const f = <T>(value: T | null, confidence = 0.95) => ({ value, confidence });
const receipt = {
  documentType: 'receipt', merchant: f('ZUS Coffee KLCC'), merchantAddress: f(null, 0), merchantTaxId: f(null, 0), date: f('15-10-2026'), time: f(null, 0),
  receiptNumber: f('ZK-0042'), currency: f('RM'), subtotal: f(22.4), discount: f(null, 0), tax: f(1.34), serviceCharge: f(null, 0), rounding: f(0.01), total: f(23.75), paymentMethod: f('TNG eWallet'),
  lineItems: [],
};
const ok = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(receipt) }] } }] }), { status: 200 });
const opts = { geminiApiKey: 'k', visionFallback: false, today: '2026-12-20', defaultCurrency: 'MYR' };

describe('Gemini model fallback', () => {
  it('tries the configured model first, then the latest aliases', () => {
    expect(geminiModelsToTry('gemini-2.5-flash')).toEqual(['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-flash-lite-latest']);
    expect(geminiModelsToTry('gemini-flash-latest')).toEqual(['gemini-flash-latest', 'gemini-flash-lite-latest']);
  });

  it('falls back when the configured model has been retired (404)', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      return url.includes('gemini-2.5-flash') ? new Response('{"error":{"code":404,"message":"models/gemini-2.5-flash is not found"}}', { status: 404 }) : ok();
    }) as unknown as typeof fetch;
    const r = await extractReceipt(Buffer.from('img'), 'image/jpeg', { ...opts, geminiModel: 'gemini-2.5-flash', fetchImpl });
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain('gemini-flash-latest');
    expect(r.model).toBe('gemini-flash-latest');
    expect(r.total.value).toBe(2375);
  });

  it('does not try other models for errors unrelated to the model (bad key, quota)', async () => {
    let n = 0;
    const fetchImpl = (async () => {
      n++;
      return new Response('{"error":{"message":"API key not valid"}}', { status: 400 });
    }) as unknown as typeof fetch;
    await expect(extractReceipt(Buffer.from('img'), 'image/jpeg', { ...opts, geminiModel: 'gemini-2.5-flash', fetchImpl })).rejects.toThrow(/400/);
    expect(n).toBe(1);
  });
});
