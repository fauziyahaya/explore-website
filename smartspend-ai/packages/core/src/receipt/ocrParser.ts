import { parseAmount } from '../money';
import type { AiReceipt } from './schema';

/**
 * Deterministic fallback parser for plain OCR text (Google Cloud Vision
 * TEXT_DETECTION output, or on-device text recognition). Produces the same
 * shape as the AI extractor so it runs through the same validation pipeline.
 * Confidence values are deliberately conservative.
 *
 * Handles both single-column till receipts and two-column invoices, where OCR
 * often returns the summary labels ("Sub Total", "Final Total") and their
 * amounts as separate lines.
 */

const AMOUNT = String.raw`-?(?:RM\s*)?\d{1,3}(?:,\d{3})*(?:\.\d{2})|-?(?:RM\s*)?\d+\.\d{2}`;
const AMOUNT_RE = new RegExp(`(${AMOUNT})\\s*[A-Z]?\\s*$`, 'i');
const AMOUNT_ONLY_RE = new RegExp(`^(?:RM\\s*)?(${AMOUNT})\\s*[A-Z]?$`, 'i');
/** "desc  qty  unit-price  [discount]  total" at the end of a line. */
const ITEM_ROW_RE = /^(.*?)\s*\b(\d{1,4}(?:\.\d{1,3})?)\s+(?:RM\s*)?(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})(?:\s+(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2}))?\s+(?:RM\s*)?(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})\s*[A-Z]?$/i;

type SummaryKey = 'subtotal' | 'discount' | 'tax' | 'serviceCharge' | 'rounding' | 'total';

const SUMMARY_PATTERNS: Array<[SummaryKey, RegExp]> = [
  ['subtotal', /\b(sub\s*-?\s*total|jumlah\s*kecil|total\s*before\s*tax|total\s*excl)/i],
  ['discount', /\b(discount|diskaun|potongan|disc\b|savings)/i],
  ['serviceCharge', /\b(service\s*charge|svc\s*chg|caj\s*perkhidmatan)/i],
  ['tax', /\b(sst|gst|service\s*tax|sales\s*tax|cukai|tax\b)/i],
  ['rounding', /\b(rounding|pembundaran|round\s*adj)/i],
  ['total', /\b(grand\s*total|total\s*amount|net\s*total|jumlah\s*besar|jumlah|total|amount\s*due|nett)\b/i],
];
/** A line that starts with "Total" (or Final/Grand/Net Total) is the total, even if it mentions SST, e.g. "Total (Inclusive of SST)". */
const TOTAL_FIRST_RE = /^(?:final|grand|net|nett)?\s*(?:total|jumlah)\b(?!\s*(?:tax|sst|gst|cukai|discount|savings|qty|quantity|items?|item\(s\))\b)/i;
/** How strongly a total line should win over an earlier one. */
function totalPriority(line: string): number {
  if (/\b(final|grand)\s*total|amount\s*due|jumlah\s*besar|\bnet\s*total|\bnett\b/i.test(line)) return 3;
  if (/total.*(incl|inclusive|termasuk)/i.test(line)) return 2;
  return 1;
}

const NON_ITEM = /\b(cash|tunai|change|baki|tendered|visa|master|card|kad|ewallet|tng|duitnow|qty|item\(s\)|no\.? of items|thank|terima kasih|tel|fax|gst\s*id|sst\s*no|reg\.?\s*no|invoice|receipt|resit|cashier|kaunter|counter|member|points|mileage|a\/c|account)\b/i;
/** Table header words: descriptions collected before these belong to the page header, not an item. */
const TABLE_HEADER = /\b(description|u\/\s*price|unit\s*price|uom|qty|quantity|item\s*code|tax\s*code)\b|^(rm\s*)+$|^code$/i;

const BUSINESS_WORDS = /\b(sdn\.?\s*bhd|bhd|berhad|enterprise|plt|trading|restoran|restaurant|kedai|store|stores|mart|supermarket|hypermarket|cafe|café|coffee|auto|motor|workshop|centre|center|pharmacy|farmacy|clinic|klinik|hotel|services?|industries|holdings)\b/i;
const NOT_MERCHANT = /\b(vehicle|chas+is|mileage|model|registration|reg\.?\s*no|tel|fax|email|e-mail|www\.|http|jalan|jln|lorong|taman|lot|no\.\s*\d|\d{5}|selangor|kuala lumpur|penang|johor|perak|sabah|sarawak|tax\s*invoice|receipt|resit|invoice|invois|cash\s*bill|tax\s*id|sst\s*id|gst\s*id)\b/i;

const f = <T>(value: T | null, confidence: number) => ({ value, confidence: value == null ? 0 : confidence });

function pickMerchant(lines: string[]): string | null {
  let best: { line: string; score: number } | null = null;
  lines.slice(0, 10).forEach((line, i) => {
    if (!/[A-Za-z]{3,}/.test(line) || NOT_MERCHANT.test(line) || /^[(\d]/.test(line)) return;
    let score = 5 - i * 0.3; // earlier lines are likelier
    if (BUSINESS_WORDS.test(line)) score += 4;
    // A single token mixing letters and digits is usually a code or a vehicle plate (e.g. WWL7009).
    if (/^[A-Z]*\d+[A-Z\d]*$/i.test(line.replace(/\s/g, '')) && !line.includes(' ')) score -= 6;
    if (line.split(' ').length === 1 && line.length < 4) score -= 3;
    if (!best || score > best.score) best = { line, score };
  });
  return best ? (best as { line: string }).line : null;
}

function pickReceiptNumber(lines: string[], text: string): string | null {
  const direct = text.match(/\b(?:receipt|resit|invoice|invois|inv|bill|doc|trans(?:action)?)[ \t]*(?:no\.?|#|number|num)[ \t]*[:.]?[ \t]*([A-Z0-9][A-Z0-9\-/]{3,})/i);
  if (direct) return direct[1]!;
  // Two-column layouts: "INVOICE" on one line, "No. : I-0031649" on another.
  if (/\b(invoice|invois|receipt|resit|bill)\b/i.test(text)) {
    for (const line of lines) {
      if (/\b(vehicle|chas+is|reg|registration|tel|phone|a\/c|account|acc|ic|member)\b/i.test(line)) continue;
      const m = line.match(/^(?:no\.?|#)\s*[:.]?\s*([A-Z0-9][A-Z0-9\-/]{3,})$/i);
      if (m && /\d/.test(m[1]!)) return m[1]!;
    }
  }
  return null;
}

export function parseOcrText(text: string): AiReceipt {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const merchantLine = pickMerchant(lines);
  const taxIdMatch = text.match(/\b(?:SST|GST|Service\s*Tax)\s*(?:ID|NO|REG(?:\.|ISTRATION)?)?\s*(?:No\.?)?\s*[:.]?\s*([A-Z0-9-]{8,})/i);
  const dateMatch = text.match(/\b(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|\d{4}-\d{2}-\d{2})\b/);
  const timeMatch = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*(AM|PM)?\b/i);

  const summary: Partial<Record<SummaryKey, number>> = {};
  let totalRank = 0;
  const pendingLabels: Array<{ key: SummaryKey; rank: number }> = [];
  const setSummary = (key: SummaryKey, value: number, rank: number) => {
    if (key === 'total') {
      if (summary.total == null || rank >= totalRank) {
        summary.total = value;
        totalRank = rank;
      }
    } else if (summary[key] == null) {
      summary[key] = key === 'discount' ? Math.abs(value) : value;
    }
  };

  const items: AiReceipt['lineItems'] = [];
  let reachedSummary = false;
  let descBuffer: string[] = [];

  const pushItem = (desc: string, total: number, quantity: number | null, unitPrice: number | null, discount: number | null) => {
    desc = desc.replace(/^\d{1,3}[.)]\s+/, '').replace(/^\d{6,}\s+/, '').trim(); // strip item numbers and barcodes
    const pkg = desc.match(/\b(\d+(?:\.\d+)?\s*(?:kg|g|gm|l|ltr|ml|pcs|s)|\d+\s*[x×]\s*\d+(?:\.\d+)?\s*(?:g|ml|l|kg))\b/i);
    items.push({
      description: f(desc, 0.6),
      brand: f(null, 0),
      productCategory: f(null, 0),
      quantity: f(quantity ?? 1, quantity ? 0.6 : 0.4),
      unit: f(null, 0),
      packageSize: f(pkg ? pkg[1]!.toUpperCase().replace(/\s/g, '') : null, 0.5),
      unitPrice: f(unitPrice ?? (quantity ? null : total), unitPrice ? 0.6 : 0.4),
      discount: f(discount, discount ? 0.5 : 0),
      total: f(total, 0.6),
    });
    descBuffer = [];
  };
  /** Description from the lines collected since the last item: from the last numbered line ("13. ...") if any, else the last line. */
  const bufferedDescription = (): string | null => {
    const withLetters = descBuffer.filter((l) => /[A-Za-z]{2,}/.test(l));
    if (!withLetters.length) return null;
    const lastNumbered = withLetters.map((l) => /^\d{1,3}[.)]\s/.test(l)).lastIndexOf(true);
    const part = lastNumbered >= 0 ? withLetters.slice(lastNumbered) : withLetters.slice(-1);
    return part.join(' ').slice(0, 200);
  };

  for (const line of lines) {
    // Ignore the base amount in "Service Tax @ 8% on 685.00"; the tax itself follows it.
    const amountText = line.replace(/\bon\s+(?:RM\s*)?[\d,]+\.\d{2}/i, '').replace(/@\s*\d+(?:\.\d+)?\s*%/, '');
    const am = AMOUNT_RE.exec(amountText);
    const amountOnly = AMOUNT_ONLY_RE.exec(line);

    // Column headings ("Item Description Qty U/Price Disc. Total") start the item table.
    if (!reachedSummary && TABLE_HEADER.test(line)) {
      descBuffer = [];
      continue;
    }
    // A bare amount answers the oldest summary label still waiting for its value.
    if (amountOnly && pendingLabels.length) {
      const label = pendingLabels.shift()!;
      const value = parseAmount(amountOnly[1]!);
      if (value != null) setSummary(label.key, value, label.rank);
      continue;
    }

    const key: SummaryKey | undefined = TOTAL_FIRST_RE.test(line) ? 'total' : SUMMARY_PATTERNS.find(([, re]) => re.test(line))?.[0];
    // "Service Tax ID No : B16-..." is the merchant's registration, not a tax amount.
    const isTaxId = key === 'tax' && /\b(id|no\.?|reg)\b\s*[:.]?\s*[A-Z]\d/i.test(line) && !am;
    if (key && !isTaxId && (am || reachedSummary || /total|rounding|tax\s*@|sst\s*@|\d+\s*%/i.test(line))) {
      if (key === 'total' || key === 'subtotal') reachedSummary = true;
      const rank = key === 'total' ? totalPriority(line) : 0;
      const value = am ? parseAmount(am[1]!) : null;
      if (value != null) setSummary(key, value, rank);
      else pendingLabels.push({ key, rank });
      continue;
    }
    if (reachedSummary) continue;

    if (!am || NON_ITEM.test(line)) {
      if (!am) descBuffer.push(line);
      continue;
    }

    // "desc qty unit-price [disc] total" rows (invoices)
    const row = ITEM_ROW_RE.exec(line);
    if (row) {
      const [, d, q, up, disc, tot] = row;
      const total = parseAmount(tot!);
      const unit = parseAmount(up!);
      const qty = Number(q);
      const discount = disc ? parseAmount(disc) : null;
      // Only accept when qty × price (less any discount column) matches the total.
      if (total != null && unit != null && qty > 0 && Math.abs(qty * unit - Math.abs(discount ?? 0) - total) < 0.015) {
        const desc = /[A-Za-z]{2,}/.test(d ?? '') ? d! : bufferedDescription();
        if (desc) {
          pushItem(desc, total, qty, unit, discount != null ? Math.abs(discount) : null);
          continue;
        }
      }
    }

    const total = parseAmount(am[1]!);
    if (total == null || total <= 0) continue;
    let desc = amountText.slice(0, am.index).trim();
    let quantity: number | null = null;
    let unitPrice: number | null = null;
    // "2 x 3.50" / "2 @ 3.50" pattern on the same line
    const qm = /(\d+(?:\.\d+)?)\s*[x@]\s*(?:RM\s*)?(\d+\.\d{2})/i.exec(desc);
    if (qm) {
      quantity = Number(qm[1]);
      unitPrice = Number(qm[2]);
      desc = desc.replace(qm[0], '').trim();
    } else if (!/[A-Za-z]{2,}/.test(desc) && items.length > 0 && !descBuffer.length) {
      continue;
    }
    if (!/[A-Za-z]{2,}/.test(desc)) {
      const buffered = bufferedDescription();
      if (!buffered) continue;
      desc = buffered;
    }
    pushItem(desc, total, quantity, unitPrice, null);
  }

  const pmMatch = text.match(/\b(cash|tunai|visa|mastercard|master|debit|credit|duitnow|tng|touch ?n ?go|grabpay|boost|shopeepay|fpx|jompay)\b/i);
  const hasRM = /\bRM\b|MYR|ringgit/i.test(text);

  return {
    documentType: /invoice|invois/i.test(text) ? 'invoice' : 'receipt',
    merchant: f(merchantLine, 0.55),
    merchantAddress: f(null, 0),
    merchantTaxId: f(taxIdMatch?.[1] ?? null, 0.5),
    date: f(dateMatch?.[1] ?? null, 0.6),
    time: f(timeMatch?.[0] ?? null, 0.6),
    receiptNumber: f(pickReceiptNumber(lines, text), 0.5),
    currency: f(hasRM ? 'MYR' : null, 0.7),
    subtotal: f(summary.subtotal ?? null, 0.65),
    discount: f(summary.discount ?? null, 0.6),
    tax: f(summary.tax ?? null, 0.6),
    serviceCharge: f(summary.serviceCharge ?? null, 0.6),
    rounding: f(summary.rounding ?? null, 0.6),
    total: f(summary.total ?? null, 0.7),
    paymentMethod: f(pmMatch?.[1]?.toLowerCase() ?? null, 0.6),
    lineItems: items,
  };
}
