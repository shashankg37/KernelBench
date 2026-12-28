"""Copy an existing KernelBench SQLite ledger and auth store into PostgreSQL."""

from __future__ import annotations

import argparse
import sqlite3
from pathlib import Path

from .database import connect, initialize_schema


def migrate(sqlite_path: Path, database_url: str) -> tuple[int, int]:
    auth_path = Path(str(sqlite_path) + ".auth")
    if not sqlite_path.is_file():
        raise FileNotFoundError(f"SQLite ledger not found: {sqlite_path}")
    initialize_schema(database_url)
    source = sqlite3.connect(sqlite_path)
    source.row_factory = sqlite3.Row
    try:
        with connect(database_url) as target:
            for table in ("events", "playbook_events"):
                if not source.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
                    continue
                rows = source.execute(f"SELECT * FROM {table} ORDER BY event_id").fetchall()
                if rows:
                    columns = list(rows[0].keys())
                    target.cursor().executemany(
                        f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({', '.join('%s' for _ in columns)}) ON CONFLICT (event_id) DO NOTHING",
                        [tuple(row[column] for column in columns) for row in rows],
                    )
                target.execute(
                    "SELECT setval(pg_get_serial_sequence(%s, 'event_id'), GREATEST(COALESCE(MAX(event_id), 1), 1), COUNT(*) > 0) FROM " + table,
                    (table,),
                )
            ledger_counts = tuple(source.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] if source.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone() else 0 for table in ("events", "playbook_events"))

        if auth_path.exists():
            auth = sqlite3.connect(auth_path)
            auth.row_factory = sqlite3.Row
            try:
                with connect(database_url) as target:
                    for table in ("users", "sessions", "config", "attempts", "google_users"):
                        if not auth.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
                            continue
                        rows = auth.execute(f"SELECT * FROM {table}").fetchall()
                        if rows:
                            columns = list(rows[0].keys())
                            target.cursor().executemany(
                                f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({', '.join('%s' for _ in columns)}) ON CONFLICT DO NOTHING",
                                [tuple(row[column] for column in columns) for row in rows],
                            )
            finally:
                auth.close()
        return ledger_counts
    finally:
        source.close()


def migrate_layer_b(sqlite_path: Path, database_url: str) -> int:
    """Copy Layer B's SQLite entity/link graph into its PostgreSQL tables."""
    if not sqlite_path.is_file():
        raise FileNotFoundError(f"Layer B SQLite database not found: {sqlite_path}")
    from layer_B.storage import Store

    store = Store(database_url)
    store.close()
    source = sqlite3.connect(sqlite_path)
    source.row_factory = sqlite3.Row
    try:
        with connect(database_url) as target:
            entities = source.execute("SELECT id, kind, created, data FROM entities ORDER BY created, id").fetchall()
            links = source.execute("SELECT source, target, relation FROM links ORDER BY source, target, relation").fetchall()
            if entities:
                target.cursor().executemany(
                    "INSERT INTO entities(id,kind,created,data) VALUES (%s,%s,%s,%s) ON CONFLICT (id) DO NOTHING",
                    [tuple(row) for row in entities],
                )
            if links:
                target.cursor().executemany(
                    "INSERT INTO links(source,target,relation) VALUES (%s,%s,%s) ON CONFLICT DO NOTHING",
                    [tuple(row) for row in links],
                )
        return len(entities)
    finally:
        source.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sqlite_path", type=Path, help="Path to the existing kernelbench.sqlite3 file")
    parser.add_argument("--database-url", help="PostgreSQL URL; defaults to DATABASE_URL")
    parser.add_argument("--layer-b-sqlite", type=Path, help="Also import a Layer B SQLite database")
    parser.add_argument("--layer-b-database-url", help="Layer B PostgreSQL URL; defaults to LAYER_B_DATABASE_URL or DATABASE_URL")
    args = parser.parse_args()
    url = args.database_url
    if not url:
        import os
        url = os.getenv("DATABASE_URL") or os.getenv("KERNELBENCH_DATABASE_URL")
    if not url:
        parser.error("set DATABASE_URL or pass --database-url")
    events, playbook = migrate(args.sqlite_path, url)
    print(f"Imported source ledger ({events} events, {playbook} Playbook events); existing PostgreSQL rows were retained.")
    if args.layer_b_sqlite:
        layer_b_url = args.layer_b_database_url
        if not layer_b_url:
            import os
            layer_b_url = os.getenv("LAYER_B_DATABASE_URL") or url
        count = migrate_layer_b(args.layer_b_sqlite, layer_b_url)
        print(f"Imported Layer B entities ({count}); existing PostgreSQL rows were retained.")


if __name__ == "__main__":
    main()
