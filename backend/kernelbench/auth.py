from __future__ import annotations

import secrets
import threading
import time
import re

import jwt
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from pwdlib import PasswordHash
from starlette.concurrency import run_in_threadpool
from psycopg import IntegrityError
from .database import connect as db_connect, initialize_schema

COOKIE = "kernelbench_session"
LIFETIME = 3600
hashes = PasswordHash.recommended()
DUMMY_HASH = hashes.hash(secrets.token_urlsafe(32))


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    password: str = Field(min_length=12, max_length=128)


class GoogleCredential(BaseModel):
    credential: str = Field(min_length=1, max_length=16384)


def install_auth(app, settings):
    initialized = False
    init_lock = threading.Lock()
    secret_cache = None

    def connect():
        nonlocal initialized
        if not initialized:
            with init_lock:
                if not initialized:
                    initialize_schema(settings.database_url)
                    initialized = True
        return db_connect(settings.database_url)

    def secret():
        nonlocal secret_cache
        if secret_cache is None:
            with connect() as db:
                db.execute("INSERT INTO config VALUES ('secret', %s) ON CONFLICT (name) DO NOTHING", (secrets.token_urlsafe(48),))
                secret_cache = settings.jwt_secret or db.execute("SELECT value FROM config WHERE name='secret'").fetchone()["value"]
            if len(secret_cache) < 32:
                raise ValueError("KERNELBENCH_JWT_SECRET must contain at least 32 characters")
        return secret_cache

    def session(request):
        token = request.cookies.get(COOKIE)
        authorization = request.headers.get("authorization", "")
        if authorization.startswith("Bearer "):
            token = authorization[7:]
        try:
            claims = jwt.decode(token or "", secret(), algorithms=["HS256"],
                                issuer="kernelbench", audience="kernelbench",
                                options={"require": ["sub", "jti", "exp", "iat"]})
            with connect() as db:
                row = db.execute(
                    "SELECT users.id, users.email FROM users JOIN sessions ON users.id=sessions.user_id "
                    "WHERE sessions.id=%s AND sessions.user_id=%s AND sessions.expires>%s",
                    (claims["jti"], claims["sub"], int(time.time())),
                ).fetchone()
            return (dict(row), claims["jti"]) if row else None
        except jwt.InvalidTokenError:
            return None

    def require_human(request):
        if getattr(request.state, "workflow", None):
            raise HTTPException(403, "Workflow credentials cannot record human decisions.")
        current = session(request)
        if not current:
            raise HTTPException(401, "A signed-in human reviewer is required.")
        return current[0]

    def issue_workflow_token(run_id="*", generation_id=None, ranking_only=False):
        now = int(time.time())
        return jwt.encode({"sub": "kernelbench-harness", "jti": secrets.token_urlsafe(24),
                           "iat": now, "exp": now + max(3600, settings.harness_timeout_seconds + 300),
                           "iss": "kernelbench", "aud": "kernelbench-workflow",
                           "run_id": run_id,
                           **({"generation_id": generation_id} if generation_id else {}),
                           **({"ranking_only": True} if ranking_only else {})}, secret(), algorithm="HS256")

    app.state.require_human = require_human
    app.state.issue_workflow_token = issue_workflow_token

    def workflow_access(claims, method, path):
        target = claims["run_id"]
        if claims.get("ranking_only"):
            return ((method == "GET" and path == f"/runs/{target}")
                    or (method == "POST" and path in {f"/runs/{target}/model-calls", f"/runs/{target}/sys1-decisions"}))
        if "generation_id" in claims:
            return ((method == "GET" and path in {"/playbook", f"/runs/{target}"})
                    or (method == "POST" and path in {f"/runs/{target}/generation/{claims['generation_id']}/model-calls",
                                                       f"/runs/{target}/generation-progress"}))
        if method == "GET" and path == "/playbook":
            return True
        if method == "POST" and path == "/playbook/proposals":
            # The proposal handler checks the body against this token's Dev run.
            return True
        if target == "*" and method == "POST" and path in {"/runs", "/playbook/proposals", "/playbook/validate"}:
            return True
        match = re.fullmatch(r"/runs/([^/]+)(.*)", path)
        if not match:
            return False
        from .rsi import validation_child
        if target != "*" and match[1] != target and not validation_child(app.state.resolve_ledger(), target, match[1]):
            return False
        suffix = match[2]
        if method == "POST" and (target == "*" or match[1] == target) and (
            suffix == "/playbook/validation" or re.fullmatch(r"/playbook/validation/[^/]+/(complete|failed)", suffix)
        ):
            return True
        if method == "GET":
            return suffix in {"", "/replay", "/stream"}
        return method == "POST" and (suffix in {
            "/candidates", "/planner-output", "/model-calls", "/sys1-decisions", "/finish", "/harness/claim", "/generation-progress"
        } or re.fullmatch(r"/candidates/[^/]+/evaluate", suffix) is not None)

    @app.middleware("http")
    async def authenticate(request: Request, call_next):
        public = {"/health", "/auth/login", "/auth/register", "/auth/logout", "/auth/google", "/auth/google/config"}
        bearer = request.headers.get("authorization", "")
        workflow = None
        if bearer.startswith("Bearer "):
            try:
                workflow = jwt.decode(bearer[7:], secret(), algorithms=["HS256"],
                                      issuer="kernelbench", audience="kernelbench-workflow",
                                      options={"require": ["sub", "jti", "iat", "exp", "run_id"]})
            except jwt.InvalidTokenError:
                if not await run_in_threadpool(session, request):
                    return JSONResponse({"detail": "Invalid or expired credential."}, status_code=401)
        if workflow:
            if not workflow_access(workflow, request.method, request.url.path):
                return JSONResponse({"detail": "Workflow credentials cannot access this action."}, status_code=403)
            request.state.workflow = workflow
        elif settings.auth_enabled and request.url.path not in public:
            current = await run_in_threadpool(session, request)
            if not current:
                return JSONResponse({"detail": "Sign in to continue."}, status_code=401)
            request.state.user = current[0]
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            expected = request.headers.get("x-kernelbench-origin") or str(request.base_url).rstrip("/")
            # Only trust the frontend bridge header from the loopback server.
            if request.headers.get("x-kernelbench-origin") and request.client.host not in {"127.0.0.1", "::1"}:
                return JSONResponse({"detail": "Invalid proxy origin."}, status_code=403)
            allowed_origins = {expected, *settings.allowed_origins}
            if origin and origin.rstrip("/") not in allowed_origins:
                return JSONResponse({"detail": "Cross-origin request rejected."}, status_code=403)
        return await call_next(request)

    router = APIRouter(prefix="/auth")

    @router.post("/workflow-token")
    def workflow_token(request: Request, response: Response):
        require_human(request)
        response.headers["Cache-Control"] = "no-store"
        return {"token": issue_workflow_token(), "audience": "kernelbench-workflow"}

    def throttle(request):
        address = request.client.host
        now = int(time.time())
        with connect() as db:
            db.execute("SELECT pg_advisory_xact_lock(hashtext(%s)::bigint)", (address,))
            db.execute("DELETE FROM attempts WHERE timestamp<%s", (now - 900,))
            count = db.execute("SELECT COUNT(*) AS total FROM attempts WHERE address=%s", (address,)).fetchone()["total"]
            if count >= 30:
                raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")
            db.execute("INSERT INTO attempts VALUES (%s, %s)", (address, now))

    def issue(user, response):
        now = int(time.time())
        sid = secrets.token_urlsafe(32)
        with connect() as db:
            db.execute("DELETE FROM sessions WHERE expires<=%s", (now,))
            db.execute("INSERT INTO sessions VALUES (%s, %s, %s)", (sid, user["id"], now + LIFETIME))
        token = jwt.encode({"sub": user["id"], "jti": sid, "iat": now, "exp": now + LIFETIME,
                            "iss": "kernelbench", "aud": "kernelbench"}, secret(), algorithm="HS256")
        response.set_cookie(COOKIE, token, max_age=LIFETIME, httponly=True,
                            secure=settings.auth_cookie_secure, samesite="strict", path="/")
        response.headers["Cache-Control"] = "no-store"
        return {"user": {"id": user["id"], "email": user["email"]}}

    @router.get("/google/config")
    def google_config(response: Response):
        nonce = secrets.token_urlsafe(32)
        response.set_cookie("kernelbench_google_nonce", nonce, max_age=300, httponly=True,
                            secure=settings.auth_cookie_secure, samesite="strict", path="/")
        response.headers["Cache-Control"] = "no-store"
        return {"client_id": settings.google_client_id, "nonce": nonce}

    @router.post("/google")
    def google_login(credentials: GoogleCredential, request: Request, response: Response):
        throttle(request)
        if not settings.google_client_id:
            raise HTTPException(503, "Google sign-in is not configured.")
        from google.auth.transport.requests import Request as GoogleRequest
        from google.oauth2.id_token import verify_oauth2_token
        try:
            claims = verify_oauth2_token(credentials.credential, GoogleRequest(), settings.google_client_id)
        except ValueError:
            raise HTTPException(401, "Invalid Google credential.")
        nonce = request.cookies.get("kernelbench_google_nonce", "")
        if not nonce or not secrets.compare_digest(str(claims.get("nonce", "")), nonce):
            raise HTTPException(401, "Google sign-in expired. Please try again.")
        if not claims.get("sub") or claims.get("email_verified") is not True or not claims.get("email"):
            raise HTTPException(401, "A verified Google email is required.")
        with connect() as db:
            db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", ("google:" + claims["sub"],))
            db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", ("email:" + claims["email"].lower(),))
            user = db.execute("SELECT users.* FROM users JOIN google_users ON users.id=google_users.user_id WHERE subject=%s",
                              (claims["sub"],)).fetchone()
            if not user:
                email = claims["email"].lower()
                if db.execute("SELECT id FROM users WHERE email=%s", (email,)).fetchone():
                    raise HTTPException(409, "This email already has an account. Please sign in with email.")
                user = {"id": secrets.token_hex(16), "email": email}
                db.execute("INSERT INTO users VALUES (%s, %s, %s)", (user["id"], email, DUMMY_HASH))
                db.execute("INSERT INTO google_users VALUES (%s, %s)", (claims["sub"], user["id"]))
        response.delete_cookie("kernelbench_google_nonce", path="/")
        return issue(user, response)

    @router.post("/register", status_code=201)
    def register(credentials: Credentials, response: Response, request: Request):
        throttle(request)
        user = {"id": secrets.token_hex(16), "email": credentials.email.lower()}
        encoded = hashes.hash(credentials.password)
        try:
            with connect() as db:
                db.execute("INSERT INTO users VALUES (%s, %s, %s)", (user["id"], user["email"], encoded))
        except IntegrityError:
            raise HTTPException(409, "Unable to register this email. Try signing in.")
        return issue(user, response)

    @router.post("/login")
    def login(credentials: Credentials, response: Response, request: Request):
        throttle(request)
        with connect() as db:
            user = db.execute("SELECT * FROM users WHERE email=%s", (credentials.email.lower(),)).fetchone()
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
                db.execute("DELETE FROM sessions WHERE id=%s", (current[1],))
        response.delete_cookie(COOKIE, path="/", secure=settings.auth_cookie_secure,
                               httponly=True, samesite="strict")
        return {"status": "signed out"}

    app.include_router(router)
