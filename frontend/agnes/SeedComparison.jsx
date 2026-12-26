import React from "react";
import { seedStatistics, checkTotals } from "./report-data";

export default function SeedComparison({ rows }) {
  return (
    <figure className="seed-comparison">
      <figcaption>
        Pass rate across replay seeds · baseline / patched
      </figcaption>
      {rows.map((row) => (
        <div className="seed-row" key={row.seed}>
          <strong>Seed {row.seed}</strong>
          <div className="seed-bars">
            <div>
              <span
                className="baseline-bar"
                style={{
                  width: Math.max(0, Math.min(100, row.baseline)) + "%",
                }}
              />
              <small>Baseline {row.baseline.toFixed(1)}%</small>
            </div>
            <div>
              <span
                className="patched-bar"
                style={{ width: Math.max(0, Math.min(100, row.patched)) + "%" }}
              />
              <small>Patched {row.patched.toFixed(1)}%</small>
            </div>
          </div>
        </div>
      ))}
    </figure>
  );
}
export function SeedStats({ rows }) {
  return (
    <div className="stats">
      {["baseline", "patched"].map((key) => {
        const s = seedStatistics(rows.map((row) => row[key]));
        return (
          s && (
            <span key={key}>
              {key}: mean {s.mean.toFixed(2)}% · std {s.std.toFixed(2)} pp · min{" "}
              {s.min.toFixed(1)}% · max {s.max.toFixed(1)}%
            </span>
          )
        );
      })}
    </div>
  );
}
export function DeterministicChecks({ dataset }) {
  const baseline = checkTotals(dataset, "baseline"),
    patched = checkTotals(dataset, "proposed");
  const names = {
    expected_tool: "Expected tool called",
    argument_schema: "Arguments valid against schema",
    required_fields: "Required answer fields",
    step_limit: "Steps under configured cap",
    exact_match: "Exact-match evidence",
  };
  const format = (count) =>
    count?.total
      ? `${count.pass} / ${count.fail} (${((count.pass / count.total) * 100).toFixed(1)}%)`
      : count
        ? "Not applicable"
        : "Counts not recorded";
  return (
    <table>
      <thead>
        <tr>
          <th>Deterministic check</th>
          <th>Baseline pass / fail</th>
          <th>Patched pass / fail</th>
        </tr>
      </thead>
      <tbody>
        {Object.entries(names).map(([key, label]) => (
          <tr key={key}>
            <td>{label}</td>
            <td>{format(baseline[key])}</td>
            <td>{format(patched[key])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
