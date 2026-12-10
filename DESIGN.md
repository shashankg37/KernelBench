# AgnesAI frontend design

## Lightning AI reference

Firecrawl retrieved the [public landing page](https://lightning.ai/) and [sign-in page](https://platform.lightning.ai/sign-in). The landing page was inspected using a full-page desktop capture and a 360px mobile first viewport. Public HTML and stylesheets supplied the motion evidence.

| Area | Observed reference |
| --- | --- |
| Color | Dark ground `#030303`, text `#FAFAFA`, purple primary `#B389F0`, lavender accent and links `#D0B6F6`, green secondary `#66D180`. Sign-in scrape returned a dark `#080808` ground and purple `#B45AFF`. Values come from Firecrawl’s branding analysis. |
| Type and controls | Inter throughout. Firecrawl reported a 50px H1, 38px H2, 16px body, 4px spacing unit, and 8px radius for its sampled button. Treat sizes as sampled values. |
| Desktop layout | Top navigation, centered hero, product window over a luminous horizon, product selector, logo strip, illustrated capability grid, hardware feature, customer story carousel, testimonials, final CTA, and grouped footer. |
| Mobile layout | The header keeps the logo and Log in link visible and groups the rest under a menu button. The centered headline wraps to three lines. The product window scales to the viewport, with the product selector immediately below and the partner marquee farther down. |
| Motion | Public CSS declares hero blink, dots, and flow keyframes, a logo marquee, a scrolled header, and direction-aware menu transitions. Public markup includes eight muted looping feature videos and carousel controls. |
| Image sources | [Logo](https://lightning.ai/_astro/logo-no-subline.Doseoaoh.svg), [social preview](https://lightning.ai/media/social-preview-2026.png), [example feature loop](https://media.lightning.ai/lai-optimized/feature-cards/LAI_journey_outline1.webm). These links document the reference. |
| Main routes | Products links to `/models`, `/agents`, `/infrastructure`, and `/open-source`. Solutions links to `/enterprise`, `/academia`, `/frontier-labs`, and `/startups`. Resources links to `/customers`, `/docs`, `/blog`, and `/security-incident`. The header also links to `/pricing`, `/careers`, and the [platform app](https://platform.lightning.ai/). |
| Sign-in | Separate platform hostname. The public page exposes email, Google, GitHub, and SSO options. |

### Motion timings

| Pattern | Public stylesheet evidence |
| --- | --- |
| Hero indicators | [Homepage CSS](https://lightning.ai/_astro/index.CfSHF9Np.css) declares infinite flow (0.8s linear), blink (1.1s ease-in-out), and dots (1.2s ease-in-out). |
| Marquees | The homepage partner marquee repeats every 24s with linear timing. The [shared CSS](https://lightning.ai/_astro/inter-latin-variable.r7OIKcdD.css) declares a separate 60s linear contact-logo loop and a scroll-linked header animation. |
| Navigation panels | [Menu CSS](https://lightning.ai/_astro/NavMenuPanels.DbRKNLsG.css) defines directional entry and exit keyframes with 120ms and 220ms durations. |
| Customer stories | [Case study CSS](https://lightning.ai/_astro/CaseStudies.RRhxmpvA.css) declares smooth scrolling. |

### Attached screenshot index

| Images | Visible state |
| --- | --- |
| 1–3 | The Models, Agents, and Infrastructure tabs show a code workspace, a node graph, and a terminal respectively. The purple horizon remains behind the changing product preview. |
| 4–5 | The partner logos sit between the preview and the eight capability tiles. The tiles use dark borders and purple rendered illustrations. |
| 6 | The hardware feature pairs left-aligned copy with an angled GPU and rack illustration. |
| 7–9 | Customer stories form a horizontal card row with arrow controls. A separate testimonial row sits above the enterprise capability grid. |
| 10 | The footer uses a purple light band at the top, followed by a dark area with a wordmark, link columns, and social links. |

The stills establish layout and alternate tab states. They do not establish timing, autoplay, or hover triggers.

### Desktop runtime observations

In Chrome at 1440px, the page initially reported the scroll-linked header animation and 24-second logo marquee. It rendered one canvas. All eight feature videos had looping enabled and began paused without a loaded source. The first feature video loaded and began playing after it was brought into view.

Firecrawl’s live browser measured 300ms background and color transitions on the hero selector buttons and 350ms transitions on their inner indicators. It observed animated paths in the Agents preview and a blinking indicator in the Infrastructure preview. The eight feature videos played while the grid was in view and paused when the browser scrolled away. Carousel arrows use 200ms border and color transitions. A separate Chrome capture with reduced motion enabled still listed the header and marquee animations; that check did not cover every section.

This inventory covers the two public entry points and visible homepage navigation. Mobile evidence covers the first viewport. Authenticated routes and a complete inventory of runtime effects remain outside the captured evidence.

## Local implementation

[The landing page](index.html) uses the authorized public reference’s Inter font, layout, illustrations, and animation code. Its copy follows the AgnesAI PRD: PyTorch input, Triton generation, correctness checks, GPU benchmarks, refinement, replay, Playbook evaluation, and human review. The hero and hardware selector are illustrative. Reference logos and art are retained as part of the requested design, and the result cards describe planned workflow behavior.

The compiled frontend lives in `_astro/`, the copied media in `reference-media/`, and the navigation fragments in `nav-menu.txt` and `nav-menu-mobile.txt`. The source animation bundles drive the WebGL horizon, hero previews, logo strip, feature videos, carousel, and closing light sweep. WebGL and the browser’s reduced motion setting affect which effects are visible.

The product navigation leads to PRD sections on the landing page. Both workbench calls to action and Log in open the existing AgnesAI sign-in preview. The static preview has no connected authentication, run execution, or contact submission.

| Route | Purpose |
| --- | --- |
| `/` | AgnesAI overview styled with the Lightning AI reference. |
| `/#workflow`, `/#benchmark`, `/#replay`, `/#approval` | PRD workflow sections on the landing page. |
| `/sign-in/` | Email form with browser validation and preview feedback. No request is sent. |

Run locally from this folder with `python -m http.server 4173 --bind 127.0.0.1` and open [http://127.0.0.1:4173/](http://127.0.0.1:4173/).

The original capture was checked against the live reference in Chrome at 1440px and 390px before the PRD copy pass. The copy pass kept the element structure, classes, inline styles, and visual asset references.

## Sign-in page

[AgnesAI sign-in](sign-in/index.html) uses the [Lightning AI sign-in reference](https://platform.lightning.ai/sign-in). The 1120 × 640 desktop panel, 401px provider column, Inter type, dark surface, pill buttons, gradient, provider icons, follow the public page. The mobile layout centers the provider stack and hides the overview panel. The product copy and links point to AgnesAI. The branded wordmark uses a smaller AI suffix, and the reference artwork strip is removed.

Email opens a local preview form with browser validation. Google, GitHub, and SSO show local availability messages. The preview makes no authentication requests and omits the reference site’s cookie and browser verification widgets. Chrome checks at 1440px, 390px, and 320px verified layout, keyboard focus, route links, reduced motion, and the absence of authentication requests.
