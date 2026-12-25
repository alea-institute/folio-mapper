"""The desktop backend must not outlive the app that started it."""

import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest

BACKEND = Path(__file__).parent.parent


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


# Stands in for the desktop app: starts the backend, then waits to be killed.
APP = """
import subprocess, sys, time
subprocess.Popen(sys.argv[1:])
time.sleep(60)
"""


@pytest.mark.skipif(sys.platform == "win32", reason="kills the app with a POSIX signal")
def test_exits_when_the_app_is_gone(tmp_path):
    # A stand-in server: loading the real one would download the ontology.
    (tmp_path / "uvicorn.py").write_text(
        "import time\ndef run(*a, **k):\n    print('running', flush=True)\n    time.sleep(30)\n"
    )
    backend = [sys.executable, "run_desktop.py", "--port", str(_free_port()), "--web-dir", "."]
    app = subprocess.Popen(
        [sys.executable, "-c", APP, *backend, "--exit-with-parent"],
        cwd=BACKEND,
        env={**os.environ, "PYTHONPATH": str(tmp_path)},
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        assert app.stdout.readline().strip() == "running"
        app.kill()
        started = time.monotonic()
        # The pipe closes once the backend, its last holder, is gone.
        assert app.stdout.read() == ""
        assert time.monotonic() - started < 10
    finally:
        app.kill()
        app.wait()
