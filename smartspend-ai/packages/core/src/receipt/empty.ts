import type { ExtractedReceipt } from '../types';

/** An extraction with every field empty — used for manual entry, offline capture and when AI reading is off. Never pre-filled. */
export function emptyExtraction(model = 'manual'): ExtractedReceipt {
  const e = { value: null, confidence: 0 };
  return {
    merchant: e, merchantAddress: e, merchantTaxId: e, date: e, time: e, receiptNumber: e, currency: e,
    subtotal: e, discount: e, tax: e, serviceCharge: e, rounding: e, total: e, paymentMethod: e,
    lineItems: [], documentType: 'unknown', checks: [], overallConfidence: 1, model,
  };
}

/** True when the user has an active (not revoked) consent to send receipts to the AI reader. */
export function hasAiConsent(consents: ReadonlyArray<{ purpose: string; revokedAt?: string | null }> | null | undefined): boolean {
  return (consents ?? []).some((c) => c.purpose === 'ai_processing' && !c.revokedAt);
}
