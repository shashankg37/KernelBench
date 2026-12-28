# Sys1 activation and live benchmark verification

Sys1 is enabled in the local `.env`, using the dedicated Harness route
`account-kernelbench-sys1`. The backend is running in Ubuntu WSL on port 8767,
with `KERNELBENCH_API_PORT=8767` so headless ranking reaches the same service.
The updated optimization plugin is installed in the Linux demo workspace.

## Live results

Run: `run-50d545ebc6c1`. Evidence: `sys1-ranking-e2e.json`.

Two manually supplied Triton implementations of `relu(x * 2 + 1)` were evaluated
through the real HTTP evaluation endpoint on Tesla T4 GPUs. Shapes were 1025,
65537, and 1048576, with random, zero, and large-magnitude inputs per shape.
Both candidates passed all nine checks: 18 passing checks in total.

| Candidate | Block | Median speedup | Recorded ordering |
| --- | --- | --- | --- |
| candidate-1055a1ce | 256 | 2.2909x | 1 |
| candidate-c130e25e | 1024 | 2.0573x | 2 |

The ordering is the **measured-speedup fallback**, not a successful Sys1 result.
Replay reproduces the saved candidates and their ranking evidence. The frontend
ranking helper applied to this live run produces the same order. Both Modal
sandboxes were polled after evaluation and returned terminal exit code 137 after
explicit termination; neither remains running.

No approval was created. A workflow credential's approval request returned HTTP
403; the signed-in human session remained valid and the approval list stayed empty.

## What prevents a successful native Sys1 result

1. A direct, minimal native `systemone` probe with the configured key returned
   HTTP 403, `insufficient_user_quota`, with a remaining balance of $0. No key
   is included in the saved report.
2. The newly saved decision account does not have a verified tariff. Harness
   correctly records `status=refused, reason=budget` before dispatch when pricing
   is unknown. The model catalog lists `agnes-sys1-1.0` with the `systemone`
   endpoint, but does not publish its tariff. The public pricing endpoint also
   returned HTTP 403. No price was invented and no budget protection was disabled.

The user said they will replenish quota later. The full objective remains
unverified until a real Sys1 result is recorded after benchmark evaluation.

## Implementation corrected during verification

The installed native adapter accepts `{state, questions}` and rejects chat-style
system/messages requests. Ranking now uses native score and probability
questions, normalizes priority to [0,1], records raw outcomes including refusals,
and leaves approval entirely manual. It sends measured per-shape timing and
numerical-error summaries with bounded source excerpts; the full evidence remains
in the ledger. A conservative source budget keeps small candidate pools inside
the configured decision model's byte-based context admission bound. The final live
request was 5,747 bytes, below the configured 8,192-byte admission window;
its recorded refusal remains the missing tariff.

## Resume

After funding the credential, configure the verified input/output USD-per-million
rates in Harness Settings, or use `scripts/configure-sys1.py` with
`--input-cost-per-million` and `--output-cost-per-million`. Native Sys1 admission
requires an output tariff of zero; a positive or unknown output tariff is refused.
Use `--replace-credential` if a different funded `AGNES_API_KEY` was saved in `.env`.
The script preserves an existing configured tariff when no rates are supplied.

Trigger fresh benchmark-to-ranking verification with:

```bash
/home/aman/.venvs/kernelbench/bin/python scripts/check-sys1-ranking.py \
  --run-id run-50d545ebc6c1 --reevaluate
```

The checker returns exit code 2 when only fallback was verified, rather than
claiming that a live Sys1 call succeeded. It saves evidence and leaves approvals
empty. Re-running without `--reevaluate` inspects saved evaluations without new
GPU work.

## Automated checks

- Backend suite: 60 passed, 1 PostgreSQL integration test skipped.
- Harness plugin: TypeScript compilation passed; 10 tests passed, including native
  payload shape, invalid scores, missing answers, and refused-call audit/fallback.
- Frontend ranking tests: 3 passed.
