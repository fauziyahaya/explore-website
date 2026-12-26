# Belanja Bijak — App Store launch guide

Work through the steps in order. ✅ = already built into the app/backend, 👤 = you do it.
Commands run on your Mac. Firebase commands run from the `smartspend-ai` folder; Expo/EAS commands run from `smartspend-ai/apps/mobile`.

Identifiers (already set in `apps/mobile/app.config.ts`):

| Item | Value |
|---|---|
| App name | **Belanja Bijak** |
| iOS bundle ID / Android package | `my.belanjabijak.app` (permanent once the first build is uploaded) |
| URL scheme | `belanjabijak` |
| Privacy Policy | https://smartspend-ai-14211.web.app/privacy |
| Terms of Use | https://smartspend-ai-14211.web.app/terms |
| Support URL | https://smartspend-ai-14211.web.app/ |

The Firebase project ID (`smartspend-ai-14211`) cannot be renamed. Users never see it except in the web addresses above. For a branded address, add a custom domain later (Firebase console → Hosting → Add custom domain).

---

## Step 1 — Apple Developer account 👤
1. Enrol at https://developer.apple.com/programs/ (US$99/year).
   - **Individual**: your personal name appears as the seller. This is fine for an expense tracker.
   - **Organisation**: the company name appears as the seller. You need a D-U-N-S number (free, about 1–2 weeks). Recommended if you will sell to businesses.
2. Wait for the approval email (usually 1–2 days).

## Step 2 — Reserve the name 👤
1. Open https://appstoreconnect.apple.com → **Apps → + → New App**.
2. Fill in: Platform **iOS**; Name **Belanja Bijak**; Primary language **English (U.K.)** or **Malay**; Bundle ID **my.belanjabijak.app**. If it isn't listed, register it under Certificates, IDs & Profiles → Identifiers, with the **Sign in with Apple** capability ticked. SKU: `belanjabijak-001`.
3. If Apple says the name is taken, use a variant such as "Belanja Bijak: Resit & Bajet". Tell Claude, so the in-app name is updated to match.

## Step 3 — Publish the legal pages 👤 (about 5 minutes)
```
bash scripts/set-legal-details.sh        # asks for your name/business name and a public support email
firebase deploy --only hosting
```
Open the three URLs above on your phone and check them. The deploy refuses to run while placeholders are still in the pages.

## Step 4 — Backend updates 👤
```
git pull
firebase deploy --only functions
```
This deploys the AI-consent check and the updated account deletion.

**Gemini must be on the paid tier.** The privacy policy says Google does not train on receipt images, which is only true for the **paid** Gemini API. Open https://aistudio.google.com/apikey and check that the project behind your API key shows a billing account ("Paid tier"). If it shows "Free tier", click **Set up billing** and link the same billing account you use for Firebase.

## Step 5 — Sign in with Apple in Firebase 👤
Apple requires the app to revoke a user's Apple sign-in when they delete their account. The app does this, but Firebase needs your Apple keys:
1. Apple Developer → Certificates, IDs & Profiles:
   - **Identifiers → +** → **Services IDs** → identifier `my.belanjabijak.app.signin`. Enable Sign in with Apple, then Configure: domain `smartspend-ai-14211.firebaseapp.com`, return URL `https://smartspend-ai-14211.firebaseapp.com/__/auth/handler`.
   - **Keys → +** → name "Belanja Bijak Sign in with Apple", tick **Sign in with Apple**, then Download the `.p8` file. Note the **Key ID** and your **Team ID** (top right of the page).
2. Firebase console → **Authentication → Sign-in method → Apple → Enable**. Fill in the Services ID, Team ID, Key ID and the contents of the `.p8` file (OAuth code flow configuration), then **Save**.

## Step 6 — Google sign-in screen 👤
Google Cloud console → **Google Auth Platform**:
- **Branding**:
  - app name **Belanja Bijak** and your support email;
  - home page `https://smartspend-ai-14211.web.app/`;
  - privacy policy and terms links from the table above;
  - authorised domain `smartspend-ai-14211.web.app`.
- **Audience**: External, Testing. Add yourself and the App Review demo account as test users.
- **Data access**: only `.../auth/drive.file` (non-sensitive: access to files the app creates). Do **not** add `.../auth/spreadsheets`.
- **Clients**: one Web application client (for the server) and one **iOS** client with bundle ID `my.belanjabijak.app`.
- When you are ready to open Sheets sync to everyone: **Audience → Publish app**. With only the non-sensitive `drive.file` scope, Google does at most a short brand check (a few working days, no demo video).

Until the app is published in Google Auth Platform, only test users can connect Google Sheets. Everything else in the app works for everyone, so this does not block the App Store launch.

## Step 7 — Build the iOS app with EAS 👤
```
cd apps/mobile
npm install -g eas-cli
eas login                      # create a free Expo account if needed
eas init                       # links the project; accept the suggested project
eas env:push --environment production --path .env    # uploads the public EXPO_PUBLIC_* values
eas build --platform ios --profile production
```
- EAS asks to sign in to your Apple account and creates the certificates and the provisioning profile. Answer **Yes** to the prompts.
- If `eas env:push` isn't available in your EAS version, add the same `EXPO_PUBLIC_*` variables at expo.dev → your project → **Environment variables** → Production.
- Add Google's iOS client values for Sheets sync: `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` and `GOOGLE_IOS_URL_SCHEME` (the reversed client ID).
- The build takes about 15–30 minutes in Expo's cloud.

## Step 8 — Test on TestFlight 👤
```
eas submit --platform ios --latest
```
In App Store Connect → TestFlight, install the build on your iPhone using the TestFlight app, then test:
1. Sign up with email; sign in with Apple; sign in with Google.
2. Scan a receipt. The **"Allow AI receipt reading?"** question appears the first time. Test both answers.
3. Connect Google Sheets (as a test user).
4. Settings → Privacy: links open, and the toggles work.
5. Settings → Export my data.
6. Settings → **Delete account** with a throwaway account, including one that owns a business workspace.

## Step 9 — App Store Connect listing 👤
- **App Information**:
  - Category **Finance** (secondary **Business**);
  - Content rights: no third-party content;
  - Age rating questionnaire: answer *None* everywhere, which gives **4+**.
- **Pricing and Availability**: Free; countries: Malaysia (add others later).
- **App Privacy**: privacy policy URL, then the data answers in the table at the end of this guide.
- **Version page**:
  - Subtitle (30 characters max): "Imbas resit & urus belanja" (BM) or "Receipt scanner & expenses" (EN);
  - Description in English and Malay;
  - Keywords: `resit,receipt,expense,belanja,bajet,budget,SST,invois,akaun,perbelanjaan,scanner,Malaysia`;
  - Support URL and Marketing URL;
  - Screenshots: 6.9" (1320×2868), at least 3. Suggested: Snap → Review → Dashboard → Analytics → Reports.
- **App Review Information** (Guideline 2.1):
  - Create a demo account, e.g. `appreview.belanjabijak@gmail.com`, with a business workspace filled with sample data, and put its email and password in the sign-in fields.
  - Notes: "Receipt reading asks for consent before sending the image to Google Gemini. Account deletion: Settings → Delete account. Google Sheets sync is optional."
- **Export compliance**: already answered in the build (`ITSAppUsesNonExemptEncryption = false`, standard HTTPS only).

## Step 10 — Submit 👤
Select the build → **Add for Review** → **Submit**. Review usually takes 1–3 days. If Apple rejects the app, paste the message to Claude.

---

## Apple privacy & security compliance checklist

| # | Requirement (App Review Guideline) | Status |
|---|---|---|
| 1 | Privacy policy link in App Store Connect **and** inside the app (5.1.1(i)) | ✅ In app: Settings → Privacy and the sign-up screen. 👤 Step 3 publishes the page |
| 2 | Policy says what is collected, how it is used, who it is shared with, retention and deletion (5.1.1(i)) | ✅ Written (EN + BM), including PDPA 2010 rights and the Singapore data location |
| 3 | **Permission before sending personal data to third-party AI** (5.1.2(i)) | ✅ Asked at the first scan; nothing goes to Gemini or Vision without consent (enforced on the server too); can be turned off in Settings → Privacy |
| 4 | Consent for data collection is optional and can be withdrawn (5.1.1(ii)/(iv)) | ✅ AI reading and Sheets sync are opt-in toggles; declining AI still lets you enter details by hand |
| 5 | **In-app account deletion** (5.1.1(v)) | ✅ Settings → Delete account. Deletes the account, personal workspaces, receipts, tokens and exports. Owned businesses need a second confirmation, with a prompt to export first |
| 6 | **Revoke Sign in with Apple tokens on deletion** (5.1.1(v), Apple's token-revocation requirement) | ✅ In app. 👤 Step 5 (Apple key in Firebase) |
| 7 | Sign in with Apple offered alongside Google sign-in (4.8) | ✅ |
| 8 | Privacy manifest (`PrivacyInfo.xcprivacy`) with collected data types and required-reason APIs | ✅ Generated from `app.config.ts` |
| 9 | App Privacy "nutrition label" matches what the app actually does | 👤 Step 9, using the table below |
| 10 | No tracking, so no App Tracking Transparency prompt (5.1.2) | ✅ No ads, analytics or tracking SDKs |
| 11 | Clear purpose strings for the camera, photos and Face ID (5.1.1(iii)) | ✅ All say "Belanja Bijak uses…" |
| 12 | Data minimisation: only the data needed (5.1.1(iii)) | ✅ No location or contacts; Google access is limited to Sheets and the files the app creates |
| 13 | Secure storage and transport (5.1.1, 1.6 Data security) | ✅ TLS; encryption at rest; isolated workspaces; server-only writes; tamper-evident audit trail; tokens AES-256-GCM on the server; secrets in Secret Manager |
| 14 | Data not used for other purposes, e.g. AI training (5.1.2(ii)) | 👤 Step 4 (Gemini paid tier) |
| 15 | Working demo account for App Review (2.1) | 👤 Step 9 |
| 16 | Disclaimer that this is not financial advice and reports are not audited | ✅ Reports, P&L and the Terms |
| 17 | Export compliance (encryption) | ✅ Declared in the build |
| 18 | Support URL with working contact (1.5) | ✅ Page written. 👤 Step 3 fills in the email |
| 19 | Payments use In-App Purchase if subscriptions are added later (3.1.1) | Not applicable yet (the app is free) |
| 20 | Malaysian PDPA 2010 (2024 amendments): consent records, access and portability, breach notification, cross-border transfer | ✅ Consent history stored; data export; covered in the policy. 👤 Name a contact person for data requests (the email in Step 3) |

### App Privacy answers for App Store Connect (Step 9)
Answer **"Yes, we collect data"**. Every type below is **linked to the user**, **not used for tracking**, with purpose **App Functionality** only:

| Apple category | Data type |
|---|---|
| Contact Info | Name, Email Address |
| Financial Info | Other Financial Info |
| Purchases | Purchase History (receipt items) |
| User Content | Photos or Videos (receipt images), Other User Content (notes) |
| Identifiers | User ID |

Everything else (Location, Contacts, Health, Browsing, Usage Data, Diagnostics, Advertising): **Not collected**.
