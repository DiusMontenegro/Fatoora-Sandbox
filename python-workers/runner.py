"""One JSON request on stdin, one JSON response on stdout; no service listener."""

import json
import sys

MAX_REQUEST_BYTES = 4096


def main() -> int:
    payload = sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1)
    try:
        if len(payload) > MAX_REQUEST_BYTES:
            raise ValueError
        request = json.loads(payload.decode("utf-8"))
        if request != {"op": "ping"}:
            raise ValueError
    except (ValueError, RecursionError):
        print("invalid worker request", file=sys.stderr)
        return 1

    print(json.dumps({"ok": True}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
