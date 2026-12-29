# Completion evidence

| User requirement | Authoritative evidence | Result |
| --- | --- | --- |
| Real conversational copilot | `live-verification.json`: real provider reply explaining ReLU, a follow-up turn, and model-prepared plan; backend chat/history tests | Passed |
| Understand current code | Existing CodeEditor publishes source context; browser fixture asserts the actual editor source was sent; live provider explains the open PyTorch operator | Passed |
| Run optimizations through existing backend | The real widget's Run optimization button started `run-90e893f0cce3`; persisted ledger confirms Harness claim, 3 generated candidates, all 3 passing verification across 3 shapes on Tesla T4 | Passed |
| Complete the workflow in the existing frontend | Browser followed the original run after a CSP restriction interrupted the test observer; terminal state and existing results-page navigation verified in `browser-run-verification.json`. The original run was observed rather than replaced. | Passed |
| Small corner assistant included in existing frontend | App.jsx mounts Copilot on existing authenticated workbench pages; desktop-collapsed, desktop-open, mobile-open and real-completed captures | Passed |
| No new frontend port | Existing frontend listener is 127.0.0.1:4174. Existing API uses 8765 on loopback and the private WSL interface. Port 5180 has no listener. | Passed |
| Code and workflow regressions | 96 backend tests passed; existing frontend build passed; browser widget interaction suite passed with no page errors | Passed |

The completed run is `finished_with_candidate`; its verified improvement is queued for human review, with zero automatic approvals. GPU results are real, not UI fixtures. Live progress before completion was covered by the relay unit test and widget fixtures; the resumed browser observation received the completed run's final SSE snapshot. These scopes are deliberately distinguished in the evidence.
