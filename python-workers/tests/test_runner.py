import json
import subprocess
import sys
from pathlib import Path

import pytest

RUNNER = Path(__file__).resolve().parents[1] / "runner.py"


def run_worker(request: bytes) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        [sys.executable, "-I", str(RUNNER)], input=request, capture_output=True, timeout=3
    )


def test_ping() -> None:
    result = run_worker(b'{"op":"ping"}\n')
    assert result.returncode == 0
    assert json.loads(result.stdout) == {"ok": True}
    assert not result.stderr


@pytest.mark.parametrize("request_bytes", [b"{", b'{"op":"other"}', b" " * 4097, b"\xff"])
def test_bad_requests(request_bytes: bytes) -> None:
    result = run_worker(request_bytes)
    assert result.returncode != 0
    assert not result.stdout
    assert result.stderr.strip() == b"invalid worker request"
