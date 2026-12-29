"""Local frontend server with a same-origin bridge to KernelBench."""
import argparse
import json
import os
import socket
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
WORKBENCH_PAGES = frozenset(
    f"/workbench/{page}" for page in (
        "setup", "dashboard", "runs", "studio", "candidates", "evaluation", "replay", "playbook"
    )
)
WORKBENCH_HOME_ALIASES = {"/workbench", "/workbench/index", "/workbench/index.html"}


class LocalServer(ThreadingHTTPServer):
    allow_reuse_address = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class FrontendHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, backend, layer_b=None, **kwargs):
        self.backend = backend.rstrip("/")
        self.layer_b = (layer_b or os.getenv("LAYER_B_API_URL", "http://127.0.0.1:4175/layer-b")).rstrip("/")
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if self.path.startswith(("/api/", "/layer-b/")):
            return self.proxy()
        url = urlsplit(self.path)
        path = unquote(url.path)
        clean_path = path.removesuffix(".html")
        if path in WORKBENCH_HOME_ALIASES or (clean_path != path and clean_path in WORKBENCH_PAGES):
            target = "/workbench/" if path in WORKBENCH_HOME_ALIASES else clean_path
            self.send_response(308)
            self.send_header("Location", target + (f"?{url.query}" if url.query else ""))
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path in {"/workbench/candidates", "/workbench/evaluation"} and url.query:
            from html import escape
            from urllib.parse import parse_qs
            run_id = parse_qs(url.query).get("run", [""])[0]
            if run_id and len(run_id) <= 128:
                template = (ROOT / "workbench" / (path.rsplit("/", 1)[-1] + ".html")).read_text(encoding="utf-8")
                body = template.replace("__KERNELBENCH_RUN__", escape(run_id, quote=True)).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)
                return
        if path in WORKBENCH_PAGES:
            self.path = path + ".html"
        allowed = {"/", "/index.html", "/site.js", "/styles.css", "/kernelbench-logo.svg",
                   "/kernelbench-overrides.css", "/nav-menu.txt", "/nav-menu-mobile.txt"}
        folders = ("/_astro/", "/favicon/", "/media/", "/reference-media/", "/sign-in/", "/workbench/", "/agnes/")
        if path not in allowed and not path.startswith(folders):
            return self.send_error(404)
        if any(part.startswith(".") for part in path.split("/") if part):
            return self.send_error(404)
        super().do_GET()

    def list_directory(self, path):
        self.send_error(404)

    def do_HEAD(self):
        self.send_error(405)

    def do_POST(self):
        if not self.path.startswith(("/api/", "/layer-b/")):
            return self.send_error(404)
        # A browser on another origin must not mutate the local ledger.
        origin = self.headers.get("Origin")
        if origin and origin != "http://" + self.headers.get("Host", ""):
            return self.send_error(403)
        self.proxy()

    do_PUT = do_POST

    def proxy(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.send_error(400)
        if length < 0 or length > 1_000_000:
            return self.send_error(413)
        body = self.rfile.read(length) if self.command in ("POST", "PUT") else None
        destination = self.layer_b + self.path[len("/layer-b"):] if self.path.startswith("/layer-b/") else self.backend + self.path[4:]
        request = Request(destination, data=body, method=self.command,
                          headers={"Content-Type": "application/json", "Accept": "application/json",
                                   "Cookie": self.headers.get("Cookie", ""),
                                   "Authorization": self.headers.get("Authorization", ""),
                                   "Origin": self.headers.get("Origin", ""),
                                   "X-KernelBench-Origin": "http://" + self.headers.get("Host", "")})
        try:
            with urlopen(request, timeout=3700) as response:
                if response.headers.get("Content-Type", "").startswith("text/event-stream"):
                    return self.relay_events(response)
                self.reply(response.status, response.read(), response.headers.get("Content-Type", "application/json"),
                           response.headers.get_all("Set-Cookie", []))
        except HTTPError as error:
            self.reply(error.code, error.read(), error.headers.get("Content-Type", "application/json"))
        except (URLError, OSError):
            self.reply(502, json.dumps({"detail": "KernelBench is unreachable. Start the backend and check KERNELBENCH_API_URL."}).encode())

    def relay_events(self, response):
        """Flush SSE as it arrives instead of buffering until a run finishes."""
        self.send_response(response.status)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        try:
            while line := response.readline():
                self.wfile.write(line)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # Minimizing or navigating away closes the upstream stream too.
            return

    def reply(self, status, body, content_type="application/json", cookies=()):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for cookie in cookies:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1", help="Interface to bind (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--backend", default=os.getenv("KERNELBENCH_API_URL", "http://127.0.0.1:8765"))
    args = parser.parse_args()
    url = urlsplit(args.backend)
    if url.scheme not in {"http", "https"} or not url.netloc or url.query or url.fragment or url.username:
        parser.error("--backend must be an HTTP(S) service URL without credentials, query, or fragment")
    try:
        server = LocalServer((args.host, args.port), partial(FrontendHandler, backend=args.backend))
    except OSError as error:
        parser.exit(1, f"Cannot bind port {args.port}: {error}. Choose another port with --port.\n")
    print(f"KernelBench: http://{args.host}:{args.port}/workbench/ -> {args.backend}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
