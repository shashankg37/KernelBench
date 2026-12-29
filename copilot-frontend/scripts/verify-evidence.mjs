import { chromium, expect } from "@playwright/test";

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const run = {
    run_id: "run-evidence-test", status: "finished_with_candidate",
    spec: { operator_id: "relu-test", reference_code: "def reference(x): return x", shapes: [{ shape: [128], seed: 1 }], dtype: "fp32", iteration_budget: 1 },
    candidates: [{ candidate_id: "candidate-1", code: "def kernel(x): return x", gate: { passed: true }, evaluations: [{ status: "passed", gpu_name: "Test GPU", results: [{ shape: [128], passed: true, checks: [{ passed: true }], baseline: { median_ms: 2 }, candidate: { median_ms: 1 }, speedup: 2 }] }] }],
    events: [{ event_id: 1, event_type: "run.created", created_at: "2026-01-01T00:00:00Z", data: { marker: "ledger-payload" } }],
  };
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path.endsWith("/overview") ? { runs: [{ run_id: run.run_id, operator_id: "relu-test", status: run.status, best_speedup: 2 }] } : path.endsWith("/health") ? { status: "ok" } : run });
  });
  await page.goto(process.env.KERNELBENCH_FRONTEND_URL ?? "http://127.0.0.1:5181/");
  await page.getByRole("button", { name: /relu-test/ }).click();
  await expect(page.getByRole("heading", { name: "Run evidence & ledger" })).toBeVisible();
  await expect(page.getByText("Test GPU")).toBeVisible();
  await expect(page.locator(".evidence-page td").getByText("2.00×")).toBeVisible();
  await page.getByText("run.created").click();
  await expect(page.getByText("ledger-payload")).toBeVisible();
  await page.getByRole("button", { name: "Back to workspace" }).click();
  await expect(page.getByRole("heading", { name: "Make every cycle count." })).toBeVisible();
  console.log("Run evidence and ledger UI passed");
} finally { await browser.close(); }
