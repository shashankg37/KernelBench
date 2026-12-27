from __future__ import annotations

import secrets
import sqlite3
import time
import os
from pathlib import Path

import jwt
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from pwdlib import PasswordHash
from starlette.concurrency import run_in_threadpool

COOKIE = "kernelbench_session"
LIFETIME = 3600
hashes = PasswordHash.recommended()
DUMMY_HASH = hashes.hash(secrets.token_urlsafe(32))


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    password: str = Field(min_length=12, max_length=128)


def install_auth(app, settings):
    path = Path(str(settings.database_path) + ".auth")
    path.parent.mkdir(parents=True, exist_ok=True)

    def connect():
        db = sqlite3.connect(path)
        db.row_factory = sqlite3.Row
        return db

    with connect() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS attempts (address TEXT, timestamp INTEGER);
        """)
        db.execute("INSERT OR IGNORE INTO config VALUES ('secret', ?)", (secrets.token_urlsafe(48),))
        secret = settings.jwt_secret or db.execute("SELECT value FROM config WHERE name='secret'").fetchone()[0]
    if len(secret) < 32:
        raise ValueError("KERNELBENCH_JWT_SECRET must contain at least 32 characters")

    def session(request):
        token = request.cookies.get(COOKIE)
        authorization = request.headers.get("authorization", "")
        if authorization.startswith("Bearer "):
            token = authorization[7:]
        try:
            claims = jwt.decode(token or "", secret, algorithms=["HS256"],
                                issuer="kernelbench", audience="kernelbench",
                                options={"require": ["sub", "jti", "exp", "iat"]})
            with connect() as db:
                row = db.execute(
                    "SELECT users.id, users.email FROM users JOIN sessions ON users.id=sessions.user_id "
                    "WHERE sessions.id=? AND sessions.user_id=? AND sessions.expires>?",
                    (claims["jti"], claims["sub"], int(time.time())),
                ).fetchone()
            return (dict(row), claims["jti"]) if row else None
        except jwt.InvalidTokenError:
            return None

    @app.middleware("http")
    async def authenticate(request: Request, call_next):
        public = {"/health", "/auth/login", "/auth/register", "/auth/logout"}
        if settings.auth_enabled and request.url.path not in public:
            current = await run_in_threadpool(session, request)
            if not current:
                return JSONResponse({"detail": "Sign in to continue."}, status_code=401)
            request.state.user = current[0]
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            expected = request.headers.get("x-kernelbench-origin") or str(request.base_url).rstrip("/")
            # Only trust the frontend bridge header from the loopback server.
            trusted_proxy_hosts = {"127.0.0.1", "::1"}
            trusted_proxy_hosts.update(
                host.strip()
                for host in os.getenv("KERNELBENCH_TRUSTED_PROXY_HOSTS", "").split(",")
                if host.strip()
            )
            if request.headers.get("x-kernelbench-origin") and request.client.host not in trusted_proxy_hosts:
                return JSONResponse({"detail": "Invalid proxy origin."}, status_code=403)
            if origin and origin != expected:
                return JSONResponse({"detail": "Cross-origin request rejected."}, status_code=403)
        return await call_next(request)

    router = APIRouter(prefix="/auth")

    def throttle(request):
        address = request.client.host
        now = int(time.time())
        with connect() as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("DELETE FROM attempts WHERE timestamp<?", (now - 900,))
            count = db.execute("SELECT COUNT(*) FROM attempts WHERE address=?", (address,)).fetchone()[0]
            if count >= 30:
                raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")
            db.execute("INSERT INTO attempts VALUES (?, ?)", (address, now))

    def issue(user, response):
        now = int(time.time())
        sid = secrets.token_urlsafe(32)
        with connect() as db:
            db.execute("DELETE FROM sessions WHERE expires<=?", (now,))
            db.execute("INSERT INTO sessions VALUES (?, ?, ?)", (sid, user["id"], now + LIFETIME))
        token = jwt.encode({"sub": user["id"], "jti": sid, "iat": now, "exp": now + LIFETIME,
                            "iss": "kernelbench", "aud": "kernelbench"}, secret, algorithm="HS256")
        response.set_cookie(COOKIE, token, max_age=LIFETIME, httponly=True,
                            secure=settings.auth_cookie_secure, samesite="strict", path="/")
        response.headers["Cache-Control"] = "no-store"
        return {"user": {"id": user["id"], "email": user["email"]}}

    @router.post("/register", status_code=201)
    def register(credentials: Credentials, response: Response, request: Request):
        throttle(request)
        user = {"id": secrets.token_hex(16), "email": credentials.email.lower()}
        encoded = hashes.hash(credentials.password)
        try:
            with connect() as db:
                db.execute("INSERT INTO users VALUES (?, ?, ?)", (user["id"], user["email"], encoded))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Unable to register this email. Try signing in.")
        return issue(user, response)

    @router.post("/login")
    def login(credentials: Credentials, response: Response, request: Request):
        throttle(request)
        with connect() as db:
            user = db.execute("SELECT * FROM users WHERE email=?", (credentials.email.lower(),)).fetchone()
        valid = hashes.verify(credentials.password, user["password"] if user else DUMMY_HASH)
        if not user or not valid:
            raise HTTPException(401, "Invalid email or password.")
        return issue(user, response)

    @router.get("/me")
    def me(request: Request):
        current = session(request)
        if not current:
            raise HTTPException(401, "Sign in to continue.")
        return {"user": current[0]}

    @router.post("/logout")
    def logout(request: Request, response: Response):
        current = session(request)
        if current:
            with connect() as db:
                db.execute("DELETE FROM sessions WHERE id=?", (current[1],))
        response.delete_cookie(COOKIE, path="/", secure=settings.auth_cookie_secure,
                               httponly=True, samesite="strict")
        return {"status": "signed out"}

    app.include_router(router)
