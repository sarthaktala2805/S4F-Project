---
phase: 1
plan: 02
wave: 1
depends_on: []
files_modified:
  - frontend/package.json
  - frontend/tsconfig.json
  - frontend/next.config.ts
  - frontend/postcss.config.mjs
  - frontend/vitest.config.ts
  - frontend/public/VoltPath_Neon_Emblem.png
  - frontend/src/app/globals.css
  - frontend/src/app/layout.tsx
  - frontend/src/app/page.tsx
  - frontend/src/components/Navbar.tsx
  - frontend/tests/branding.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Original logo D:\\S4F-Project\\VoltPath_Neon_Emblem.png remains untouched at project root with identical SHA-256 hash and 1,080,234-byte size"
    - "frontend/public/VoltPath_Neon_Emblem.png is an exact byte-for-byte copy of the root emblem"
    - "VoltPath header/navbar and landing page render the VoltPath_Neon_Emblem.png image and strict 'VoltPath' brand name (never 'VoltPath AI')"
    - "Next.js TypeScript build, Vitest branding tests, and local Next.js server HTTP check on / and /VoltPath_Neon_Emblem.png all pass"
  artifacts:
    - path: "frontend/public/VoltPath_Neon_Emblem.png"
      provides: "Exact unmodified copy of official VoltPath logo served statically"
    - path: "frontend/src/components/Navbar.tsx"
      provides: "Responsive VoltPath navigation header rendering /VoltPath_Neon_Emblem.png"
    - path: "frontend/src/app/layout.tsx"
      provides: "Root App Router layout with VoltPath metadata, icon, Navbar, and footer"
    - path: "frontend/src/app/page.tsx"
      provides: "Responsive VoltPath landing page displaying branding and Phase 1 foundation overview"
    - path: "frontend/tests/branding.test.tsx"
      provides: "Vitest DOM tests verifying VoltPath branding and emblem rendering without mocking the component under test"
  key_links:
    - from: "frontend/src/app/layout.tsx"
      to: "frontend/src/components/Navbar.tsx"
      via: "RootLayout renders Navbar across pages"
    - from: "frontend/src/components/Navbar.tsx"
      to: "frontend/public/VoltPath_Neon_Emblem.png"
      via: "<img src='/VoltPath_Neon_Emblem.png' alt='VoltPath emblem' />"
---

# Plan 1.02: Frontend Foundation, Logo Preservation & VoltPath Branding

## Objective
Initialize `frontend/` with Next.js (App Router), TypeScript, Tailwind CSS, and Vitest for Milestone 1A. Preserve the user's official logo untouched at `D:\S4F-Project\VoltPath_Neon_Emblem.png`, copy it byte-for-byte to `frontend/public/VoltPath_Neon_Emblem.png`, wire `VoltPath` branding across layout/header/home page, and verify via `vitest`, `tsc`, `next build`, and a live local server check.

## Context
Load these files for context:
- .gsd/SPEC.md
- .gsd/REQUIREMENTS.md
- .gsd/DECISIONS.md
- .gsd/ROADMAP.md

## Tasks

<task type="auto">
  <name>Initialize Next.js + TypeScript + Tailwind v4 + Vitest workspace in frontend/</name>
  <files>
    frontend/package.json
    frontend/tsconfig.json
    frontend/next.config.ts
    frontend/postcss.config.mjs
    frontend/vitest.config.ts
  </files>
  <action>
    Create the `frontend/` Next.js App Router, TypeScript, Tailwind CSS v4, and Vitest configuration files and install npm packages.

    Steps:
    1. Create `frontend/package.json` with `"name": "voltpath-frontend"`, `"private": true`, scripts (`"dev": "next dev"`, `"build": "next build"`, `"start": "next start"`, `"typecheck": "tsc --noEmit"`, `"test": "vitest run"`), dependencies (`"next": "^15.1.0"`, `"react": "^19.0.0"`, `"react-dom": "^19.0.0"`, `"lucide-react": "^0.468.0"`), and devDependencies (`"typescript": "^5.7.0"`, `"@types/node": "^22.10.0"`, `"@types/react": "^19.0.0"`, `"@types/react-dom": "^19.0.0"`, `"tailwindcss": "^4.0.0"`, `"@tailwindcss/postcss": "^4.0.0"`, `"postcss": "^8.5.0"`, `"vitest": "^2.1.8"`, `"@vitejs/plugin-react": "^4.3.4"`, `"@testing-library/react": "^16.1.0"`, `"@testing-library/jest-dom": "^6.6.3"`, `"jsdom": "^25.0.1"`).
    2. Create `frontend/tsconfig.json` targeting ES2022, `module: "esnext"`, `moduleResolution: "bundler"`, `jsx: "preserve"`, `strict: true`, `paths: { "@/*": ["./src/*"] }`, and Next.js plugin entry (`{"name": "next"}`).
    3. Create `frontend/next.config.ts` with `images: { unoptimized: true }` so local/static emblem rendering is reliable without server image proxy dependencies.
    4. Create `frontend/postcss.config.mjs` exporting `plugins: { "@tailwindcss/postcss": {} }`.
    5. Create `frontend/vitest.config.ts` using `@vitejs/plugin-react`, `test: { environment: "jsdom", include: ["tests/**/*.test.tsx"] }`, and `resolve.alias: { "@": path.resolve(__dirname, "./src") }`.
    6. Install dependencies inside `frontend/` via `npm install`.

    AVOID: Using `npx create-next-app` interactively (which creates default Next logos/boilerplate and may overwrite or alter branding) or mixing Tailwind v3 `tailwind.config.js` syntax with `@tailwindcss/postcss` v4.
    AVOID: Importing `next/font/google` in Next.js layout because it requires network access during build and breaks Vitest without font mocks.
  </action>
  <verify>
    Push-Location frontend; try { .\node_modules\.bin\tsc.cmd --version ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; .\node_modules\.bin\vitest.cmd --version ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }
  </verify>
  <done>
    `frontend/` dependencies install cleanly and `tsc` and `vitest` binaries execute without errors.
  </done>
</task>

<task type="auto">
  <name>Copy official VoltPath_Neon_Emblem.png untouched and build Navbar, layout, and home page</name>
  <files>
    frontend/public/VoltPath_Neon_Emblem.png
    frontend/src/app/globals.css
    frontend/src/app/layout.tsx
    frontend/src/app/page.tsx
    frontend/src/components/Navbar.tsx
  </files>
  <action>
    Preserve the root emblem untouched, copy it to `frontend/public/`, and wire official VoltPath branding across the layout, header, and home page.

    Steps:
    1. Copy `D:\S4F-Project\VoltPath_Neon_Emblem.png` to `frontend/public/VoltPath_Neon_Emblem.png` using `Copy-Item` (NEVER move, rename, resize, re-encode, or delete `D:\S4F-Project\VoltPath_Neon_Emblem.png`).
    2. Create `frontend/src/app/globals.css` with `@import "tailwindcss";` and clean dark/slate VoltPath theme defaults (`body` background `#050816`, crisp text contrast `#f8fafc`, system sans-serif stack).
    3. Create `frontend/src/components/Navbar.tsx`:
       - Responsive navigation bar displaying `<img src="/VoltPath_Neon_Emblem.png" alt="VoltPath emblem" width={40} height={40} className="h-10 w-10 object-contain" />` alongside strict brand text `VoltPath` (never `VoltPath AI`).
       - Clean navigation links (`Overview`, `EV Explorer`, `Energy Estimator`, `Navigate`, `SDG 17 Hub`) styled with Tailwind CSS, plus mobile menu toggle (`lucide-react` `Menu`/`X`) for tablet/mobile responsiveness.
       - Note: Use `<Link href="/">` from `next/link` for the brand link and standard `<img>` element for `/VoltPath_Neon_Emblem.png` so the emblem asset URL stays exact in both browser and Vitest.
    4. Create `frontend/src/app/layout.tsx`:
       - Export `metadata: Metadata` with `title: "VoltPath — Global EV Intelligence & Smart Navigation"`, `description` describing VoltPath's verified EV provenance, physics + real-data ML energy calculator, and India 2D/3D navigation, and `icons: { icon: "/VoltPath_Neon_Emblem.png" }`.
       - Render `<Navbar />`, `<main>`, and a clean footer containing `VoltPath` and open-data transparency notice.
    5. Create `frontend/src/app/page.tsx` as a synchronous React component (`export default function HomePage()`, NOT `async`, so both Next.js App Router and Vitest `render(<HomePage />)` render it cleanly):
       - Responsive hero section displaying `/VoltPath_Neon_Emblem.png`, `VoltPath` heading, clear feature cards reflecting VoltPath's core pillars (Global EV Provenance across 8 categories, Physics vs Real-Data ML Energy Estimation, India Static Charger Discovery & 2D/3D MapLibre + Three.js Navigation, SDG 17 Collaboration Hub), and configurable API base URL reference (`process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"`).

    AVOID: Writing `"VoltPath AI"` anywhere in metadata, headings, alt text, or copy; modifying or deleting `D:\S4F-Project\VoltPath_Neon_Emblem.png`; or rendering placeholder/SVG substitutes instead of `VoltPath_Neon_Emblem.png`.
    USE: Exact `/VoltPath_Neon_Emblem.png` path and `VoltPath` brand string everywhere.
  </action>
  <verify>
    $rootHash = (Get-FileHash "D:\S4F-Project\VoltPath_Neon_Emblem.png" -Algorithm SHA256).Hash; $pubHash = (Get-FileHash "D:\S4F-Project\frontend\public\VoltPath_Neon_Emblem.png" -Algorithm SHA256).Hash; $rootLen = (Get-Item "D:\S4F-Project\VoltPath_Neon_Emblem.png").Length; $pubLen = (Get-Item "D:\S4F-Project\frontend\public\VoltPath_Neon_Emblem.png").Length; if ($rootHash -ne $pubHash -or $rootLen -ne 1080234 -or $pubLen -ne 1080234) { throw "Logo integrity check failed" }; Write-Output "LOGO_HASH_MATCH_1080234"
  </verify>
  <done>
    Root `D:\S4F-Project\VoltPath_Neon_Emblem.png` and `frontend/public/VoltPath_Neon_Emblem.png` both exist with identical SHA-256 hash and 1,080,234-byte size, and `Navbar.tsx`, `layout.tsx`, and `page.tsx` wire `VoltPath` branding cleanly.
  </done>
</task>

<task type="auto">
  <name>Write Vitest branding smoke tests and verify typecheck, Next.js build, and live HTTP rendering</name>
  <files>
    frontend/tests/branding.test.tsx
  </files>
  <action>
    Write real React Testing Library + Vitest DOM smoke tests and execute full frontend verification (`vitest`, `tsc --noEmit`, `next build`, and live `next start` HTTP check).

    Steps:
    1. Create `frontend/tests/branding.test.tsx` importing `@testing-library/jest-dom/vitest`, `render`, `screen` from `@testing-library/react`, `Navbar` from `@/components/Navbar`, and `HomePage` from `@/app/page`:
       - Test 1 (`Navbar` renders VoltPath branding and emblem): renders `<Navbar />`, asserts `screen.getByRole("img", { name: /voltpath/i })` has `src` attribute equal to `"/VoltPath_Neon_Emblem.png"`, asserts `"VoltPath"` text is present, and asserts `document.body.textContent` does NOT match `/VoltPath\s+AI/i`.
       - Test 2 (`Navbar` mobile menu toggles navigation state): clicks the mobile menu button and verifies navigation links toggle cleanly.
       - Test 3 (`HomePage` renders core VoltPath pillars without "VoltPath AI"): renders `<HomePage />`, verifies heading containing `VoltPath` and emblem `<img>` with `src="/VoltPath_Neon_Emblem.png"` are rendered, and checks absence of `"VoltPath AI"`.
    2. Run `npm run test`, `npm run build` (which generates `next-env.d.ts` and `.next/types`), and `npm run typecheck` inside `frontend/`.
    3. Start `next start -p 3099` temporarily in PowerShell, verify HTTP `200` on `http://127.0.0.1:3099/` containing `VoltPath` and `/VoltPath_Neon_Emblem.png` (and NOT `VoltPath AI`) and HTTP `200` on `http://127.0.0.1:3099/VoltPath_Neon_Emblem.png` with byte length `1080234` (`$img.Content.Length`), then stop the server in `finally`.

    AVOID: Mocking `Navbar` or `HomePage` in `branding.test.tsx` or skipping `next build`.
    USE: Real DOM rendering via `@testing-library/react` + `jsdom` and real Next.js production server verification.
  </action>
  <verify>
    Push-Location frontend; try { npm run test ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run typecheck ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; $proc = Start-Process -FilePath "node" -ArgumentList ".\node_modules\next\dist\bin\next","start","-p","3099","-H","127.0.0.1" -PassThru -WindowStyle Hidden ; try { $ok = $false; for ($i=0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 400; try { $res = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:3099/" -TimeoutSec 2; if ($res.StatusCode -eq 200) { if ($res.Content -notmatch "VoltPath" -or $res.Content -match "VoltPath\s+AI" -or $res.Content -notmatch "VoltPath_Neon_Emblem\.png") { throw "Unexpected HTML branding" }; $img = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:3099/VoltPath_Neon_Emblem.png" -TimeoutSec 2; if ($img.StatusCode -ne 200 -or $img.Content.Length -ne 1080234) { throw "Emblem static serve failed" }; $ok = $true; break } } catch {} }; if (-not $ok) { throw "Next.js server verification failed" }; Write-Output "FRONTEND_LIVE_OK" } finally { if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force } } } finally { Pop-Location }
  </verify>
  <done>
    `vitest run`, `tsc --noEmit`, `npm run build`, and live HTTP checks on `/` and `/VoltPath_Neon_Emblem.png` all pass with strict `VoltPath` branding and verified 1,080,234-byte logo integrity.
  </done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] `D:\S4F-Project\VoltPath_Neon_Emblem.png` is untouched (exact SHA-256 + 1,080,234 bytes) and copied identically to `frontend/public/VoltPath_Neon_Emblem.png`
- [ ] Strict `VoltPath` naming across metadata, navbar, hero, and tests (zero `"VoltPath AI"`)
- [ ] `vitest`, `tsc --noEmit`, `next build`, and local server HTTP checks pass

## Success Criteria
- [ ] All tasks verified passing on Windows PowerShell 5.1
- [ ] Must-haves confirmed
- [ ] No regressions in tests
