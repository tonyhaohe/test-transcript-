#!/usr/bin/env python3
"""
Runs the app on this laptop, transcribes with AssemblyAI and drafts cards
with Claude.

    python3 server.py            (Windows: py server.py)
    then open http://localhost:8000

It does four things:
  1. Serves the app's files, to this laptop only.
  2. GET /api/stream-token: a short-lived AssemblyAI token, so the browser
     can stream the microphone for the live transcript without the API key.
  3. POST /api/transcribe: the whole recording (a WAV file) goes to
     AssemblyAI's pre-recorded model; returns who said what.
  4. POST /api/draft: sends the named transcript to Claude (Anthropic's API)
     and returns draft cards.
The API keys stay here and are never sent to the browser.

The keys come from environment variables, or from a file called .env next to
this one with one line each:
    ASSEMBLYAI_API_KEY=...
    ANTHROPIC_API_KEY=sk-ant-...
(.env is in .gitignore, so it is never committed.)

Only the Python standard library is used: nothing to install.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import team  # accounts, boards, calendars, busyness and phone notifications

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = int(os.environ.get("PORT") or (sys.argv[1] if len(sys.argv) > 1 else 8000))
# On a host such as Render (which sets PORT), listen on every address; on a laptop, only on this laptop.
HOST = os.environ.get("HOST") or ("0.0.0.0" if os.environ.get("PORT") else "127.0.0.1")
PUSH_SINK = []  # used only by the tests (TEAM_TEST=1)
API_URL = os.environ.get("ANTHROPIC_BASE_URL", "https://api.anthropic.com").rstrip("/") + "/v1/messages"
API_VERSION = "2026-10-21"
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
MAX_LINES = 600
AAI_API = os.environ.get("ASSEMBLYAI_BASE_URL", "https://api.assemblyai.com").rstrip("/")
AAI_TOKEN_URLS = [
    os.environ.get("ASSEMBLYAI_TOKEN_URL", "https://token.assemblyai.com/v1/token?product=streaming&expires_in_seconds=60"),
    "https://streaming.assemblyai.com/v3/token?expires_in_seconds=60",
]
AAI_MODEL = os.environ.get("ASSEMBLYAI_MODEL", "assemblyai-stt-3-7")
MAX_AUDIO = 600 * 1024 * 1024  # about 5 hours of 16 kHz audio


def read_key(name):
    key = os.environ.get(name, "").strip()
    if key:
        return key
    try:
        with open(os.path.join(HERE, ".env"), encoding="utf-8") as f:
            for line in f:
                k, _, value = line.strip().partition("=")
                if k.strip() == name:
                    return value.strip().strip('"').strip("'")
    except OSError:
        pass
    return ""


def api_key():
    return read_key("ANTHROPIC_API_KEY")


def aai_key():
    return read_key("ASSEMBLYAI_API_KEY")


def aai_call(url, data=None, content_type=None, timeout=60):
    headers = {"authorization": aai_key()}
    if content_type:
        headers["content-type"] = content_type
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if data is not None else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def aai_error(e):
    if isinstance(e, urllib.error.HTTPError):
        detail = ""
        try:
            detail = json.load(e).get("error", "")
        except Exception:
            pass
        if e.code in (401, 403):
            return "AssemblyAI did not accept the API key."
        return ("AssemblyAI error %s. %s" % (e.code, detail)).strip()
    return "Could not reach AssemblyAI. Check the internet connection and try again."


def stream_token():
    if not aai_key():
        return 503, {"error": "No AssemblyAI key. Put ASSEMBLYAI_API_KEY=... in the .env file next to server.py, then restart it."}
    last = None
    for url in AAI_TOKEN_URLS:
        try:
            token = aai_call(url).get("token")
            if token:
                return 200, {"token": token}
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
            last = e
            if isinstance(e, urllib.error.HTTPError) and e.code in (401, 403):
                break
    return 502, {"error": aai_error(last) if last else "AssemblyAI gave no token."}


def transcribe(audio, max_speakers):
    """Upload the recording, ask for a transcript with speaker labels, wait for it."""
    if not aai_key():
        return 503, {"error": "No AssemblyAI key. Put ASSEMBLYAI_API_KEY=... in the .env file next to server.py, then restart it."}
    try:
        upload = aai_call(AAI_API + "/v2/upload", data=audio, content_type="application/octet-stream", timeout=600)
        body = {
            "audio_url": upload["upload_url"],
            "speech_models": [AAI_MODEL],
            "speaker_labels": True,
            # A hard cap: a few more than the team, so visitors still get their own label.
            "speaker_options": {"max_speakers_expected": max_speakers},
        }
        try:
            job = aai_call(AAI_API + "/v2/transcript", data=json.dumps(body).encode(), content_type="application/json")
        except urllib.error.HTTPError as e:
            if e.code != 400:
                raise
            # An unknown model name: fall back to the models AssemblyAI recommends
            # (speech_models is required, there is no default).
            body["speech_models"] = ["universal-3-pro", "universal-2"]
            job = aai_call(AAI_API + "/v2/transcript", data=json.dumps(body).encode(), content_type="application/json")
        deadline = time.time() + 1800
        while time.time() < deadline:
            res = aai_call(AAI_API + "/v2/transcript/" + job["id"])
            if res.get("status") == "completed":
                utts = res.get("utterances") or []
                return 200, {"utterances": [
                    {"speaker": u.get("speaker"), "text": u.get("text", ""), "start": u.get("start", 0), "end": u.get("end", 0)}
                    for u in utts
                ]}
            if res.get("status") == "error":
                return 502, {"error": "AssemblyAI could not transcribe it: %s" % res.get("error", "unknown error")}
            time.sleep(2)
        return 504, {"error": "AssemblyAI took too long. Try again."}
    except (urllib.error.URLError, TimeoutError, OSError, ValueError, KeyError) as e:
        return 502, {"error": aai_error(e)}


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
        return 503, {"error": "No Claude API key. Put ANTHROPIC_API_KEY=... in the .env file next to server.py, then restart it."}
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
    extensions_map = dict(SimpleHTTPRequestHandler.extensions_map, **{".webmanifest": "application/manifest+json", ".ics": "text/calendar", ".js": "text/javascript"})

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
        # data/ holds accounts and calendar links when Supabase is not used.
        parts = [p for p in path.split("/") if p]
        return any(part.startswith(".") for part in parts) or path.lower().endswith(".py") or (parts[:1] == ["data"])

    def team(self, method):
        path, _, query = self.path.partition("?")
        body = {}
        if method == "POST":
            try:
                n = int(self.headers.get("Content-Length", "0") or 0)
                body = json.loads(self.rfile.read(min(n, 5_000_000)) or b"{}")
            except (ValueError, json.JSONDecodeError):
                return self.send_json(400, {"error": "Bad request."})
            if not isinstance(body, dict):
                body = {}
        else:
            body = {k: v[0] for k, v in urllib.parse.parse_qs(query).items()}
        code, out = team.handle(method, path, self.headers, body)
        self.send_json(code, out)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path.startswith("/api/team/"):
            return self.team("GET")
        if path == "/__push_sink" and os.environ.get("TEAM_TEST"):
            return self.send_json(200, {"got": len(PUSH_SINK)})
        if path == "/api/health":
            return self.send_json(200, {"ok": True, "ai": bool(api_key()), "speech": bool(aai_key()), "model": MODEL})
        if path == "/api/stream-token":
            return self.send_json(*stream_token())
        if self.hidden():
            return self.send_error(404)
        return super().do_GET()

    def do_HEAD(self):
        if self.hidden():
            return self.send_error(404)
        return super().do_HEAD()

    def do_POST(self):
        path, _, query = self.path.partition("?")
        if path.startswith("/api/team/"):
            return self.team("POST")
        if path == "/__push_sink" and os.environ.get("TEAM_TEST"):
            self.rfile.read(int(self.headers.get("Content-Length", "0") or 0))
            PUSH_SINK.append(path)
            return self.send_json(201, {})
        if path == "/api/transcribe":
            n = int(self.headers.get("Content-Length", "0") or 0)
            if n <= 44 or n > MAX_AUDIO:
                return self.send_json(400, {"error": "The recording was empty or too long."})
            audio = self.rfile.read(n)
            try:
                cap = int(urllib.parse.parse_qs(query).get("max_speakers", ["7"])[0])
            except ValueError:
                cap = 7
            return self.send_json(*transcribe(audio, max(2, min(cap, 20))))
        if path != "/api/draft":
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
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    team.start_background()
    print("Consilium is running: open http://localhost:%d" % PORT)
    print("Accounts and boards are stored in: " + ("Supabase" if team.STORE_KIND == "supabase" else "data/store.json on this computer (add SUPABASE_URL and SUPABASE_SERVICE_KEY to use Supabase)"))
    print("Phone notifications: " + ("on" if team.PUSH_OK else "off. Run: pip install -r requirements.txt"))
    if team.STORE_KIND == "supabase":
        try:
            team.STORE.keys("config")
        except Exception as e:
            print("!! Could not read the kv table in Supabase (%s). Check SUPABASE_URL and SUPABASE_SERVICE_KEY, and run supabase/schema.sql in its SQL Editor." % e)
    print("Transcription (AssemblyAI): " + ("on" if aai_key() else "off. Add ASSEMBLYAI_API_KEY to the .env file next to server.py, then restart."))
    print("Card drafting (Claude): " + ("on (%s)" % MODEL if api_key() else "off. Add ANTHROPIC_API_KEY to the .env file next to server.py, then restart."))
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
