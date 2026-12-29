"""Run the installed WSL Harness from the existing Windows backend.

Only the run-scoped token is forwarded; provider credentials remain in Harness.
No HTTP server or additional port is started by this adapter.
"""
import os
from pathlib import Path
import re
import subprocess
import sys


def linux_path(value):
    match = re.match(r"^([A-Za-z]):[\\/](.*)", value)
    return '/mnt/' + match[1].lower() + '/' + match[2].replace('\\', '/') if match else value


def main():
    # Read once before the WSL discovery subprocess. Otherwise wsl.exe may
    # consume the workflow's piped JSON while forwarding stdin to `ip route`.
    workflow_input = sys.stdin.buffer.read()
    distro = os.getenv('KERNELBENCH_WSL_DISTRO', 'Ubuntu-24.04')
    workspace = os.getenv('KERNELBENCH_WSL_WORKSPACE', '/home/agnes/workspaces/kernelbench-copilot')
    node = os.getenv('KERNELBENCH_WSL_NODE', '/home/agnes/.local/share/mise/installs/node/24.20.0/bin/node')
    harness = os.getenv('KERNELBENCH_WSL_HARNESS', '/home/agnes/src/agnes-harness/agnes.mjs')
    env = dict(os.environ)
    route = subprocess.run(['wsl.exe', '-d', distro, '--', 'sh', '-c', 'ip route show default'], stdin=subprocess.DEVNULL, capture_output=True, text=True, check=True)
    host = re.search(r'\bvia ([\d.]+)', route.stdout)
    if not host:
        raise SystemExit('Could not determine the private WSL host address.')
    # The dual-interface launcher binds this existing API port to loopback and
    # the WSL virtual interface only, never to all/LAN interfaces.
    port = os.getenv('KERNELBENCH_API_PORT', '8765')
    env['KERNELBENCH_API_URL'] = f'http://{host[1]}:{port}'
    exported = ['KERNELBENCH_API_TOKEN', 'KERNELBENCH_API_URL', 'AGNES_GENERATOR_SELECTOR', 'KERNELBENCH_SYS1_ENABLED']
    env['WSLENV'] = ':'.join(filter(None, [env.get('WSLENV', ''), *exported]))
    args = sys.argv[1:]
    for index, arg in enumerate(args):
        if arg == '--cwd' and index + 1 < len(args):
            args[index + 1] = workspace
        elif arg == '--bundle' and index + 1 < len(args):
            args[index + 1] = linux_path(args[index + 1])
    command = ['wsl.exe', '-d', distro, '--cd', workspace, '--', node, harness, *args]
    result = subprocess.run(command, env=env, input=workflow_input, stdout=sys.stdout.buffer, stderr=sys.stderr.buffer)
    raise SystemExit(result.returncode)


if __name__ == '__main__':
    main()
