export type Candidate = {
  candidate_id: string;
  round_index?: number;
  code: string;
  strategy_note?: string;
  gate?: { passed?: boolean };
  evaluations?: { status: string; round_index?: number; gpu_name?: string; results?: { shape?: number[]; passed?: boolean; speedup?: number; baseline?: { median_ms?: number }; candidate?: { median_ms?: number }; checks?: { input_case?: string; passed?: boolean; max_abs_error?: number }[] }[] }[];
};
export type Run = {
  run_id: string;
  status: string;
  spec: {
    operator_id: string;
    reference_code: string;
    shapes: { shape: number[]; seed: number }[];
    dtype: string;
    iteration_budget: number;
  };
  candidates: Candidate[];
  events?: { event_id?: number; event_type: string; created_at?: string; data: Record<string, unknown> }[];
};
export type RunSummary = {
  run_id: string;
  operator_id: string;
  status: string;
  candidate_count: number;
  best_speedup: number | null;
};
const base =
  (import.meta as ImportMeta & { env: Record<string, string> }).env
    .VITE_API_BASE_URL || "/api";
export async function request<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? "GET" : "POST",
    credentials: "include",
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const data = await response
    .json()
    .catch(() => ({ detail: `Server returned ${response.status}` }));
  if (!response.ok)
    throw Object.assign(
      new Error(
        typeof data.detail === "string"
          ? data.detail
          : JSON.stringify(data.detail || data),
      ),
      { status: response.status },
    );
  return data as T;
}
