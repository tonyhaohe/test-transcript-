#!/usr/bin/env python3
"""
Runs the app on this laptop and drafts cards with Claude.

    python3 server.py            (Windows: py server.py)
    then open http://localhost:8000

It does two things:
  1. Serves the app's files, to this laptop only.
  2. POST /api/draft: sends a meeting transcript to Claude (Anthropic's API)
     and returns draft cards. The API key stays here and is never sent to
     the browser.

The key comes from the ANTHROPIC_API_KEY environment variable, or from a file
called .env next to this one containing a line ANTHROPIC_API_KEY=sk-ant-...
(.env is in .gitignore, so it is never committed.)

Only the Python standard library is used: nothing to install.
"""
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
API_URL = os.environ.get("ANTHROPIC_BASE_URL", "https://api.anthropic.com").rstrip("/") + "/v1/messages"
API_VERSION = "2026-10-21"
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
MAX_LINES = 600


def api_key():
    key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if key:
        return key
    try:
        with open(os.path.join(HERE, ".env"), encoding="utf-8") as f:
            for line in f:
                name, _, value = line.strip().partition("=")
                if name.strip() == "ANTHROPIC_API_KEY":
                    return value.strip().strip('"').strip("'")
    except OSError:
        pass
    return ""


SYSTEM = """You turn the transcript of a student project team's meeting into draft task cards for a shared Kanban board. Each owner will confirm, edit or pass on their own cards, so draft what was actually agreed and nothing else.

Make a card only when someone commits to doing something: they volunteer ("I'll...", "I can..."), or they are asked and agree, or they are asked and do not refuse. Do not make cards for decisions that need no work, recaps of earlier work, suggestions nobody took up, questions, or small talk. A clear joke can still become a card if it was phrased as a task; the owner can delete it.

Rules for each card:
- owner: the member id of the person who will do it. If someone was asked but sounded unsure, still give it to them (they can pass it on). If a task was raised but nobody was named or agreed, use null. Lines from speakers who are not members cannot make them owners.
- title: short and imperative, sentence case, at most 60 characters, e.g. "Book seminar room for the user test".
- desc: one or two plain sentences, only from what was said. Do not invent details.
- due: an ISO date (YYYY-MM-DD) worked out from the meeting date, or null if no time was given. "Tomorrow", "Friday", "next Thursday", "by the end of next week" are relative to the meeting date given.
- priority: "High" if called urgent, if others wait on it, or if due within two days of the meeting; "Low" if said in passing; otherwise "Medium".
- reason: a short lowercase phrase saying why that priority, e.g. "due tomorrow, and called urgent".
- producesWork: true if the result is a document, file, data set or list that others use or review; false for actions such as sending an email, booking a room or asking someone.
- lines: the ids of the transcript lines the card comes from.

Write in British English. If nothing was agreed, return an empty list."""

# Claude answers in JSON matching this schema (structured outputs).
SCHEMA = {
    "type": "object",
    "properties": {
        "cards": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "desc": {"type": "string"},
                    "owner": {"anyOf": [{"type": "string"}, {"type": "null"}]},
                    "due": {"anyOf": [{"type": "string"}, {"type": "null"}]},
                    "priority": {"type": "string", "enum": ["High", "Medium", "Low"]},
                    "reason": {"type": "string"},
                    "producesWork": {"type": "boolean"},
                    "lines": {"type": "array", "items": {"type": "integer"}},
                },
                "required": ["title", "desc", "owner", "due", "priority", "reason", "producesWork", "lines"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["cards"],
    "additionalProperties": False,
}


def build_prompt(body):
    meeting = body.get("meeting") or {}
    d = date.fromisoformat(str(meeting.get("date")))
    members = [m for m in body.get("members") or [] if isinstance(m, dict)]
    lines = (body.get("lines") or [])[:MAX_LINES]
    out = [
        "Meeting: %s, held on %s %s." % (meeting.get("label", "Meeting"), d.strftime("%A"), d.isoformat()),
        "",
        "Team members (id: name):",
    ]
    out += ["- %s: %s" % (m.get("id"), m.get("name")) for m in members]
    out += ["", "Transcript (line id, time, speaker, words). A speaker in brackets is not a team member:"]
    for l in lines:
        who = l.get("who")
        speaker = "%s (%s)" % (l.get("name"), who) if who else "[%s]" % l.get("name", "Someone else")
        out.append("%s. [%s] %s: %s" % (int(l.get("id")), l.get("time", ""), speaker, str(l.get("text", ""))[:2000]))
    return "\n".join(out), d, {m.get("id") for m in members}, {int(l.get("id")) for l in lines}


def clean(cards, meeting_day, member_ids, line_ids):
    """Keep only well-formed cards, so a bad answer cannot break the app."""
    out = []
    for c in cards if isinstance(cards, list) else []:
        if not isinstance(c, dict) or not str(c.get("title", "")).strip():
            continue
        due = c.get("due")
        try:
            due = date.fromisoformat(due).isoformat() if due else None
            if due and not (meeting_day - timedelta(days=7) <= date.fromisoformat(due) <= meeting_day + timedelta(days=366)):
                due = None
        except (TypeError, ValueError):
            due = None
        lines = [int(x) for x in c.get("lines") or [] if isinstance(x, (int, float)) and int(x) in line_ids]
        out.append({
            "title": str(c["title"]).strip()[:80],
            "desc": str(c.get("desc", "")).strip()[:600],
            "owner": c.get("owner") if c.get("owner") in member_ids else None,
            "due": due,
            "priority": c.get("priority") if c.get("priority") in ("High", "Medium", "Low") else "Medium",
            "reason": str(c.get("reason", "")).strip()[:120],
            "producesWork": bool(c.get("producesWork")),
            "lines": sorted(set(lines)),
        })
    return out


def draft(body):
    key = api_key()
    if not key:
        return 503, {"error": "No API key. Put ANTHROPIC_API_KEY=... in a file called .env next to server.py, then restart it."}
    try:
        prompt, day, member_ids, line_ids = build_prompt(body)
    except (TypeError, ValueError, AttributeError):
        return 400, {"error": "The meeting sent to the server was not complete."}
    if not line_ids:
        return 400, {"error": "The transcript is empty."}
    req = urllib.request.Request(API_URL, method="POST", data=json.dumps({
        "model": MODEL,
        "max_tokens": 8000,
        "system": SYSTEM,
        "output_config": {"format": {"type": "json_schema", "schema": SCHEMA}},
        "messages": [{"role": "user", "content": prompt}],
    }).encode("utf-8"), headers={
        "x-api-key": key,
        "anthropic-version": API_VERSION,
        "content-type": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            res = json.load(r)
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = json.load(e).get("error", {}).get("message", "")
        except Exception:
            pass
        msg = "The API key was not accepted." if e.code in (401, 403) else "Claude could not draft the cards (error %s). %s" % (e.code, detail)
        return 502, {"error": msg.strip()}
    except (urllib.error.URLError, TimeoutError, OSError):
        return 502, {"error": "Could not reach Claude. Check the internet connection and try again."}
    if res.get("stop_reason") == "max_tokens":
        return 502, {"error": "The meeting was too long for one answer. Try again, or upload it in two parts."}
    text = "".join(b.get("text", "") for b in res.get("content", []) if b.get("type") == "text")
    try:
        cards = json.loads(text).get("cards")
    except (ValueError, AttributeError):
        return 502, {"error": "Claude's answer had no cards in it. Try again."}
    return 200, {"cards": clean(cards, day, member_ids, line_ids), "model": res.get("model", MODEL)}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=HERE, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, code, obj):
        data = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def hidden(self):
        # Never serve hidden files (such as .env with the key) or the server itself.
        path = urllib.parse.unquote(self.path.split("?")[0].split("#")[0]).replace("\\", "/")
        return any(part.startswith(".") for part in path.split("/")) or path.lower().endswith(".py")

    def do_GET(self):
        if self.path.split("?")[0] == "/api/health":
            return self.send_json(200, {"ok": True, "ai": bool(api_key()), "model": MODEL})
        if self.hidden():
            return self.send_error(404)
        return super().do_GET()

    def do_HEAD(self):
        if self.hidden():
            return self.send_error(404)
        return super().do_HEAD()

    def do_POST(self):
        if self.path.split("?")[0] != "/api/draft":
            return self.send_error(404)
        try:
            n = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(min(n, 2_000_000)) or b"{}")
        except (ValueError, json.JSONDecodeError):
            return self.send_json(400, {"error": "Bad request."})
        code, out = draft(body if isinstance(body, dict) else {})
        self.send_json(code, out)

    def log_message(self, fmt, *args):
        if "/api/" in str(args[0] if args else "") or fmt.startswith("code"):
            super().log_message(fmt, *args)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print("Consilium is running: open http://localhost:%d" % PORT)
    print("Card drafting: " + ("on (%s)" % MODEL if api_key() else "off. Add ANTHROPIC_API_KEY to a .env file next to server.py, then restart."))
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
