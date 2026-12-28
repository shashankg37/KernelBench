# Restored workbench pages

The Overview component was restored from f35203d, the version immediately before the beginner workflow consolidation.

The sidebar now contains Overview, New optimization, My runs, Candidates & Evaluation, Workspace, and Playbook. Candidates & Evaluation groups two existing routes with persistent run-aware tabs.
- /workbench/candidates presents Candidates & Review.
- /workbench/evaluation presents Evaluation & Benchmarks.
- /workbench/studio remains the full Workspace.

The hover icon rail, branding visibility, custom dropdowns and recent setup improvements remain unchanged. API link generation once again respects the requested evaluation route.

Verification includes frontend build, API tests, restored workflow browser checks for creation, generation retry, GPU retry, approval, comparison, evaluation tabs, selected-run navigation, restored dashboard sections, and three viewport sizes. Workspace file selection and benchmark export checks also pass. Browser tests use simulated API responses and saved evidence.

This restoration supersedes the four-destination and unified-run descriptions in the earlier beginner workflow report. Backend source, server configuration and database were not changed.

## Candidate page layout update

Candidates & Review displays every candidate grouped by generation round, with three cards side by side on desktop and stacked cards on narrower screens. Each card retains its own GPU evaluation action and gate eligibility.

The candidate view no longer contains the run summary/refresh row, the baseline source block, or the redundant bottom evaluation link. The top view tabs remain available. Manual submission is always expanded.

The Evaluation & Benchmarks view retains its summary, refresh control, baseline source, candidate selector and comparison tools.

The candidate-grid browser test verifies all requested removals, three-column alignment, editor visibility, individual evaluation endpoint payloads, manual submission payload, mobile overflow and unchanged evaluation controls using simulated responses. No live GPU job is launched.

## Candidate layout refinement

The generation banner is replaced by a Generate 3 candidates action beside the page title. Unavailable generation and exhausted budgets retain a short explanation.

Candidate code editors are shown without an enclosing tile. Strategy explanations appear below each editor, followed by source-gate findings and the individual GPU action. The redundant latest-evaluation status line is removed from this view.

Manual submission now opens from a styled button with aria-expanded and aria-controls. The collapsed form preserves draft input while hidden. This supersedes the always-expanded behavior above.

The candidate-grid regression verifies button placement, tile removal, strategy position and wrapping, status-line removal, manual form toggle and draft retention, submission payloads and responsive layout. Existing restored workflow checks continue to pass.

## Compact evaluation update

Evaluation & Benchmarks no longer displays the standalone baseline source block, run summary/refresh row, recommendation sentence or candidate leaderboard. Candidate selection and source comparison remain available.

The per-shape table contains Shape, Baseline ms, Candidate ms and Speedup. Correctness remains visible in the result summary and approval eligibility is unchanged. The selected result tile occupies half its previous desktop width, with compact table cells and spacing. It expands to the available width below 1050 pixels.

The evaluation-compact browser test verifies all removals, table columns, measured width ratios, mobile overflow, correctness summary, approval payload and report download with simulated API responses.

## Evaluation source and approval split

The selected candidate uses the full available review width, split into two equal columns on desktop. Candidate code is always visible on the left. The verdict, review actions, strategy, benchmark measurements and GPU action are on the right. This supersedes the half-width standalone tile.

Benchmark text and row spacing are enlarged. The recorded-evidence terminal is removed from the selected candidate view. Existing report export and standalone evidence replay remain unchanged.

Below 1050 pixels the columns stack. A legacy wrapping rule for verdict actions was corrected to prevent horizontal overflow on mobile. The evaluation regression verifies the two columns, visible code, removed evidence terminal, larger table text, mobile stacking, approval payload and report export. Candidate-grid, restored workflow and API tests pass with simulated API responses.

## Evaluation editor outside the tile

The baseline comparison control is removed. The candidate code editor is a standalone left column, outside the bordered approval/results tile on the right. Window controls are horizontally aligned at the editor's top-left. Their expand/restore action remains available.

The editor returns to its original height after closing expanded mode. The two columns stack on smaller screens. Updated browser checks cover control alignment, the transparent layout wrapper, source location, editor expansion/restoration, approval payload and report export.

## Matched editor and approval heights

The heading above the selected evaluation view now reads Candidate code, with the duplicate inner heading removed. The editor fills the height established by the approval/results tile on desktop. The layout adapts when switching between evaluated and unevaluated candidates. Editor expansion/restoration and stacked mobile layouts remain available.

The evaluation browser regression checks the single heading, matching top edges and heights, candidate switching and restoration after expanding the editor.

## GPU evaluation progress and result navigation

The gap above the evaluation summary is reduced to 12 pixels in the idle state. Successful individual GPU evaluations started from Candidates & Review navigate to Evaluation & Benchmarks with the run ID and tested candidate ID preserved. Evaluations started on the evaluation view refresh the measured result in place.

An expandable Working indicator shows the actual request status while an action or initial result load is pending. It uses a subtle shimmer and pulse with reduced-motion support. It does not invent backend execution steps or tool activity. The indicator remains visible across the evaluation-to-result transition and clears when data loads or an error occurs.

The asynchronous gpu-progress browser test delays evaluation and result responses separately. It checks the busy button, live progress indicator, reduced motion, redirect, selected candidate, idle summary spacing and recoverable request errors. Existing workflow, candidate-grid, evaluation and API tests also pass. Tests use simulated responses and do not launch GPU jobs.

## Detailed background request activity

The expandable Working indicator now lists actual frontend API requests with readable task names, request methods and paths, elapsed time, and running/completed/failed states. Completed rows remain visible while subsequent requests in the same operation are running.

Descriptions explain what each request is waiting for. The UI does not simulate internal compilation, GPU provisioning or benchmark stages because the existing API does not stream those stages. Request payloads, credentials and query strings are excluded from the activity records.

Unit tests verify real pending/completed/error transitions, immutable prior snapshots and payload/query exclusion. The delayed GPU browser test verifies the request row, running count, elapsed time, completed authentication step and pending result fetch, alongside redirect and failure recovery. Reduced motion remains supported. No backend source changes or live GPU jobs are needed for these tests.
