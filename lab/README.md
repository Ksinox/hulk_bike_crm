# hb-inbox-lab inbox reader

Run in this directory with Python 3.10 or later. Tested with Python 3.13.1. No installation or login is needed.

```powershell
python api_client.py
```

The client prints a UTF-8 JSON array to stdout. To count the chats in PowerShell, use `@(python api_client.py | ConvertFrom-Json | ForEach-Object { $_ }).Count`. Diagnostics go to stderr. Check the process exit code before consuming the array.

The only origin is `http://127.0.0.1:19876`. The client connects directly with the Python standard library. It ignores proxy settings and never follows redirects. The optional `HB_INBOX_LAB_TIMEOUT_SECONDS` setting accepts 1 through 120 seconds per socket operation. The adjacent `.env` takes precedence over the environment. The default is 10 seconds.

## Data

1. `GET /messenger/v2/accounts/1/chats` supplies the array under `chats`. Each output object preserves the chat's `id`, `users` (participant IDs and names), and `updated` (Unix seconds).
2. `GET /messenger/v3/accounts/1/chats/{chat_id}/messages/` supplies the corresponding `messages` array. The chat ID is encoded as one path segment. Each message retains its original keys, including `id`, `author_id`, `direction`, `type`, `content.text`, `created` (Unix seconds), and `is_read`. The lab supplies no chat ID inside the observed message. If present, the client checks it.

Source order is preserved. Identical IDs with identical data are collapsed within each list. Conflicting copies fail the read. Missing optional fields remain absent. An empty inbox yields `[]`. An empty conversation has `messages: []`. If a message read fails, that chat and all remaining chats have `messages: null`, with a count on stderr and exit code 1. A failure before the chat list is available exits 1 without a result.

## Verification and coverage

The live run matched every field in the rendered page for one chat and one unread message. The page loads the chat list once and each message list once. It ends immediately after the displayed JSON. Neither response supplied a total or continuation, and both routes returned 404 with `?page=2`. This client covers the displayed local fixture. It cannot detect a silent server-side cap. Unexpected chat envelope keys or pagination headers stop the read.

Offline tests covered the saved responses, empty lists, duplicates, malformed responses, mismatched chat IDs, partial failure, redirects and HTTP errors.

## Permission and limits

- **Permission** — Reads the local test inbox through two unauthenticated loopback routes. Ownership or written permission is to confirm before you run it.
- **Terms and robots.txt** — On 2027-01-01, `/robots.txt` returned 404. No path restrictions or delay were published there. No terms link was seen and no terms were read.
- **Pace** — Serial requests with no added delay. One list request plus one per distinct chat, without a fixed maximum. Adjust the loop in `main()` to change pacing or add a limit.
- **When it stops** — Stops on 401, 403, 429 or any other non-200 response. No retry or Retry-After wait.
- **How it presents itself** — User-Agent `api-client/1.0`.
- **What it changes** — It only reads.
- **Personal data** — Participant names and IDs, chat and message IDs, message content, timestamps, direction and read status. Retention is to be decided by the user.
