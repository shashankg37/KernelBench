"""SQLite entity store with explicit lineage and atomic local transactions."""
import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from .models import uid, now

class Store:
    def __init__(self, path: str | Path):
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(str(path), check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS entities (
          id TEXT PRIMARY KEY, kind TEXT NOT NULL, created TEXT NOT NULL, data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS entity_kind ON entities(kind);
        CREATE TABLE IF NOT EXISTS links (
          source TEXT NOT NULL REFERENCES entities(id), target TEXT NOT NULL REFERENCES entities(id),
          relation TEXT NOT NULL, PRIMARY KEY(source,target,relation));
        """)
        import threading
        self.lock = threading.RLock()
        self.depth = 0

    @contextmanager
    def transaction(self):
        with self.lock:
            level = self.depth
            self.depth += 1
            self.db.execute(f"SAVEPOINT tx_{level}")
            try:
                yield
            except BaseException:
                self.db.execute(f"ROLLBACK TO tx_{level}")
                raise
            finally:
                self.db.execute(f"RELEASE tx_{level}")
                self.depth -= 1

    def put(self, kind, data, id=None, links=()):
        id = id or uid()
        payload = json.dumps(data, default=str)
        self.db.execute("INSERT INTO entities VALUES (?,?,?,?)", (id, kind, now().isoformat(), payload))
        for target, relation in links:
            self.db.execute("INSERT INTO links VALUES (?,?,?)", (id, target, relation))
        return id

    def get(self, kind, id):
        row = self.db.execute("SELECT data FROM entities WHERE kind=? AND id=?", (kind, id)).fetchone()
        if not row:
            raise KeyError(f"{kind} not found")
        return json.loads(row["data"])

    def update(self, kind, id, data):
        cur = self.db.execute("UPDATE entities SET data=? WHERE kind=? AND id=?",
                              (json.dumps(data, default=str), kind, id))
        if not cur.rowcount:
            raise KeyError(f"{kind} not found")

    def list(self, kind):
        return [{"id": r["id"], **json.loads(r["data"])} for r in self.db.execute(
            "SELECT id,data FROM entities WHERE kind=? ORDER BY created,id", (kind,))]

    def close(self):
        self.db.close()

