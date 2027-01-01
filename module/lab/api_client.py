"""Read the local hb-inbox-lab inbox and write one JSON array."""
import json
import os
import sys
from http.client import HTTPConnection, HTTPException
from pathlib import Path
from urllib.parse import quote

CHATS = "/messenger/v2/accounts/1/chats"
MESSAGES = "/messenger/v3/accounts/1/chats/{chat_id}/messages/"


class InboxError(Exception):
    """The lab did not return the expected data."""


def timeout_seconds() -> int:
    key = "HB_INBOX_LAB_TIMEOUT_SECONDS"
    env = Path(__file__).with_name(".env")
    if env.exists():
        for line in env.read_text(encoding="utf-8-sig").splitlines():
            name, sep, value = line.partition("=")
            if sep and name.strip() == key:
                return int(value.strip())
    return int(os.environ.get(key, "10"))


def get_json(path: str, timeout: int):
    """Use a direct connection. Never follow redirects or use a proxy."""
    conn = HTTPConnection("127.0.0.1", 19876, timeout=timeout)
    try:
        conn.request("GET", path, headers={"Accept": "application/json",
                                           "User-Agent": "api-client/1.0"})
        response = conn.getresponse()
        if response.status != 200:
            raise InboxError(f"HTTP {response.status} for {path}")
        if response.getheader("Link") or response.getheader("Content-Range"):
            raise InboxError("Unexpected pagination headers")
        return json.loads(response.read())
    except (OSError, HTTPException, ValueError) as exc:
        raise InboxError(f"Could not read {path} ({type(exc).__name__})") from exc
    finally:
        conn.close()


def unique_rows(rows, kind: str) -> list[dict]:
    """Keep the original order and reject conflicting copies of the same ID."""
    if not isinstance(rows, list):
        raise InboxError(f"Expected a list of {kind}")
    seen = {}
    for row in rows:
        key = row.get("id") if isinstance(row, dict) else None
        if type(key) not in (str, int) or key in ("", ".", ".."):
            raise InboxError(f"Invalid or missing ID in {kind}")
        if key in seen and row != seen[key]:
            raise InboxError(f"Conflicting duplicate ID in {kind}")
        seen[key] = row
    if len(seen) < len(rows):
        print(f"Skipped {len(rows) - len(seen)} duplicate {kind}", file=sys.stderr)
    return list(seen.values())


def list_chats(timeout: int) -> list[dict]:
    data = get_json(CHATS, timeout)
    if not isinstance(data, dict) or set(data) != {"chats"}:
        raise InboxError("Unexpected chat envelope. Check for pagination or API changes.")
    return unique_rows(data["chats"], "chats")


def list_messages(chat_id: str | int, timeout: int) -> list[dict]:
    path = MESSAGES.format(chat_id=quote(str(chat_id), safe=""))
    rows = unique_rows(get_json(path, timeout), "messages")
    for row in rows:
        if "chat_id" in row and str(row["chat_id"]) != str(chat_id):
            raise InboxError("Message belongs to a different chat")
    return rows


def main() -> int:
    try:
        timeout = timeout_seconds()
        if not 1 <= timeout <= 120:
            raise ValueError
        chats = list_chats(timeout)
    except (InboxError, OSError, ValueError) as exc:
        print(str(exc) if isinstance(exc, InboxError) else "Invalid timeout or .env",
              file=sys.stderr)
        return 1

    for index, chat in enumerate(chats):
        try:
            chat["messages"] = list_messages(chat["id"], timeout)
        except InboxError as exc:
            # Stop on the first failure, including rate limits and authorization errors.
            for remaining in chats[index:]:
                remaining["messages"] = None
            print(f"{exc}. Chats without message data: {len(chats) - index}", file=sys.stderr)
            break

    sys.stdout.buffer.write((json.dumps(chats, ensure_ascii=False) + "\n").encode("utf-8"))
    return int(any(chat["messages"] is None for chat in chats))


if __name__ == "__main__":
    sys.exit(main())
