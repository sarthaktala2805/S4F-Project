import { expect, test, type Page } from "@playwright/test";

const PUBLIC_ROUTES = [
  { path: "/", heading: /voltpath/i },
  { path: "/vehicles", heading: /global electric vehicle catalog/i },
  { path: "/estimate", heading: /energy & range estimator/i },
  { path: "/navigate", heading: /voltpath smart ev navigation/i },
  { path: "/sdg-hub", heading: /voltpath sdg 17 collaboration hub/i },
  { path: "/auth", heading: /sign in to your voltpath workspace/i },
] as const;

async function assertVoltPathBrandingAndEmblem(page: Page) {
  const primaryNav = page.getByRole("navigation", { name: "Primary navigation" });
  await expect(primaryNav.getByText("VoltPath", { exact: true })).toBeVisible();

  const emblem = primaryNav.locator('img[src="/VoltPath_Neon_Emblem.png"]');
  await expect(emblem).toBeVisible();
  const naturalWidth = await emblem.evaluate((img: HTMLImageElement) => img.naturalWidth);
  expect(naturalWidth).toBeGreaterThan(0);

  const bodyText = await page.locator("body").innerText();
  expect(bodyText).not.toMatch(/VoltPath\s+AI/i);
}

test.describe("VoltPath End-to-End Verification", () => {
  test("public routes render with HTTP 200, VoltPath branding, emblem, and zero uncaught page errors", async ({
    page,
  }, testInfo) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => {
      pageErrors.push(error.message);
    });

    const isMobileViewport = testInfo.project.name === "mobile";

    for (const route of PUBLIC_ROUTES) {
      const response = await page.goto(route.path, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);

      await expect(page.getByRole("heading", { level: 1, name: route.heading })).toBeVisible();
      await assertVoltPathBrandingAndEmblem(page);
    }

    // Verify Navbar SDG 17 Hub link and HomePage /sdg-hub CTA
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("link", { name: /open sdg 17 collaboration hub/i })
    ).toHaveAttribute("href", "/sdg-hub");

    if (isMobileViewport) {
      const toggle = page.getByRole("button", { name: /toggle navigation menu/i });
      await toggle.click();
      const mobileMenu = page.getByTestId("mobile-navigation-menu");
      await expect(mobileMenu).toBeVisible();
      await expect(
        mobileMenu.getByRole("link", { name: "SDG 17 Hub", exact: true })
      ).toHaveAttribute("href", "/sdg-hub");
      await expect(
        mobileMenu.getByRole("link", { name: "Sign In", exact: true })
      ).toHaveAttribute("href", "/auth");
    } else {
      const primaryNav = page.getByRole("navigation", { name: "Primary navigation" });
      await expect(
        primaryNav.getByRole("link", { name: "SDG 17 Hub", exact: true })
      ).toHaveAttribute("href", "/sdg-hub");
      await expect(
        primaryNav.getByRole("link", { name: "Sign In", exact: true })
      ).toHaveAttribute("href", "/auth");
    }

    // Verify /vehicles renders live seeded EVs from FastAPI backend
    await page.goto("/vehicles", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/verified EV catalog entries/i)).toBeVisible();
    const vehicleCardCount = await page.locator("article").count();
    expect(vehicleCardCount).toBeGreaterThan(0);

    // Verify /sdg-hub renders live seeded SDG 17 partners and filters cleanly
    await page.goto("/sdg-hub", { waitUntil: "domcontentloaded" });
    const partnerCards = page.locator('[data-testid^="partner-card-"]');
    await expect(partnerCards.first()).toBeVisible();
    const initialPartnerCount = await partnerCards.count();
    expect(initialPartnerCount).toBeGreaterThan(0);

    await page.locator("#sdg-sector-filter").selectOption("university");
    await expect(partnerCards.first()).toBeVisible();
    const filteredPartnerCount = await partnerCards.count();
    expect(filteredPartnerCount).toBeGreaterThan(0);
    expect(filteredPartnerCount).toBeLessThanOrEqual(initialPartnerCount);

    expect(pageErrors).toEqual([]);
  });

  test("register -> dashboard garage & journey analytics -> admin 403 guard", async ({
    page,
  }, testInfo) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    page.on("pageerror", (error) => {
      pageErrors.push(error.message);
    });
    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    });

    const uniqueSuffix = `${Date.now()}-${testInfo.project.name}`;
    const driverEmail = `e2e-driver-${uniqueSuffix}@voltpath.dev`;
    const driverName = `E2E Driver ${testInfo.project.name}`;
    const isMobileViewport = testInfo.project.name === "mobile";

    // 1. Register a new EV Driver account via /register
    const registerResp = await page.goto("/register", { waitUntil: "domcontentloaded" });
    expect(registerResp?.status()).toBe(200);
    await assertVoltPathBrandingAndEmblem(page);

    await page.locator("#auth-register-fullname").fill(driverName);
    await page.locator("#auth-register-email").fill(driverEmail);
    await page.locator("#auth-register-password").fill("VoltPathE2E!2026");
    await page.getByRole("button", { name: /create voltpath account/i }).click();

    // 2. Verify redirect to /dashboard and authenticated Navbar links
    await page.waitForURL(/\/dashboard$/);
    await expect(
      page.getByRole("heading", { level: 1, name: new RegExp(`welcome back,\\s*${driverName}`, "i") })
    ).toBeVisible();
    await assertVoltPathBrandingAndEmblem(page);

    if (isMobileViewport) {
      const toggle = page.getByRole("button", { name: /toggle navigation menu/i });
      await toggle.click();
      const mobileMenu = page.getByTestId("mobile-navigation-menu");
      await expect(
        mobileMenu.getByRole("link", { name: "Dashboard", exact: true })
      ).toHaveAttribute("href", "/dashboard");
      await expect(mobileMenu.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
      await expect(mobileMenu.getByRole("button", { name: /sign out/i })).toBeVisible();
      await toggle.click();
    } else {
      const primaryNav = page.getByRole("navigation", { name: "Primary navigation" });
      await expect(
        primaryNav.getByRole("link", { name: "Dashboard", exact: true })
      ).toHaveAttribute("href", "/dashboard");
      await expect(primaryNav.getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
      await expect(primaryNav.getByRole("button", { name: /sign out/i })).toBeVisible();
    }

    // 3. Add a catalog EV to Garage
    const garageSelect = page.locator("#garage-vehicle-select");
    await expect(garageSelect).not.toHaveValue("");
    await page.locator("#garage-nickname-input").fill("E2E City EV");
    await page.locator("#garage-soc-input").fill("85");
    await page.getByRole("button", { name: /^add ev$/i }).click();

    const garageCard = page.locator('[data-testid^="garage-card-"]').first();
    await expect(garageCard).toBeVisible();
    await expect(garageCard).toContainText("E2E City EV");

    // 4. Log a journey and verify Dashboard energy analytics SVG renders cleanly
    const journeyTitle = `E2E Corridor ${uniqueSuffix}`;
    await page.locator("#journey-title-input").fill(journeyTitle);
    await page.locator("#journey-origin-input").fill("Bengaluru");
    await page.locator("#journey-destination-input").fill("Mysuru");
    await page.locator("#journey-distance-input").fill("145");
    await page.locator("#journey-predicted-input").fill("21.5");
    await page.locator("#journey-actual-input").fill("20.8");
    await page.getByRole("button", { name: /^log journey$/i }).click();

    const journeyCard = page.locator('[data-testid^="journey-card-"]').first();
    await expect(journeyCard).toBeVisible();
    await expect(journeyCard).toContainText(journeyTitle);

    const analyticsChart = page.locator(
      'svg[aria-label="Predicted vs actual trip energy chart"]'
    );
    await expect(analyticsChart).toBeVisible();

    // 5. Verify /admin displays the 403 Admin Access Required guard to standard user accounts
    const adminResp = await page.goto("/admin", { waitUntil: "domcontentloaded" });
    expect(adminResp?.status()).toBe(200);
    const forbiddenGate = page.getByTestId("admin-forbidden-gate");
    await expect(forbiddenGate).toBeVisible();
    await expect(forbiddenGate).toContainText(/403 admin access required/i);
    await assertVoltPathBrandingAndEmblem(page);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
