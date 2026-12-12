# KernelBench frontend design

This document describes the static frontend currently shipped in KernelBench. The interface adapts an authorized [Lightning AI](https://lightning.ai/) visual reference to a GPU kernel optimization workbench. Implementation files are the source of truth if a value here differs from the page.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Explain the PyTorch-to-Triton workflow and present an illustrative product preview. |
| `/sign-in/` | Show the authentication entry point and a local email form preview. |
| `/workbench/` | Create runs, generate Triton candidates, inspect GPU evidence, approve, and replay. |

The landing page remains an overview and links to the connected workbench. Sign-in controls show preview feedback; they do not authenticate or call the backend.

## Visual system

- **Mood:** Dark, technical, and spacious. A green horizon supports the centered hero and compact product window. Workflow tiles retain their purple animation.
- **Brand:** Purple geometric mark, white `KernelBench` wordmark. Use the same treatment in the header, footer, and sign-in header.
- **Colors:** Landing background `#030303`; sign-in background `#080808`; primary text white or `#FAFAFA`; purple `#B389F0`; lavender `#D0B6F6`; sign-in border `#292929`; muted sign-in text `#C8C8C8`. Primary actions use a cyan-to-lavender gradient.
- **Typography:** Inter variable with Roboto and sans-serif fallbacks. Large, light headings pair with smaller, firmer controls. Monospace labels distinguish workflow metadata and product preview details.
- **Surfaces:** Thin dark borders, modest rounding on tiles, pill buttons on sign-in, and restrained glows around hero art and calls to action.

Landing rules live in `_astro/inter-latin-variable.r7OIKcdD.css`, `_astro/index.CfSHF9Np.css`, and `_astro/Layout.WApa9tE_.css`. Sign-in tokens live in `sign-in/sign-in.css`; `kernelbench-overrides.css` sizes the footer wordmark.

## Landing page

1. **Sticky header:** 56px high, with 24px horizontal inset. Brand left, desktop navigation centered, Log in right. Narrow screens place other navigation under a menu button.
2. **Hero (`#top`):** Centered promise and supporting copy with a product preview over an animated horizon.
3. **Workflow (`#workflow`):** Eight numbered tiles for operator input, Triton drafting, screening, correctness, GPU timing, refinement, code review, and Playbook evaluation.
4. **Benchmark (`#benchmark`):** The terminal sits over the left side of the purple hex grid. The four GPU options highlight 42, 78, 114, or 150 cells. Highlights spread from left to right and pulse across columns.
5. **Approval (`#approval`):** Four rotating glyph models below the Candidate Review heading reveal project details on hover and keyboard focus. Touch layouts show the captions directly.
6. **Closing action (`#get-started`):** A pill button opens the workbench above a field of pulsing violet squares.

The lower landing page draws from the [Modal homepage](https://modal.com/). The four glyphs use a local canvas renderer to recreate the look and reveal KernelBench captions. The benchmark and closing graphics reference Modal's Functions and Sandboxes sections. All of these animations respect reduced motion.

The reference-logo strip and customer-story carousel were removed intentionally. Do not restore them or add a `#replay` section as part of routine frontend work.

## Sign-in page

Above 899px, a centered panel is at most 1120px wide and at least 640px tall. The left side explains the workflow. A 401px provider column sits to the right behind a 1px divider. At 899px and below, the left side and panel border disappear, leaving a centered provider stack.

The provider view is at most 302px wide. Email is the gradient primary button; Google, GitHub, and SSO are outlined pills. The email form has visible labels, a back button, a 40px input, and browser validation. The page header has the KernelBench wordmark and a small product descriptor. The reference artwork strip is absent.

## Responsive behavior and motion

- Landing layout changes near 1200px, 900px, 800px, and 600px; header behavior changes near 820px and 480px. Follow the component CSS when editing a breakpoint.
- Hero art scales to the viewport; tiles and split sections reflow on narrow screens. Keep navigation and copy free of horizontal overflow.
- The horizon, hero preview, feature art, menu panels, and closing light use bundled animations. Preserve the existing reduced-motion rules when changing effects.
- Keep visible keyboard focus and semantic labels on controls. Sign-in also has a `prefers-reduced-motion` rule.

## Implementation map

| Path | Role |
| --- | --- |
| `index.html` | Landing structure, copy, and section anchors. |
| `kernelbench-logo.svg`, `sign-in/mark.svg` | Wordmark and geometric mark. |
| `_astro/` | Bundled styles, scripts, fonts, and illustration assets. |
| `reference-media/`, `media/`, `favicon/` | Local visual and browser assets. |
| `nav-menu.txt`, `nav-menu-mobile.txt` | Navigation panel markup. |
| `site.js` | Local navigation behavior. |
| `sign-in/index.html`, `sign-in/sign-in.css`, `sign-in/sign-in.js` | Sign-in page and preview interactions. |

The `_astro` files are compiled reference assets. Prefer a small, named local override for new branding or layout changes over broad edits to minified bundles. The visual source also included the [Lightning AI sign-in page](https://platform.lightning.ai/sign-in); the live site is not needed to run this preview.

## Local review

From the repository root, run `python -m http.server 4173 --bind 127.0.0.1`, then open `http://127.0.0.1:4173/` and `/sign-in/`. After UI changes, check a desktop and narrow mobile width, both routes, anchor destinations, keyboard focus, and reduced-motion behavior.

## Connected workbench

Use `python server.py --backend http://127.0.0.1:8766 --port 4174` for the connected frontend; a plain static server cannot forward its `/api` requests. The workbench uses the KernelBench wordmark, local Inter font, `#080808` ground, restrained borders, purple primary actions, lavender links and focus rings, and green/red gate states from the incumbent visual system. It stacks the reference, generation, source, evidence, review, and replay sections on narrow screens.

The inline generation action calls Agnes 3.0 Flash through the backend and records the response in the run ledger. Generated source is never executed in the browser or trusted API process. Candidate gates, GPU correctness and timing results, and reviewer decisions remain separate steps. Expandable source and event evidence, explicit loading/error states, native labels, and keyboard focus support review. Generation disables when model access is unavailable or the iteration budget is exhausted.

Live verification covered PyTorch input, real model generation, real Tesla T4 results, test approval, replay, and reload persistence. Desktop and narrow mobile inspections retained this project's KernelBench branding. The [saved result](artifacts/model-flow-results.md) distinguishes the one GPU-verified generated candidate from unverified alternatives.

## Dashboard and workspace

The dashboard home at `/workbench/dashboard.html` uses a pitch-black background, local Inter, purple actions and green verified states. Recent Optimization Activity leads the page, with four interactive system metrics, GPU runner status, Playbook improvements and retained failure history. `/workbench/runs.html` contains the complete ledger run list with search, status filters and sorting. Both read `/api/overview`, refresh every 30 seconds while visible, and label saved session snapshots explicitly when offline. Verified kernels count candidates whose latest evaluation passed. Average speedup averages their measured shape speedups; correctness uses the latest completed verification checks per candidate. Missing measurements display a dash. Hover elevation and staggered entrances respect reduced-motion preferences. The GPU panel uses the user-selected local NVIDIA board image (`_astro/hgx_h100_sxm5_png-600x600_2jyFCn.webp`) without a visible caption, decorative orbit, or animation. Configured hardware is labeled independently and utilization is not fabricated. The Studio-style view at `/workbench/studio.html?run=<id>` uses a top breadcrumb, activity rail, file explorer, editor, terminal ledger, status bar, and right-side run assistant. It reads actual run source, candidates, evaluations, approvals, and events. Run mutations remain in `/workbench/`.

The public [Lightning AI Studio workspace documentation](https://lightning.ai/docs/platform/build/ai-studio) supplied the editor layout, and [Studio setup documentation](https://lightning.ai/docs/platform/build/ai-studio/start-and-stop-studio) supplied dashboard context. The supplied [platform URL](https://platform.lightning.ai/) redirects to sign-in without an account, so authenticated layouts could not be captured directly. This is an evidence-based adaptation for KernelBench, not a claim of pixel-identical reproduction of private screens.
