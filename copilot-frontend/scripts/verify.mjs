import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
await mkdir(".impeccable/review", { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
});
const failures = [];
page.on("pageerror", (error) => failures.push(error.message));
const calls = [];
let run;
let signedInEmail = "";
await page.route("**/api/**", async (route) => {
  const url = new URL(route.request().url());
  const path = url.pathname.slice(4);
  const body = route.request().postDataJSON();
  calls.push({ path, body });
  let result = {};
  if (path === "/health") result = { status: "ok" };
  else if (path === "/overview")
    result = {
      runs: run
        ? [
            {
              run_id: run.run_id,
              operator_id: run.spec.operator_id,
              status: "running",
              candidate_count: run.candidates.length,
              best_speedup: null,
            },
          ]
        : [],
    };
  else if (path === "/runs" && body) {
    run = {
      run_id: "ui-test-run",
      status: "running",
      spec: body,
      candidates: [],
    };
    result = run;
  } else if (path.endsWith("/generate")) {
    run.candidates = [
      {
        candidate_id: "candidate-1",
        code: "def kernel(x):\n    return x",
        evaluations: [],
      },
    ];
    result = run;
  } else if (path.endsWith("/evaluate")) {
    run.candidates[0].evaluations = [
      { status: "passed", results: [{ speedup: 1.25 }] },
    ];
    result = { status: "passed" };
  } else if (path === "/runs/ui-test-run") result = run;
  else if (path === "/auth/login") {
    signedInEmail = body.email;
    result = { user: { email: signedInEmail } };
  } else if (path === "/auth/me" && signedInEmail)
    result = { user: { email: signedInEmail } };
  else return route.fulfill({ status: 404, json: { detail: "Not found" } });
  await route.fulfill({ json: result });
});
await page.goto("http://127.0.0.1:5180");
await page.getByText("Backend connected", { exact: true }).waitFor();
await page.evaluate(() => document.fonts.ready);
await page.screenshot({
  path: ".impeccable/review/desktop.png",
  fullPage: true,
});
await page.getByRole("button", { name: "Run settings", exact: true }).click();
await page.getByLabel("Email", { exact: true }).fill("ui@example.com");
await page
  .getByLabel("Password", { exact: true })
  .fill("ui-test-password-only");
await page.getByRole("button", { name: "Sign in", exact: true }).click();
await page.getByLabel("Email", { exact: true }).waitFor({ state: "hidden" });
await page.getByRole("button", { name: "Run settings", exact: true }).click();
await page.getByText("Signed in as ui@example.com").waitFor();
await page.getByRole("button", { name: "Close settings", exact: true }).click();
await page
  .getByRole("button", { name: "Optimize this operator", exact: true })
  .click();
await page.getByRole("button", { name: "Send message", exact: true }).click();
await page.getByText(/Generated 1 candidate implementations/).waitFor();
assert.equal(calls.find((c) => c.path === "/runs").body.shapes.length, 3);
assert.match(
  calls.find((c) => c.path === "/runs").body.reference_code,
  /def reference\(x\)/,
);
await page
  .getByRole("button", { name: "Benchmark results", exact: true })
  .click();
await page
  .getByRole("button", { name: "Verify & benchmark candidate 1", exact: true })
  .click();
await page.getByRole("button", { name: /Candidate 1 passed 1.25×/ }).waitFor();
await page
  .getByRole("button", { name: "New conversation", exact: true })
  .click();
await page
  .getByRole("button", { name: "model.py", exact: true })
  .first()
  .click();
const editor = page.getByRole("textbox", { name: "PyTorch reference code" });
await editor.fill("def reference(x):\n    return x");
assert.equal(
  await page.evaluate(() => localStorage.getItem("kb-code")),
  "def reference(x):\n    return x",
);
await page.getByRole("button", { name: "Run settings", exact: true }).click();
await page.getByLabel(/Input shapes/).fill("0, 10");
await page
  .getByRole("button", { name: "Save configuration", exact: true })
  .click();
assert.equal(
  await page
    .getByRole("button", { name: "Close settings", exact: true })
    .isVisible(),
  true,
);
await page.getByRole("button", { name: "Close settings", exact: true }).click();
await page.getByRole("button", { name: "Dismiss error", exact: true }).click();
await page.evaluate(() => localStorage.removeItem("kb-code"));
await page.reload();
await page.getByText("Backend connected", { exact: true }).waitFor();
await page.setViewportSize({ width: 390, height: 844 });
await page.evaluate(() => {
  scrollTo(0, 0);
  document.querySelector(".conversation").scrollTop = 0;
});
assert.equal(
  await page.evaluate(() => document.documentElement.scrollWidth),
  390,
);
await page.screenshot({
  path: ".impeccable/review/mobile.png",
  fullPage: true,
});
assert.deepEqual(failures, []);
await writeFile(
  ".impeccable/review/verification.json",
  JSON.stringify(
    {
      passed: true,
      checks: [
        "desktop render",
        "390px mobile render without overflow",
        "account login request",
        "three-shape run creation",
        "kernel generation response",
        "candidate evaluation display",
        "source persistence",
        "invalid shape validation",
      ],
      mockedBackend: true,
      consoleErrors: failures,
    },
    null,
    2,
  ),
);
console.log(
  "Passed: desktop/mobile layout, login, generation, evaluation, persistence, validation. Backend requests mocked; no live GPU execution.",
);
await browser.close();
