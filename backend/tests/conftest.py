from __future__ import annotations

import os
import uuid

import psycopg
import pytest
from psycopg.conninfo import make_conninfo


@pytest.fixture
def database_url():
    base = os.getenv("KERNELBENCH_TEST_DATABASE_URL")
    if not base:
        pytest.skip("Set KERNELBENCH_TEST_DATABASE_URL to a disposable PostgreSQL database")
    schema = "kb_test_" + uuid.uuid4().hex
    with psycopg.connect(base, autocommit=True) as admin:
        admin.execute(f'CREATE SCHEMA "{schema}"')
    scoped_url = make_conninfo(base, options=f"-csearch_path={schema}")
    try:
        yield scoped_url
    finally:
        with psycopg.connect(base, autocommit=True) as admin:
            admin.execute(f'DROP SCHEMA "{schema}" CASCADE')
