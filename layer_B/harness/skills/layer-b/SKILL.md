---
name: layer-b
description: Run the Layer B trace-to-fix feedback loop with human review.
---

Use the kernelbench.layer-b workflow to inspect failure clusters, diagnose redacted evidence, propose configuration changes and run deterministic replay. Never use sealed passing cases for diagnosis or patch generation. Stop at the review stage. A human must inspect and decide through the Layer B CLI or API. Never approve on behalf of the reviewer.

