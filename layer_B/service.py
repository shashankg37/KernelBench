"""Application service coordinating the trace-to-fix lifecycle."""
from pathlib import Path
from .models import Config, Trace, Decision, ReplayRequest, uid, now
from .storage import Store
from .traces import Redactor, cluster
from .integrations import integrations
from .agent import FAULTS
from .evaluation import evaluate

class Service:
    def __init__(self, path=None, ai=None, langfuse=None, sensitive_fields=(), offline=False):
        import os
        self.store = Store(path or os.getenv("LAYER_B_DB", str(Path(__file__).parent / "data" / "layer_b.sqlite3")))
        default_ai, default_lf = integrations()
        self.ai = ai or default_ai
        self.lf = langfuse if langfuse is not None else (None if offline else default_lf)
        fields = list(sensitive_fields) + [x.strip() for x in os.getenv("LAYER_B_SENSITIVE_FIELDS", "").split(",") if x.strip()]
        self.redactor = Redactor(fields)

    def register(self, agent_id, config):
        config.validate_config()
        with self.store.transaction():
            if any(a["id"] == agent_id for a in self.store.list("Agent")):
                return agent_id
            version = self.store.put("ConfigVersion", {"agent_id": agent_id, "number": 1,
                "config": config.model_dump(), "status": "baseline"})
            self.store.put("Agent", {"active_version": version}, id=agent_id, links=[(version, "baseline")])
        return agent_id

    def ingest(self, trace, publish=True):
        trace = self.redactor.trace(trace)
        self.store.get("Agent", trace.agent_id)
        with self.store.transaction():
            existing = {t["id"] for t in self.store.list("Trace")}
            if trace.trace_id in existing:
                return trace.trace_id
            step_ids = [self.store.put("TraceStep", s.model_dump()) for s in trace.steps]
            self.store.put("Trace", trace.model_dump(mode="json"), id=trace.trace_id,
                           links=[(x, "step") for x in step_ids] + [(trace.agent_id, "agent")])
        if self.lf and publish:
            try:
                self.lf.write_trace(trace)
            except Exception:
                with self.store.transaction():
                    self.store.put("SyncEvent", {"target": trace.trace_id, "operation": "trace", "status": "pending"})
        return trace.trace_id

    def traces(self, failed=False, slow=None):
        rows = self.store.list("Trace")
        return [r for r in rows if (not failed or r["execution_status"] == "failed")
                and (slow is None or sum(s["latency"] for s in r["steps"]) >= slow)]

    def retry_exports(self):
        if not self.lf:
            return {"retried": 0, "status": "local"}
        count = 0
        for event in self.store.list("SyncEvent"):
            if event["operation"] != "trace" or event["status"] != "pending":
                continue
            try:
                trace = Trace.model_validate(self.store.get("Trace", event["target"]))
                self.lf.write_trace(trace)
            except Exception:
                continue
            with self.store.transaction():
                self.store.update("SyncEvent", event["id"], {"target": event["target"],
                    "operation": "trace", "status": "synced"})
            count += 1
        return {"retried": count}

    def sync_traces(self, limit=100):
        if not self.lf:
            return {"source": "local", "imported": 0}
        try:
            rows = self.lf.list_traces(limit)
            imported = 0
            for row in rows:
                detail = self.lf.trace_detail(row["id"])
                agent_id = self.redactor.clean(detail.get("name") or "support")
                observations = detail.get("observations", [])
                steps = []
                for ob in observations:
                    meta = ob.get("metadata") or {}
                    if isinstance(meta, dict) and "step_type" in meta:
                        steps.append(meta)
                    elif isinstance(meta, dict) and "execution_status" in meta:
                        continue
                    else:
                        steps.append({"step_type": str(ob.get("type", "span")).lower(),
                            "step_name": ob.get("name") or "span", "input": ob.get("input"),
                            "output": ob.get("output"), "error": ob.get("statusMessage") if ob.get("level") == "ERROR" else None,
                            "latency": ob.get("latency") or 0, "tokens": 0, "cost": ob.get("calculatedTotalCost") or 0})
                if not steps:
                    continue
                from .models import Step
                trace = Trace(trace_id=detail["id"], agent_id=agent_id, timestamp=detail["timestamp"],
                    execution_status="failed" if any(s.get("error") for s in steps) else "success",
                    steps=[Step.model_validate(s) for s in steps])
                if not any(a["id"] == agent_id for a in self.store.list("Agent")):
                    self.register(agent_id, Config())
                # Imported traces are already in Langfuse.
                exists = any(t["id"] == trace.trace_id for t in self.store.list("Trace"))
                self.ingest(trace, publish=False)
                imported += int(not exists)
            return {"source": "langfuse", "imported": imported}
        except Exception:
            return {"source": "local", "imported": 0, "status": "remote_unavailable"}

    def clusters(self, sync=True):
        if self.lf and sync:
            self.sync_traces()
        traces = [Trace.model_validate({k:v for k,v in row.items() if k != "id"}) for row in self.traces(failed=True)]
        results = []
        # Keep different agents and their baselines separate.
        for agent_id in sorted({t.agent_id for t in traces}):
            for item in cluster([t for t in traces if t.agent_id == agent_id]):
                import hashlib, json
                cid = "cluster-" + hashlib.sha256(json.dumps([agent_id, item["step"], item["error_type"], sorted(item["trace_ids"])]).encode()).hexdigest()[:24]
                data = {**item, "agent_id": agent_id}
                with self.store.transaction():
                    if not any(c["id"] == cid for c in self.store.list("FailureCluster")):
                        self.store.put("FailureCluster", data, id=cid, links=[(t, "trace") for t in item["trace_ids"]])
                results.append({"id": cid, **data})
        return sorted(results, key=lambda x: -x["score"])

    def diagnosis_context(self, cluster_id):
        c = self.store.get("FailureCluster", cluster_id)
        evidence = {"step": c["step"], "error_type": c["error_type"],
                    "traces": [self.store.get("Trace", t) for t in c["trace_ids"][:3]]}
        return self.redactor.clean(evidence)

    def diagnose(self, cluster_id):
        d = self.ai.diagnose(self.diagnosis_context(cluster_id))
        return self.record_diagnosis(cluster_id, d)

    def record_diagnosis(self, cluster_id, d):
        from .models import Diagnosis
        self.store.get("FailureCluster", cluster_id)
        d = Diagnosis.model_validate(self.redactor.clean(d.model_dump()))
        with self.store.transaction():
            id = self.store.put("Diagnosis", self.redactor.clean(d.model_dump()),
                                links=[(cluster_id, "cluster")])
        return {"id": id, **self.redactor.clean(d.model_dump())}

    def proposal_context(self, diagnosis_id):
        from .models import Diagnosis
        d = Diagnosis.model_validate(self.store.get("Diagnosis", diagnosis_id))
        link = self.store.db.execute("SELECT target FROM links WHERE source=? AND relation='cluster'", (diagnosis_id,)).fetchone()
        c = self.store.get("FailureCluster", link[0])
        agent = self.store.get("Agent", c["agent_id"])
        baseline = Config.model_validate(self.store.get("ConfigVersion", agent["active_version"])["config"])
        return d, Config.model_validate(self.redactor.clean(baseline.model_dump())), agent["active_version"]

    def propose(self, diagnosis_id):
        d, safe_baseline, version = self.proposal_context(diagnosis_id)
        proposal = self.ai.propose(d, safe_baseline)
        return self.record_proposal(diagnosis_id, proposal, version)

    def record_proposal(self, diagnosis_id, proposal, base_version):
        from .models import Diagnosis
        d = Diagnosis.model_validate(self.store.get("Diagnosis", diagnosis_id))
        link = self.store.db.execute("SELECT target FROM links WHERE source=? AND relation='cluster'", (diagnosis_id,)).fetchone()
        c = self.store.get("FailureCluster", link[0])
        agent = self.store.get("Agent", c["agent_id"])
        if agent["active_version"] != base_version:
            raise ValueError("Baseline changed during generation")
        baseline = Config.model_validate(self.store.get("ConfigVersion", agent["active_version"])["config"])
        return self._draft(diagnosis_id, c["agent_id"], agent["active_version"], baseline, proposal, d.fault_category)

    def _draft(self, diagnosis_id, agent_id, base_id, baseline, proposal, fault):
        import difflib, json
        proposal.config.validate_config()
        if proposal.config.max_steps != baseline.max_steps:
            raise ValueError("Step limit cannot be changed by a patch")
        if self.redactor.clean(proposal.config.model_dump()) != proposal.config.model_dump():
            raise ValueError("Draft configuration contains sensitive data")
        original = baseline.model_dump()
        modified = proposal.config.model_dump()
        diff = "".join(difflib.unified_diff(json.dumps(original, indent=2, sort_keys=True).splitlines(True),
            json.dumps(modified, indent=2, sort_keys=True).splitlines(True), fromfile="baseline", tofile="draft"))
        data = {"diagnosis_id": diagnosis_id, "agent_id": agent_id, "base_version": base_id,
                "original": original, "modified": modified, "diff": diff, "reason": self.redactor.clean(proposal.reason),
                "expected_improvement": self.redactor.clean(proposal.expected_improvement),
                "fault": fault, "status": "draft", "revision": 1}
        with self.store.transaction():
            id = self.store.put("Patch", data, links=[(diagnosis_id, "diagnosis"), (base_id, "baseline")])
        return {"id": id, **data}

    def edit(self, patch_id, config):
        config.validate_config()
        with self.store.transaction():
            p = self.store.get("Patch", patch_id)
            if p["status"] not in ("draft", "verified", "changes_requested"):
                raise ValueError("Patch is closed")
            # A new immutable draft preserves the reviewed revision and its evaluations.
            from .models import PatchProposal
            result = self._draft(p["diagnosis_id"], p["agent_id"], p["base_version"],
                Config.model_validate(p["original"]), PatchProposal(config=config, reason=p["reason"],
                expected_improvement=p["expected_improvement"]), p["fault"])
            result["revision"] = p["revision"] + 1
            result["previous_patch"] = patch_id
            new_id = result.pop("id")
            self.store.db.execute("INSERT INTO links VALUES (?,?,?)", (new_id, patch_id, "previous"))
            self.store.update("Patch", new_id, result)
            p["status"] = "superseded"
            self.store.update("Patch", patch_id, p)
        return {"id": new_id, **result}

    def replay(self, patch_id, request):
        with self.store.transaction():
            p = self.store.get("Patch", patch_id)
            if p["status"] not in ("draft", "verified"):
                raise ValueError("Patch is closed")
            result = evaluate(Config.model_validate(p["original"]), Config.model_validate(p["modified"]), p["fault"], request,
                              judge=self.ai.judge if request.judge else None)
            eid = self.store.put("Evaluation", {"patch_id": patch_id, "eligible": result["eligible"],
                "seeds": request.seeds}, links=[(patch_id, "patch")])
            self.store.put("EvaluationResult", result, links=[(eid, "evaluation")], id=eid + "-result")
            p["evaluation_id"] = eid
            p["status"] = "verified" if result["eligible"] else "draft"
            self.store.update("Patch", patch_id, p)
        return {"id": eid, **result}

    def inspect(self, patch_id):
        p = self.store.get("Patch", patch_id)
        return {"id": patch_id, **p, "diagnosis": self.store.get("Diagnosis", p["diagnosis_id"]),
                "evaluation": self.store.get("EvaluationResult", p["evaluation_id"] + "-result") if p.get("evaluation_id") else None}

    def decide(self, patch_id, decision: Decision):
        with self.store.transaction():
            p = self.store.get("Patch", patch_id)
            if p["status"] in ("approved", "rejected", "superseded"):
                raise ValueError("Patch is closed")
            agent = self.store.get("Agent", p["agent_id"])
            if decision.action == "approve":
                if p["status"] != "verified" or not p.get("evaluation_id") or not self.store.get("Evaluation", p["evaluation_id"])["eligible"]:
                    raise ValueError("Verified eligible evaluation required")
                if agent["active_version"] != p["base_version"]:
                    raise ValueError("Baseline is no longer current")
            approval = self.store.put("Approval", {**self.redactor.clean(decision.model_dump()), "timestamp": now().isoformat()},
                                      links=[(patch_id, "patch")])
            p["status"] = {"approve": "approved", "reject": "rejected", "request_changes": "changes_requested"}[decision.action]
            self.store.update("Patch", patch_id, p)
            version = None
            if decision.action == "approve":
                prior = self.store.get("ConfigVersion", p["base_version"])
                version = self.store.put("ConfigVersion", {"agent_id": p["agent_id"], "number": prior["number"] + 1,
                    "config": p["modified"], "status": "approved", "sync": "pending" if self.lf else "local",
                    "evaluation_id": p["evaluation_id"]}, links=[(approval, "approval"), (patch_id, "patch"),
                    (p["evaluation_id"], "evaluation"), (p["base_version"], "previous")])
                agent["active_version"] = version
                self.store.update("Agent", p["agent_id"], agent)
                self.store.put("Playbook", {"fault": p["fault"], "reason": p["reason"],
                    "expected_improvement": p["expected_improvement"], "version_id": version},
                    links=[(version, "version"), (patch_id, "patch")])
                self.store.put("Score", {"version_id": version, "evaluation_id": p["evaluation_id"],
                    "metrics": self.store.get("EvaluationResult", p["evaluation_id"] + "-result")},
                    links=[(version, "version"), (p["evaluation_id"], "evaluation")])
        if version and self.lf:
            self.sync_version(version)
        return {"approval_id": approval, "version_id": version, "status": p["status"]}

    def sync_version(self, version_id):
        v = self.store.get("ConfigVersion", version_id)
        if v["status"] != "approved":
            raise ValueError("Only approved versions can be written")
        if not self.lf or v["sync"] == "synced":
            return v
        try:
            if v["sync"] != "prompt_written":
                remote = self.lf.write_prompt("layer-b-" + v["agent_id"], Config.model_validate(v["config"]))
                v["remote_version"] = remote.get("version")
            v["sync"] = "prompt_written"
            score = next(s for s in self.store.list("Score") if s["version_id"] == version_id)
            ev = self.store.get("Evaluation", score["evaluation_id"])
            row = self.store.db.execute("SELECT target FROM links WHERE source=? AND relation='diagnosis'", (ev["patch_id"],)).fetchone()
            cluster_row = self.store.db.execute("SELECT target FROM links WHERE source=? AND relation='cluster'", (row[0],)).fetchone()
            trace_id = self.store.get("FailureCluster", cluster_row[0])["trace_ids"][0]
            self.lf.write_score(trace_id, "layer-b-pass-rate-" + version_id,
                score["metrics"]["failing"]["proposed"]["summary"]["pass_rate"]["mean"])
            v["sync"] = "synced"
        except Exception:
            v["sync"] = "prompt_written" if v.get("remote_version") is not None else "pending"
        with self.store.transaction():
            self.store.update("ConfigVersion", version_id, v)
        return v

    def health(self):
        return {"storage": "ok", "intelligence": type(self.ai).__name__,
                "langfuse": "configured" if self.lf else "local"}

