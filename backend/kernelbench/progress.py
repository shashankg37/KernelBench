from __future__ import annotations

from time import monotonic
from uuid import uuid4


class EvaluationProgress:
    def __init__(self, ledger, run_id, candidate_id):
        self.ledger, self.run_id, self.candidate_id = ledger, run_id, candidate_id
        self.attempt_id = uuid4().hex
        self.active = {}
        self.finished = False
        self.emit("evaluation", "running")

    def emit(self, stage, state, key=None, shape=None, elapsed_seconds=None):
        if stage not in {"evaluation", "provisioning", "preparing", "compiling", "correctness", "benchmarking"}:
            return
        if state not in {"running", "completed", "failed", "skipped"}:
            return
        key = key or stage
        if state == "running":
            self.active[key] = (stage, monotonic(), shape)
        elif key in self.active:
            _, started, _ = self.active.pop(key)
            if elapsed_seconds is None:
                elapsed_seconds = monotonic() - started
        payload = {"attempt_id": self.attempt_id, "candidate_id": self.candidate_id,
                   "stage": stage, "key": key, "state": state, "shape": shape,
                   "elapsed_seconds": elapsed_seconds}
        self.ledger.append(self.run_id, "evaluation.progress", payload)

    def finish(self, failed=False):
        if self.finished:
            return
        self.finished = True
        for key, (stage, _, shape) in list(self.active.items()):
            self.emit(stage, "failed" if failed else "completed", key=key, shape=shape)
