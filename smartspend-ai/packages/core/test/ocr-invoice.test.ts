import { describe, expect, it } from 'vitest';
import { normaliseAiReceipt, parseOcrText } from '../src';

/**
 * A real workshop invoice (supplied by the app owner, Dec 2026): two-column layout,
 * a vehicle plate printed above the customer box, multi-line item descriptions and a
 * boxed summary where labels and amounts can come out of OCR as separate lines.
 */
const HEADER = `BENZE ELITE AUTO SDN BHD
Registration No. 201601013282 (1184213-K)
NO. 8, JALAN SERINDIT 3, PUCHONG JAYA INDUSTRIAL PARK,
BANDAR PUCHONG JAYA, 47170 PUCHONG, SELANGOR DARUL EHSAN.
Tel: 03-5879 8909, 012-215 5282, 010-5267 003; Email: benzeliteauto@gmail.com
Service Tax ID No : B16-1808-31016225`;

const ITEMS = `Item Tax Description UOM U/ Price Disc. Total
Code
Qty
RM RM
CHECK CAMSHAFT ADVANCE GEAR FAULTY
1. CAMSHAFT ADVANCE GEAR INTAKE (OEM, 1 YEAR
WARRANTY)
1 980.00 980.00
2. CAMSHAFT ADVANCE GEAR INTAKE BOLT (ORI) 1 525.00 525.00
3. CAMSHAFT ADVANCE GEAR EXHAUST (OEM, 1 YEAR
WARRANTY)
1 980.00 980.00
4. CAMSHAFT ADVANCE GEAR EXHAUST BOLT (ORI) 1 525.00 525.00
5. TIMING CHAIN (OEM) 1 380.00 380.00
6. TIMING CHAIN TENSIONER (OEM) 1 350.00 350.00
7. EX. PLUG FOR TIMING CHAIN TENSIONER (ORI) 1 25.00 25.00
8. RUBBING BLOCK (ORI) 1 35.00 35.00
9. VALVE COVER GASKET SET (OEM) 1 175.00 175.00
10. FRONT COVER O-RING (ORI) 1 25.00 25.00
11. COOLANT TOP HOSE O-RING (ORI) 1 35.00 35.00
12. COOLANT (ORI) 2 75.00 150.00
13. SV-8 W/M CHECK ENGINE CANNOT START, CHECK CAMSHAFT
ADVANCE GEAR FAULTY, SETTING ENGINE BASIC TIMING,
1 600.00 600.00
REMOVE/INSTALL VALVE COVER, PARTS REPLACEMENT,
BLEEDING COOLANT SYSTEM
SERVICE ITEM
14. ENGINE OIL FULLY 6 65.00 390.00
15. ENGINE OIL FILTER 1 65.00 65.00
16. ENGINE OIL SYSTEM CLEANER 1 49.50 49.50
17. WIPER WASHER SYSTEM CLEANER 1 9.50 9.50
18. SV-8 W/M MAINTENANCE SERVICE CHANGE ENGINE OIL, ENGINE
OIL FILTER
1 85.00 85.00
RINGGIT MALAYSIA FIVE THOUSAND FOUR HUNDRED THIRTY EIGHT
AND CENTS EIGHTY ONLY`;

const NOTES = `Notes :
1. All cheques should be crossed and made payable to BENZE ELITE AUTO SDN BHD
HLB Bank A/C Number : 2140-0038-767
2. Should your experience any problem after repair, please return to our workshop within (5) days.
LHDN Validated Link
Authorised Signature`;

/** Text as the PDF's own text layer gives it: labels and amounts on the same line. */
const PDF_TEXT = `${HEADER}
INVOICE No. : I-0031649
WWL7009 Vehicle No. : WWL7009
Model : C200
Terms : C.O.D.
Date : 08/12/2026
TEL : 012-4698897 FAX : Page : 1 of 1
Current Mileage : 184626KM Chasis No. : WDD2040486L052975
${ITEMS}
Sub Total (Excluding SST) 5,384.00
Service Tax @ 8% on 685.00 54.80
Total (Inclusive of SST) 5,438.80
Rounding Adj. 0.00
Final Total 5,438.80
${NOTES}`;

/** Text as camera OCR typically returns it: the plate first, two-column header split, summary labels then amounts. */
const PHOTO_OCR_TEXT = `WWL7009
${HEADER}
INVOICE
No. : I-0031649
Vehicle No. : WWL7009
Model : C200
Terms : C.O.D.
Date : 08/12/2026
TEL : 012-4698897
Current Mileage : 184626KM
Chasis No. : WDD2040486L052975
${ITEMS}
Sub Total (Excluding SST)
Service Tax @ 8% on 685.00
Total (Inclusive of SST)
Rounding Adj.
Final Total
5,384.00
54.80
5,438.80
0.00
5,438.80
${NOTES}`;

describe('workshop invoice (WWL7009, 8 Dec 2026)', () => {
  for (const [name, text] of [['PDF text layer', PDF_TEXT], ['camera OCR layout', PHOTO_OCR_TEXT]] as const) {
    describe(name, () => {
      const r = normaliseAiReceipt(parseOcrText(text), { model: 'cloud-vision+rules', today: '2026-12-20' });

      it('reads the workshop, not the vehicle plate, as the merchant', () => {
        expect(r.merchant.value).toBe('BENZE ELITE AUTO SDN BHD');
      });
      it('reads invoice number, date, currency and SST ID', () => {
        expect(r.receiptNumber.value).toBe('I-0031649');
        expect(r.date.value).toBe('2026-12-08');
        expect(r.currency.value).toBe('MYR');
        expect(r.merchantTaxId.value).toBe('B16-1808-31016225');
      });
      it('reads the summary box: tax is 54.80 (not the 685.00 base) and total is 5,438.80', () => {
        expect(r.subtotal.value).toBe(538400);
        expect(r.tax.value).toBe(5480);
        expect(r.rounding.value).toBe(0);
        expect(r.total.value).toBe(543880);
        expect(r.checks.find((c) => c.code === 'SUBTOTAL_TAX_MATCH_TOTAL')!.passed).toBe(true);
      });
      it('reads all 18 line items and they add up to the subtotal', () => {
        expect(r.lineItems).toHaveLength(18);
        expect(r.lineItems.reduce((s, l) => s + (l.total.value ?? 0), 0)).toBe(538400);
        expect(r.checks.find((c) => c.code === 'LINE_ITEMS_MATCH_SUBTOTAL')!.passed).toBe(true);
        expect(r.lineItems[0]!.description.value).toBe('CAMSHAFT ADVANCE GEAR INTAKE (OEM, 1 YEAR WARRANTY)');
        expect(r.lineItems[11]).toMatchObject({ description: { value: 'COOLANT (ORI)' }, quantity: { value: 2 }, unitPrice: { value: 7500 }, total: { value: 15000 } });
        expect(r.lineItems[12]!.description.value).toMatch(/^SV-8 W\/M CHECK ENGINE CANNOT START/);
        expect(r.lineItems[13]).toMatchObject({ quantity: { value: 6 }, total: { value: 39000 } });
      });
    });
  }
});
