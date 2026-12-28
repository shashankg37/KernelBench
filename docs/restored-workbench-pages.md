# Restored workbench pages

The Overview component was restored from f35203d, the version immediately before the beginner workflow consolidation.

The sidebar now contains Overview, New optimization, My runs, Candidates & Evaluation, Workspace, and Playbook. Candidates & Evaluation groups two existing routes with persistent run-aware tabs.
- /workbench/candidates presents Candidates & Review.
- /workbench/evaluation presents Evaluation & Benchmarks.
- /workbench/studio remains the full Workspace.

The hover icon rail, branding visibility, custom dropdowns and recent setup improvements remain unchanged. API link generation once again respects the requested evaluation route.

Verification includes frontend build, API tests, restored workflow browser checks for creation, generation retry, GPU retry, approval, comparison, evaluation tabs, selected-run navigation, restored dashboard sections, and three viewport sizes. Workspace file selection and benchmark export checks also pass. Browser tests use simulated API responses and saved evidence.

This restoration supersedes the four-destination and unified-run descriptions in the earlier beginner workflow report. Backend source, server configuration and database were not changed.
