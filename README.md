# VerifyAI — Multilingual Text & Image Fact-Checking Platform

VerifyAI is a full-stack web, API, and Expo mobile application for verifying text claims, news headlines, and uploaded images using live web evidence retrieval, temporal/context analysis, image metadata inspection, and Gemini Vision/AI reasoning.

---

## Architecture Overview

```
VerifyAI Platform
├── 1. Web Application (React 19 + TypeScript + Vite + Tailwind CSS)
│   ├── Responsive web UI (src/pages/, src/components/, src/context/, src/services/)
│   ├── Authentication (Email + Password, Google Sign-In, 4-digit OTP)
│   ├── Text Claim & Image Verification Workspaces
│   └── Structured Result View (decoupled factual verdict, context status, image authenticity & limitations)
│
├── 2. Native Mobile App (React Native + Expo, SDK in /mobile)
│   ├── Located in /mobile directory (Expo AppNavigator + Bottom Tabs)
│   ├── Camera & Photo Gallery upload (expo-image-picker)
│   ├── Bearer-token authenticated API client (mobile/src/services/api.ts)
│   └── AsyncStorage offline session & scan history caching
│
└── 3. Backend & Serverless API (Node.js + Express 5 + Vercel Serverless)
    ├── server/index.ts (Local Express API server on PORT 5000)
    ├── api/index.ts (Vercel Serverless Functions entrypoint)
    ├── server/routes/: /api/auth, /api/verify, /api/history, /api/news, /api/health
    ├── server/services/realtimeVerifier.ts (Text verification via DuckDuckGo, Google News RSS, Wikipedia & Gemini)
    ├── server/services/imageVerifier.ts & imageClaimVerifier.ts (Image container inspection, OCR, claim dedup & temporal context)
    └── server/firebaseConfig.ts (Firebase / Firestore + local persistent store fallback)
```

---

## Verdicts & Image-Analysis Limitations

VerifyAI separates factual claim verification from presentation context and visual image inspection, avoiding arbitrary fabricated numeric scores when quantitative confidence does not exist:

- **Factual Claim Verdicts:** `TRUE`, `FALSE`, `PARTLY_TRUE`, `MISLEADING`, and `UNVERIFIED` (legacy `REAL` / `FAKE` retained only for backwards compatibility).
- **Decoupled Assessments:**
  - *Visual AI-Generation & Manipulation Assessment:* Uses Gemini Vision reasoning for visual observations only. **It is not a certified forensic deepfake detector or laboratory tool.**
  - *Metadata & Provenance Inspection:* Inspects container bytes for dimensions, EXIF, XMP, software tags, and C2PA/JUMBF markers. **Missing metadata does not prove an image is fake, and embedded EXIF does not prove authenticity.**
  - *C2PA Validation:* Container marker detection is implemented; **cryptographic C2PA signature validation is NOT implemented** (`c2paValidated: false`).
  - *Reverse-Image Search:* Marked **`NOT_CONFIGURED`** until an external reverse-image search provider is integrated.
  - *OCR Fallback:* Multilingual OCR (English, Telugu, Romanized Telugu, Tamil, Hindi, mixed-language) runs via Gemini Vision. No independent offline OCR engine is configured if Gemini Vision fails or hits quota limits; unavailable modules are disclosed explicitly.

---

## Automated Testing & CI/CD Matrix

Test execution results are reconciled directly from Vitest JSON output into Excel (`VerifyAI_Test_Cases.xlsx`, `VerifyAI_Test_Report.xlsx`) and PDF (`VerifyAI_Test_Cases.pdf`, `VerifyAI_Test_Report.pdf`) artifacts by `scripts/generateReport.ts`.

Latest verified local execution matrix (`reports/test-summary.json`):

| Testing Category | Target | Actual | Shortfall | Passed | Failed | Skipped | Pass Rate |
|---|---:|---:|---:|---:|---:|---:|---:|
| **1. API / Functional Testing** | 300 | 290 | 10 | 290 | 0 | 0 | 100.00% |
| **2. Evidence Verification Testing** | 300 | 323 | 0 | 319 | 0 | 4 | 98.76% |
| **3. Security Testing** | 300 | 300 | 0 | 300 | 0 | 0 | 100.00% |
| **4. Load / Performance Testing** | 300 | 300 | 0 | 300 | 0 | 0 | 100.00% |
| **5. Web & Mobile UI Testing** | 300 | 300 | 0 | 280 | 0 | 20 | 93.33% |
| **Total** | **1,500** | **1,513** | **10** | **1,489** | **0** | **24** | **98.41%** |

### Execution Layer Breakdown
- **Component SSR & Service Unit Tests (`280`):** Real React SSR rendering and service/config verification across web (`src/`) and mobile (`mobile/src/`) using test shims where native UI runtimes are absent.
- **Integration — Express / Serverless Routes (`243`):** Real HTTP-like route dispatches against Express & Vercel entrypoints.
- **Integration — Live E2E (`5`):** End-to-end text & image verification pipeline checks.
- **Unit / Service — Mocked I/O (`965`):** Security, load, evidence relevance, temporal analysis, and error resilience tests (`4` live-network tests skipped offline).
- **Browser E2E — Selenium (`10`):** Marked **`SKIPPED`** when `SELENIUM_REMOTE_URL` is not configured.
- **Device E2E — Appium (`10`):** Marked **`SKIPPED`** when `APPIUM_SERVER_URL` is not configured.

Downloadable artifacts are uploaded in GitHub Actions under the workflow run's **Artifacts** tab (`.github/workflows/ci.yml`), even if an upstream test step fails.

---

## Local Development

### Prerequisites
- Node.js 20+ (CI runs Node.js 24)
- Copy `.env.example` to `.env` and configure your local environment variables (never commit `.env` or real keys).

### 1. Web Application & Backend Server
```bash
npm ci
npm run dev
```
- **Web App:** `http://localhost:5173/`
- **Express Backend:** `http://localhost:5000/api`

### 2. Native Expo Mobile App
```bash
npm --prefix mobile ci
npm run mobile
```
Open the QR code in **Expo Go** on iOS or Android. Configure `EXPO_PUBLIC_API_BASE_URL` in your mobile environment if targeting a custom backend URL.

### 3. Type Checks, Build & Tests
```bash
npx tsc -b
npx tsc -p tsconfig.server.json --noEmit
npm --prefix mobile exec -- tsc --noEmit
npm run build
npm test
npm run test:report
```

---

## Repository Links
- **GitHub Repository:** [https://github.com/puneethr2362sse/PPD-APP](https://github.com/puneethr2362sse/PPD-APP)
- **CI/CD Workflows:** [https://github.com/puneethr2362sse/PPD-APP/actions](https://github.com/puneethr2362sse/PPD-APP/actions)
