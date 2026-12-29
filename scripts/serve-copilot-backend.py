"""Serve the existing API port to localhost and the private WSL interface."""
import os
from pathlib import Path
import re
import socket
import subprocess
import sys

from dotenv import load_dotenv
import uvicorn

root = Path(__file__).resolve().parents[1]
os.chdir(root)
load_dotenv(root / '.env')
sys.path.insert(0, str(root / 'backend'))
port = int(os.getenv('KERNELBENCH_API_PORT', '8765'))
route = subprocess.run(['wsl.exe', '-d', os.getenv('KERNELBENCH_WSL_DISTRO', 'Ubuntu-24.04'), '--', 'sh', '-c', 'ip route show default'], capture_output=True, text=True, check=True)
match = re.search(r'\bvia ([\d.]+)', route.stdout)
if not match:
    raise SystemExit('Could not find the private WSL interface. Existing API was not started.')
sockets = []
try:
    for address in ['127.0.0.1', match[1]]:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        sock.bind((address, port))
        sock.listen(128)
        sock.setblocking(False)
        sockets.append(sock)
    uvicorn.Server(uvicorn.Config('kernelbench.api:app', log_level='info')).run(sockets=sockets)
finally:
    for sock in sockets:
        sock.close()
