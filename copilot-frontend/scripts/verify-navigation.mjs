import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  let release;
  let run = {
    run_id: "navigation-test",
    status: "created",
    spec: {
      operator_id: "test",
      reference_code: "def reference(x): return x",
      shapes: [{ shape: [1] }, { shape: [2] }, { shape: [3] }],
      dtype: "fp32",
      iteration_budget: 3,
    },
    candidates: [],
  };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/health"))
      return route.fulfill({ json: { status: "ok" } });
    if (path.endsWith("/overview"))
      return route.fulfill({ json: { runs: [] } });
    if (path.endsWith("/generate")) {
      await new Promise((resolve) => {
        release = resolve;
      });
      run.candidates = [
        {
          candidate_id: "candidate-1",
          code: "def kernel(x): return x",
          evaluations: [],
        },
      ];
    } else if (path.endsWith("/evaluate")) {
      await new Promise((resolve) => {
        release = resolve;
      });
      run.candidates[0].evaluations = [
        { status: "passed", results: [{ speedup: 1.25 }] },
      ];
    }
    return route.fulfill({ json: run });
  });
  await page.goto("http://127.0.0.1:5180");
  await page
    .getByRole("button", { name: "kernel.py", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Benchmark results", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Message AI copilot" })
    .fill("Optimize this operator");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator(".editor-tab.active")).toHaveText("kernel.py");
  await expect(
    page.getByRole("button", { name: "Terminal", exact: true }),
  ).toHaveClass("active");
  await expect(page.getByRole("status")).toContainText(
    "Generating candidate kernels",
  );
  release();
  await expect(
    page.getByText(/Generated 1 candidate implementations/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Benchmark results", exact: true }),
  ).toHaveClass("active");
  await page
    .getByRole("button", { name: "model.py", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", {
      name: "Verify & benchmark candidate 1",
      exact: true,
    })
    .click();
  await expect(page.locator(".editor-tab.active")).toHaveText("kernel.py");
  await expect(page.getByRole("status")).toContainText(
    "Verifying and benchmarking candidate 1",
  );
  release();
  await expect(page.locator(".messages")).toContainText("passed");
  await expect(page.locator(".messages")).toContainText("1.25");
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.goto("http://127.0.0.1:5180/workbench/candidates?run=navigation-test");
  await expect(page.getByRole("heading", { name: "Run evidence & ledger" })).toBeVisible();
  await expect(page.getByLabel("Run evidence and ledger")).toContainText("navigation-test");
  await page.getByRole("button", { name: "Back to workspace" }).click();
  await page.getByRole("button", { name: "New conversation", exact: true }).click();
  await expect(page).not.toHaveURL(/run=/);
  await expect(page.getByRole("heading", { name: "Run evidence & ledger" })).toHaveCount(0);
  let signedIn = false;
  await page.route("**/api/overview", async (route) =>
    route.fulfill(signedIn
      ? { json: { runs: [] } }
      : { status: 401, json: { detail: "Sign in to continue." } }),
  );
  await page.route("**/api/auth/login", async (route) => {
    signedIn = true;
    await route.fulfill({ json: { user: { email: "navigation@example.com" } } });
  });
  await page.goto("http://127.0.0.1:5180/sign-in/");
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await page.goto("http://127.0.0.1:5180/workbench/candidates?run=navigation-test");
  await page.getByLabel("Email", { exact: true }).fill("navigation@example.com");
  await page.getByLabel("Password", { exact: true }).fill("navigation-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Run evidence & ledger" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Close settings", exact: true })).toHaveCount(0);
  console.log(
    "Passed: process navigation, deep links, new conversation, sign-in entry, live activity, evaluation completion in chat. Backend mocked.",
  );
} finally {
  await browser.close();
}
