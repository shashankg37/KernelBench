---
name: KernelBench copilot
description: A dark, compact workspace for GPU kernel optimization.
colors:
  primary: "#c7e99a"
  primary-hover: "#d7f4b4"
  primary-ink: "#223017"
  assistant: "#7552a9"
  assistant-ink: "#e9daff"
  canvas: "#151615"
  chrome: "#191b18"
  editor: "#1b1e19"
  copilot: "#20221e"
  panel-border: "#33382f"
  line: "#2c2f2b"
  text: "#e8e9e5"
  muted: "#959992"
  secondary: "#24291f"
  secondary-ink: "#c8d1be"
  field: "#161c12"
  field-border: "#49573c"
  field-ink: "#dbe9ce"
  context: "#303c26"
  context-ink: "#becfac"
  selected: "#2a3224"
  selected-ink: "#e4ecd9"
  error-ink: "#edc0a3"
typography:
  headline:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "27px"
    fontWeight: 550
    lineHeight: 1.3
    letterSpacing: "-0.8px"
  title:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "23px"
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: "-0.65px"
  body:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "11px"
    lineHeight: 1.9
  label:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "11px"
    fontWeight: 500
  code:
    fontFamily: "JetBrains Mono, monospace"
    fontSize: "11px"
    lineHeight: "23px"
    letterSpacing: "-0.15px"
rounded:
  chip: "4px"
  control: "5px"
  button: "6px"
  composer: "8px"
  panel: "9px"
spacing:
  compact: "8px"
  control: "12px"
  inset: "14px"
  gutter: "20px"
  section: "24px"
  roomy: "30px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.button}"
    padding: "9px 12px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.secondary-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.button}"
    padding: "9px 12px"
  button-icon:
    textColor: "#969d90"
    rounded: "{rounded.control}"
    width: "27px"
    height: "27px"
  field:
    backgroundColor: "{colors.field}"
    textColor: "{colors.field-ink}"
    rounded: "{rounded.control}"
    padding: "11px"
  context-chip:
    backgroundColor: "{colors.context}"
    textColor: "{colors.context-ink}"
    rounded: "{rounded.chip}"
    padding: "3px 5px"
  editor-panel:
    backgroundColor: "{colors.editor}"
    rounded: "{rounded.panel}"
  copilot-panel:
    backgroundColor: "{colors.copilot}"
    rounded: "{rounded.panel}"
  navigation-selected:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.selected-ink}"
    rounded: "{rounded.control}"
    height: "36px"
---

# Design System: KernelBench copilot

## Overview

**Creative North Star: "Operate"**

The shipped interface presents an operating workspace: compact controls, persistent code context, and an assistant conversation in adjoining dark panels. Olive-tinted neutrals connect the editor, navigation, and copilot. Lime marks executable actions; a purple avatar identifies the assistant.

This records the reference-led React implementation in `src/styles.css` and `src/main.tsx`, with the dark copilot commitment in `PRODUCT.md`. It is a scan of the built system, with no generated comp or pre-implementation seed. The workspace composition is an observed surface pattern, not a requirement for every future screen.

**Key Characteristics:**

- Olive near-black surfaces with thin borders.
- Compact sans-serif controls paired with monospaced code.
- Lime actions and purple assistant identity.
- Flat workspace panels with shadows reserved for overlays.

## Colors

Muted olive neutrals keep long technical sessions calm while the primary accent remains clearly actionable.

### Primary

- **Lime:** primary buttons, the send action, caret, and keyboard focus.
- **Light lime:** primary button hover.
- **Deep olive ink:** dark text inside the lime action.

### Secondary

- **Assistant purple:** the assistant avatar, with pale lavender icon ink. Related lavender shades mark Python keywords and numbered plan markers.

### Neutral

- **Canvas:** the page background beneath the workbench.
- **Chrome:** top navigation and file sidebar.
- **Editor / Copilot:** adjoining panel fills; the conversation surface is slightly lighter.
- **Panel border / Line:** panel boundaries and chrome dividers.
- **Text / Muted:** inherited interface text and subordinate neutral content. Local supporting text also uses olive-tinted variations.
- **Field / Field border / Field ink:** settings and account controls.
- **Context / Selected:** attached-file chips and selected navigation.
- **Error ink:** warm peach messages, paired with a dark warm surface.

**The Action Accent Rule.** Use lime for primary actions and focus; retain purple for assistant identity and the implemented code accents.

## Typography

**Headline and Body Font:** DM Sans (sans-serif fallback).
**Code Font:** JetBrains Mono (monospace fallback).

DM Sans gives compact controls a soft, readable character. JetBrains Mono differentiates source code, terminal output, and input shapes. There is no separate display face or proportional modular scale.

### Hierarchy

- **Headline:** workspace heading; the frontmatter records its desktop treatment. It reduces to (22px) on small screens.
- **Title:** copilot introduction; it changes to (21px) at the compact desktop breakpoint and (25px) on small screens.
- **Body:** assistant prose; small screens increase it to (12px).
- **Label:** compact action labels. Supporting metadata currently varies from (8px) to (12px); the smallest text is not a general-purpose body scale.
- **Code:** editor source; large desktops increase to (12px), small screens reduce to (10px) with a (22px) line height. Terminal output is denser at (9px/21px), becoming (8px/19px) on small screens.

**The Code Voice Rule.** Keep code, terminal text, and input shapes monospaced; use DM Sans for controls and conversation.

## Layout

The desktop shell has a full-width top bar (66px), a file sidebar (220px), and a flexible workbench padded (34px 30px 0). Its editor and copilot use a two-column grid: flexible editor plus a copilot constrained between (325px) and (385px), separated by a (20px) gutter. Panel minimum height is (650px); the grid's viewport-relative maximum is `calc(100vh - 250px)`.

At widths of at least (1550px), the sidebar becomes (235px), copilot (420px), gutter (26px), and horizontal workbench padding (46px). At or below (1150px), the sidebar becomes (185px), copilot (325px), and gutter (14px). At or below (900px), the sidebar hides and a file button reveals a fixed overlay (230px wide).

At or below (680px), panels stack editor first, copilot second, with an (18px) gap and (12px) horizontal workbench inset. The editor is (510px) tall; the copilot ranges from (650px) to (820px). The top bar reduces to (58px), settings fill the width, and footer metadata wraps. Code and conversation have their own overflow regions.

The spacing vocabulary is deliberately compact, with repeated small control gaps and larger section insets rather than a rigid universal multiplier.

## Elevation & Depth

Workspace panels are flat: tonal fills, thin borders, and active-tab rules convey structure. Shadows appear on temporary overlays: settings uses `-12px 0 60px #0004`; the revealed file sidebar uses `15px 0 40px #0008`. Settings also dims the workspace with a translucent near-black scrim.

**The Flat Workspace Rule.** Use borders and tonal separation for resting workspace panels; reserve the implemented soft shadows for overlays.

## Shapes

Controls have gently curved corners; chips are tighter than buttons, and containing panels are slightly rounder. The frontmatter records the repeated radii. Panel edges clip their internal headers and content. Avatars and status dots use circles; assistant avatars use rounded squares. The introductory assistant symbol has a larger (12px) corner radius. Fine single-pixel borders provide the main geometry.

## Components

### Buttons

Compact, direct controls. Primary and secondary buttons share padding and label type. Secondary buttons carry a thin olive border; hover lightens their fill and border. Icon controls are square with a muted default and olive hover fill. Keyboard focus uses a lime outline (2px) offset by (3px); disabled controls fade to half opacity and use a waiting cursor.

### Chips

Attached-file chips use a dark olive fill, thin border, compact padding, and file icon. The composer chip is an actionable link to the reference file. The larger attachment row includes a context status and checkmark.

### Cards / Containers

Editor and copilot share their outlined, clipped panel shape but differ in fill. The editor contains tabs, path, scrollable code, footer, and terminal/results. The copilot contains a fixed header, scrolling conversation, and bottom composer. Internal padding belongs to these regions rather than a universal card inset.

### Inputs / Fields

Settings fields use dark fills, olive strokes, and readable light text. Shapes use the code face. Account inputs use matching geometry and lime focus. The composer is a larger rounded container with a border shift on focus and a compact lime send button. Errors use warm text, a warm dark fill, and a thin warm border.

### Navigation

The file list uses compact full-width rows and a dark olive selected fill. Editor tabs identify selection with a pale lime top rule; terminal/results selection uses a bottom rule. The sidebar becomes an explicitly revealed overlay at the tablet breakpoint.

### Code and Conversation

Syntax uses lavender keywords, olive strings, subdued green comments, and warm numeric literals. Editable reference code overlays an input on its highlighted rendering; generated source remains a readable code block. Conversation roles use avatar shape and labels, with fine dividers between later messages. The composer keeps its reference-file context visible.

Buttons and the composer border transition over (0.15s). Busy icons rotate over (1s); reduced-motion preference disables transitions and rotation.

## Do's and Don'ts

### Do:

- **Do** preserve thin panel borders and tonal olive separation.
- **Do** keep primary actions and visible keyboard focus lime.
- **Do** use monospaced type for code and terminal content.
- **Do** retain the stacked mobile panels and revealed file navigation.

### Don't:

- **Don't** add resting shadows to the flat workspace panels.
- **Don't** replace assistant purple with the primary action color.
- **Don't** propagate tiny metadata sizing into conversation body text.

Not canonized or repaired: the prompt-suggestion eyebrow and very small metadata remain implementation defects, not reusable typography guidance. The editor input also suppresses its focus outline; this exception is not a future field rule. Source repairs are outside this documentation pass.
