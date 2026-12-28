"""PostgreSQL entity store with explicit lineage and atomic transactions."""
import json
import os
import threading
from contextlib import contextmanager

import psycopg
from psycopg.rows import dict_row

from .models import uid, now


class Store:
    def __init__(self, database_url: str | None = None):
        url = str(database_url or os.getenv("LAYER_B_DATABASE_URL") or os.getenv("DATABASE_URL") or "postgresql://localhost/layer_b")
        url = url.replace("postgres://", "postgresql://", 1)
        self.db = psycopg.connect(url, autocommit=True, row_factory=dict_row)
        with self.db.transaction():
            self.db.execute("""
                CREATE TABLE IF NOT EXISTS entities (
                    id TEXT PRIMARY KEY, kind TEXT NOT NULL, created TEXT NOT NULL, data TEXT NOT NULL
                )
            """)
            self.db.execute("CREATE INDEX IF NOT EXISTS entity_kind ON entities(kind)")
            self.db.execute("""
                CREATE TABLE IF NOT EXISTS links (
                    source TEXT NOT NULL REFERENCES entities(id),
                    target TEXT NOT NULL REFERENCES entities(id),
                    relation TEXT NOT NULL,
                    PRIMARY KEY(source, target, relation)
                )
            """)
        self.lock = threading.RLock()
        self.depth = 0

    @contextmanager
    def transaction(self):
        with self.lock:
            level = self.depth
            self.depth += 1
            try:
                with self.db.transaction():
                    yield
            finally:
                self.depth -= 1

    def put(self, kind, data, id=None, links=()):
        id = id or uid()
        payload = json.dumps(data, default=str)
        self.db.execute("INSERT INTO entities VALUES (%s,%s,%s,%s)", (id, kind, now().isoformat(), payload))
        for target, relation in links:
            self.db.execute("INSERT INTO links VALUES (%s,%s,%s)", (id, target, relation))
        return id

    def get(self, kind, id):
        row = self.db.execute("SELECT data FROM entities WHERE kind=%s AND id=%s", (kind, id)).fetchone()
        if not row:
            raise KeyError(f"{kind} not found")
        return json.loads(row["data"])

    def update(self, kind, id, data):
        cur = self.db.execute("UPDATE entities SET data=%s WHERE kind=%s AND id=%s",
                              (json.dumps(data, default=str), kind, id))
        if not cur.rowcount:
            raise KeyError(f"{kind} not found")

    def list(self, kind):
        return [{"id": row["id"], **json.loads(row["data"])} for row in self.db.execute(
            "SELECT id,data FROM entities WHERE kind=%s ORDER BY created,id", (kind,))]

    def close(self):
        self.db.close()
