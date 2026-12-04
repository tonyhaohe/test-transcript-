"""
Team features for server.py: accounts, boards with join codes, calendar links,
busyness scores and phone notifications.

Storage
  One small key-value table. With SUPABASE_URL and SUPABASE_SERVICE_KEY set
  (in .env or the host's settings), it lives in Supabase (supabase/schema.sql
  makes the table). Without them, it lives in data/store.json next to this
  file, which is fine on a laptop. Only this server talks to the store: the
  browser never sees the database key, other people's calendar links or the
  leader-only ranking.

Busyness (simple for now, see BUSY_RATIO and NOT_WORK below)
  hours this week = calendar hours that look like work (Monday to Sunday,
  overlaps counted once, all-day and "free" events left out)
  + estimated hours of the person's open cards (1 hour if no estimate).
  score = hours / team average. 1.3 or more = busier than usual.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    ZoneInfo = None

HERE = os.path.dirname(os.path.abspath(__file__))
LOCAL_TZ = "Europe/London"
BUSY_RATIO = 1.3          # 30% or more above the team average
DEFAULT_CARD_HOURS = 1.0  # a card with no estimate counts as one hour
CAL_CACHE_SECONDS = 600   # fetch each calendar at most every 10 minutes
CHECK_EVERY_SECONDS = 1800  # background check for busy weeks, every 30 minutes
# Calendar events whose title matches this are not counted as work.
NOT_WORK = re.compile(
    r"\b(breakfast|brunch|lunch|dinner|supper|coffee break|gym|workout|work out|run|running|yoga|"
    r"swim|swimming|football|sleep|nap|commute|haircut|dentist|doctor|gp|birthday|party|"
    r"holiday|vacation|day off|personal|date night|netflix|chill|free)\b", re.I)

BUSY_TITLE = "A lighter week might help"
BUSY_BODY = "You're busier than usual this week — consider handing off a task."


def env(name):
    v = os.environ.get(name, "").strip()
    if v:
        return v
    try:
        with open(os.path.join(HERE, ".env"), encoding="utf-8") as f:
            for line in f:
                k, _, value = line.strip().partition("=")
                if k.strip() == name:
                    return value.strip().strip('"').strip("'")
    except OSError:
        pass
    return ""


# ---------------------------------------------------------------- storage
class LocalStore:
    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()
        try:
            with open(path, encoding="utf-8") as f:
                self.data = json.load(f)
        except (OSError, ValueError):
            self.data = {}

    def _flush(self):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.data, f)
        os.replace(tmp, self.path)

    def get(self, col, key):
        with self.lock:
            v = self.data.get(col, {}).get(key)
            return json.loads(json.dumps(v)) if v is not None else None

    def put(self, col, key, value):
        with self.lock:
            self.data.setdefault(col, {})[key] = json.loads(json.dumps(value))
            self._flush()

    def delete(self, col, key):
        with self.lock:
            self.data.get(col, {}).pop(key, None)
            self._flush()

    def keys(self, col):
        with self.lock:
            return list(self.data.get(col, {}).keys())


class SupabaseStore:
    """The kv table in Supabase, through its REST API, with the service key."""

    def __init__(self, url, key):
        self.base = url.rstrip("/") + "/rest/v1/kv"
        self.headers = {"apikey": key, "Content-Type": "application/json"}
        if key.startswith("eyJ"):  # the older JWT-style service_role key
            self.headers["Authorization"] = "Bearer " + key
        self.cache = {}
        self.lock = threading.Lock()

    def _call(self, method, query, body=None, prefer=None):
        h = dict(self.headers)
        if prefer:
            h["Prefer"] = prefer
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + "?" + query, data=data, headers=h, method=method)
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read()
            return json.loads(raw) if raw else None

    @staticmethod
    def _q(**kw):
        return "&".join("%s=%s" % (k, urllib.parse.quote(v, safe=".,()*")) for k, v in kw.items())

    def get(self, col, key):
        with self.lock:
            if (col, key) in self.cache:
                v = self.cache[(col, key)]
                return json.loads(json.dumps(v)) if v is not None else None
        rows = self._call("GET", self._q(col="eq." + col, id="eq." + key, select="data"))
        v = rows[0]["data"] if rows else None
        with self.lock:
            self.cache[(col, key)] = v
        return json.loads(json.dumps(v)) if v is not None else None

    def put(self, col, key, value):
        self._call("POST", "on_conflict=col,id", [{"col": col, "id": key, "data": value}],
                   prefer="resolution=merge-duplicates,return=minimal")
        with self.lock:
            self.cache[(col, key)] = json.loads(json.dumps(value))

    def delete(self, col, key):
        self._call("DELETE", self._q(col="eq." + col, id="eq." + key), prefer="return=minimal")
        with self.lock:
            self.cache[(col, key)] = None

    def keys(self, col):
        rows = self._call("GET", self._q(col="eq." + col, select="id"))
        return [r["id"] for r in rows or []]


def make_store():
    url, key = env("SUPABASE_URL"), env("SUPABASE_SERVICE_KEY")
    if url and key:
        return SupabaseStore(url, key), "supabase"
    path = env("TEAM_STORE_FILE") or os.path.join(HERE, "data", "store.json")
    return LocalStore(path), "file"


STORE, STORE_KIND = make_store()
LOCK = threading.RLock()  # one change at a time (one server process)


class Fail(Exception):
    def __init__(self, code, msg):
        super().__init__(msg)
        self.code, self.msg = code, msg


# ---------------------------------------------------------------- accounts
COLOURS = ["#2563EB", "#0E7C66", "#B54708", "#7A2E8E", "#B42318", "#0E7490", "#4D7C0F", "#BE185D"]


def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 120000).hex()
    return salt + "$" + h


def check_pw(pw, stored):
    salt, _, h = (stored or "").partition("$")
    return bool(salt) and hmac.compare_digest(hash_pw(pw, salt), stored)


def initials(name):
    parts = [p for p in re.split(r"\s+", name.strip()) if p]
    if not parts:
        return "?"
    return (parts[0][0] + (parts[-1][0] if len(parts) > 1 else "")).upper()


def new_session(uid):
    token = secrets.token_urlsafe(32)
    STORE.put("sessions", token, {"uid": uid, "at": int(time.time())})
    return token


def signup(body):
    name = str(body.get("name", "")).strip()[:40]
    email = str(body.get("email", "")).strip().lower()[:120]
    pw = str(body.get("password", ""))
    if not name:
        raise Fail(400, "Enter your name.")
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise Fail(400, "Enter a valid email address.")
    if len(pw) < 6:
        raise Fail(400, "Use a password of at least 6 characters.")
    with LOCK:
        if STORE.get("emails", email):
            raise Fail(409, "There is already an account with that email. Sign in instead.")
        uid = "u" + secrets.token_hex(4)
        user = {"id": uid, "name": name, "email": email, "pw": hash_pw(pw), "colour": secrets.choice(COLOURS),
                "boards": [], "calendar": "", "push": [], "notified": {}, "created": int(time.time())}
        STORE.put("users", uid, user)
        STORE.put("emails", email, {"uid": uid})
    return {"token": new_session(uid), "user": public_me(user)}


def login(body):
    email = str(body.get("email", "")).strip().lower()
    link = STORE.get("emails", email)
    user = STORE.get("users", link["uid"]) if link else None
    if not user or not check_pw(str(body.get("password", "")), user["pw"]):
        raise Fail(401, "That email and password do not match.")
    return {"token": new_session(user["id"]), "user": public_me(user)}


def user_for(token):
    if not token:
        return None
    s = STORE.get("sessions", token)
    return STORE.get("users", s["uid"]) if s else None


def public_me(u):
    return {"id": u["id"], "name": u["name"], "email": u["email"], "colour": u["colour"], "initials": initials(u["name"]),
            "calendar": bool(u.get("calendar")), "calendarUrl": u.get("calendar", ""), "push": len(u.get("push", []))}


def member_view(u):
    return {"id": u["id"], "name": u["name"], "colour": u["colour"], "initials": initials(u["name"]), "calendar": bool(u.get("calendar"))}


# ---------------------------------------------------------------- boards
CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def board_summary(b, uid):
    return {"id": b["id"], "name": b["name"], "code": b["code"], "leader": b["leader"] == uid, "leaderId": b["leader"],
            "members": len(b["members"])}


def me_info(user):
    boards = [STORE.get("boards", bid) for bid in user.get("boards", [])]
    return {"user": public_me(user), "boards": [board_summary(b, user["id"]) for b in boards if b]}


def create_board(user, body):
    name = str(body.get("name", "")).strip()[:60]
    if not name:
        raise Fail(400, "Give the board a name.")
    with LOCK:
        for _ in range(50):
            code = "".join(secrets.choice(CODE_CHARS) for _ in range(6))
            if not STORE.get("codes", code):
                break
        bid = "b" + secrets.token_hex(5)
        b = {"id": bid, "name": name, "code": code, "leader": user["id"], "members": [user["id"]], "version": 1,
             "state": {"cards": [], "meetings": {}, "nextHand": 0}, "created": int(time.time())}
        STORE.put("boards", bid, b)
        STORE.put("codes", code, {"bid": bid})
        u = STORE.get("users", user["id"])
        u["boards"].append(bid)
        STORE.put("users", u["id"], u)
    return board_summary(b, user["id"])


def join_board(user, body):
    code = re.sub(r"[^A-Z0-9]", "", str(body.get("code", "")).upper())
    with LOCK:
        link = STORE.get("codes", code)
        b = STORE.get("boards", link["bid"]) if link else None
        if not b:
            raise Fail(404, "No board has that code. Check it with the board's leader.")
        if user["id"] not in b["members"]:
            b["members"].append(user["id"])
            b["version"] += 1
            STORE.put("boards", b["id"], b)
        u = STORE.get("users", user["id"])
        if b["id"] not in u["boards"]:
            u["boards"].append(b["id"])
            STORE.put("users", u["id"], u)
    return board_summary(b, user["id"])


def board_for(user, bid):
    b = STORE.get("boards", bid)
    if not b or user["id"] not in b["members"]:
        raise Fail(404, "This board was not found, or you are not on it.")
    return b


def board_payload(b, uid):
    members = [STORE.get("users", m) for m in b["members"]]
    return {"board": board_summary(b, uid), "version": b["version"], "state": b["state"],
            "members": [member_view(m) for m in members if m]}


def get_board(user, bid, since):
    b = board_for(user, bid)
    if since and str(b["version"]) == since:
        return {"same": True, "version": b["version"]}
    return board_payload(b, user["id"])


def sync_board(user, bid, body):
    """Merge changed cards: for each card, the most recent change wins."""
    notify = []
    with LOCK:
        b = board_for(user, bid)
        st = b["state"]
        byid = {c.get("id"): i for i, c in enumerate(st["cards"])}
        names = {m: (STORE.get("users", m) or {}).get("name", "Someone") for m in b["members"]}
        changed = False
        for c in body.get("cards", [])[:500]:
            if not isinstance(c, dict) or not c.get("id"):
                continue
            i = byid.get(c["id"])
            old = st["cards"][i] if i is not None else None
            if old is not None and (c.get("_t") or 0) < (old.get("_t") or 0):
                continue
            if old is None:
                byid[c["id"]] = len(st["cards"])
                st["cards"].append(c)
            else:
                st["cards"][i] = c
            changed = True
            # Someone gave this card to another member: tell them gently.
            new_owner = c.get("owner")
            if new_owner and new_owner != user["id"] and new_owner in b["members"] and c.get("status") == "draft" \
                    and (old is None or old.get("owner") != new_owner):
                notify.append((new_owner, "%s handed you a card" % names.get(user["id"], "Someone"),
                               "%s — have a look when you have a moment." % str(c.get("title", "A card"))[:80]))
        for k, m in (body.get("meetings") or {}).items():
            if isinstance(m, dict) and st["meetings"].get(k) != m:
                st["meetings"][k] = m
                changed = True
        nh = body.get("nextHand")
        if isinstance(nh, int) and nh > st.get("nextHand", 0):
            st["nextHand"] = nh
            changed = True
        if changed:
            b["version"] += 1
            STORE.put("boards", b["id"], b)
    for uid, title, text in notify:
        push_to(uid, title, text, "#/cards", tag="handoff-" + bid)
    return board_payload(b, user["id"])


def set_calendar(user, body):
    url = str(body.get("url", "")).strip()
    if url.startswith("webcal://"):
        url = "https://" + url[len("webcal://"):]
    if url and not re.match(r"^https?://", url):
        raise Fail(400, "Paste the full link, starting with https://")
    info = {"events": 0, "hours": 0}
    if url:
        try:
            ws, we = week_window()
            text = fetch_calendar(url, force=True)
            ivs = work_intervals(parse_ics(text), ws, we)
            info = {"events": len(ivs), "hours": round(merged_hours(ivs), 1)}
        except Fail:
            raise
        except Exception:
            raise Fail(400, "That link did not give a calendar. Use the secret iCal (.ics) address from your calendar's settings.")
    with LOCK:
        u = STORE.get("users", user["id"])
        u["calendar"] = url
        STORE.put("users", u["id"], u)
    return {"ok": True, "calendar": bool(url), "week": info}


# ---------------------------------------------------------------- calendars (.ics)
WINDOWS_TZ = {"GMT Standard Time": "Europe/London", "W. Europe Standard Time": "Europe/Berlin",
              "Romance Standard Time": "Europe/Paris", "Central Europe Standard Time": "Europe/Budapest",
              "Eastern Standard Time": "America/New_York", "Pacific Standard Time": "America/Los_Angeles",
              "Central Standard Time": "America/Chicago", "China Standard Time": "Asia/Shanghai",
              "India Standard Time": "Asia/Kolkata", "Tokyo Standard Time": "Asia/Tokyo",
              "AUS Eastern Standard Time": "Australia/Sydney", "UTC": "UTC"}


def tz(name):
    name = (name or "").strip('"')
    name = WINDOWS_TZ.get(name, name)
    try:
        return ZoneInfo(name)
    except Exception:
        return ZoneInfo(LOCAL_TZ)


def parse_dt(value, params):
    """Returns (aware datetime, all_day)."""
    v = value.strip()
    if params.get("VALUE") == "DATE" or re.match(r"^\d{8}$", v):
        d = datetime.strptime(v[:8], "%Y%m%d")
        return d.replace(tzinfo=tz(LOCAL_TZ)), True
    d = datetime.strptime(v[:15], "%Y%m%dT%H%M%S")
    if v.endswith("Z"):
        return d.replace(tzinfo=timezone.utc), False
    return d.replace(tzinfo=tz(params.get("TZID") or LOCAL_TZ)), False


def parse_duration(v):
    m = re.match(r"^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$", v.strip())
    if not m:
        return timedelta(0)
    sign = -1 if m.group(1) == "-" else 1
    w, d, h, mi, s = (int(x or 0) for x in m.groups()[1:])
    return sign * timedelta(weeks=w, days=d, hours=h, minutes=mi, seconds=s)


def split_prop(line):
    """'NAME;A=B;C="x:y":VALUE' -> (NAME, {A: B, C: x:y}, VALUE)"""
    q, cut = False, -1
    for i, ch in enumerate(line):
        if ch == '"':
            q = not q
        elif ch == ":" and not q:
            cut = i
            break
    if cut < 0:
        return None
    head, value = line[:cut], line[cut + 1:]
    parts = head.split(";")
    params = {}
    for p in parts[1:]:
        k, _, v = p.partition("=")
        params[k.upper()] = v.strip('"')
    return parts[0].upper(), params, value


def parse_ics(text):
    lines = []
    for raw in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if raw[:1] in (" ", "\t") and lines:
            lines[-1] += raw[1:]
        else:
            lines.append(raw)
    events, cur, depth = [], None, 0
    for line in lines:
        if line == "BEGIN:VEVENT":
            cur, depth = {"exdate": []}, 0
            continue
        if cur is None:
            continue
        if line.startswith("BEGIN:"):
            depth += 1  # e.g. a VALARM inside the event
            continue
        if line.startswith("END:") and depth:
            depth -= 1
            continue
        if line == "END:VEVENT":
            events.append(cur)
            cur = None
            continue
        if depth:
            continue
        p = split_prop(line)
        if not p:
            continue
        name, params, value = p
        try:
            if name in ("DTSTART", "DTEND", "RECURRENCE-ID"):
                cur[name], allday = parse_dt(value, params)
                if name == "DTSTART":
                    cur["allday"] = allday
            elif name == "EXDATE":
                for v in value.split(","):
                    cur["exdate"].append(parse_dt(v, params)[0])
            elif name == "DURATION":
                cur["DURATION"] = parse_duration(value)
            elif name in ("SUMMARY", "RRULE", "STATUS", "TRANSP", "UID"):
                cur[name] = value.replace("\\,", ",").replace("\\;", ";").replace("\\n", " ")
        except ValueError:
            continue
    return events


DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"]


def occurrences(ev, ws, we):
    """Start times of an event (and its repeats) that could touch [ws, we)."""
    start = ev["DTSTART"]
    rule = ev.get("RRULE")
    if not rule:
        return [start]
    r = dict(p.split("=", 1) for p in rule.split(";") if "=" in p)
    freq = r.get("FREQ", "")
    interval = max(1, int(r.get("INTERVAL", "1") or 1))
    count = int(r["COUNT"]) if r.get("COUNT", "").isdigit() else None
    until = None
    if r.get("UNTIL"):
        try:
            until = parse_dt(r["UNTIL"], {"TZID": str(start.tzinfo)})[0]
        except ValueError:
            until = None
    local = start  # repeats keep the same wall-clock time in the event's zone
    out, n, steps = [], 0, 0
    byday = [DAYS.index(d[-2:]) for d in r.get("BYDAY", "").split(",") if d[-2:] in DAYS]

    def emit(d):
        nonlocal n
        if d < start:
            return True
        if until and d > until:
            return False
        if count is not None and n >= count:
            return False
        n += 1
        if d < we and d + timedelta(days=1) > ws - timedelta(days=2):
            out.append(d)
        return d < we

    if freq == "WEEKLY":
        days = byday or [local.weekday()]
        week0 = (local - timedelta(days=local.weekday())).date()
        k = 0
        while steps < 3000:
            wk = week0 + timedelta(weeks=k * interval)
            go_on = True
            for wd in sorted(days):
                dd = wk + timedelta(days=wd)
                d = datetime(dd.year, dd.month, dd.day, local.hour, local.minute, local.second, tzinfo=local.tzinfo)
                if not emit(d):
                    go_on = False
                    break
            if not go_on:
                break
            k += 1
            steps += 1
    elif freq == "DAILY":
        k = 0
        while steps < 5000:
            dd = local.date() + timedelta(days=k * interval)
            d = datetime(dd.year, dd.month, dd.day, local.hour, local.minute, local.second, tzinfo=local.tzinfo)
            if byday and d.weekday() not in byday:
                k += 1
                steps += 1
                continue
            if not emit(d):
                break
            k += 1
            steps += 1
    elif freq == "MONTHLY":
        k = 0
        while steps < 600:
            mo = local.month - 1 + k * interval
            y, m = local.year + mo // 12, mo % 12 + 1
            try:
                d = local.replace(year=y, month=m)
            except ValueError:
                k += 1
                steps += 1
                continue
            if not emit(d):
                break
            k += 1
            steps += 1
    else:
        return [start]
    return out


def is_work(ev):
    if ev.get("allday"):
        return False
    if ev.get("STATUS", "").upper() == "CANCELLED" or ev.get("TRANSP", "").upper() == "TRANSPARENT":
        return False
    return not NOT_WORK.search(ev.get("SUMMARY", ""))


def work_intervals(events, ws, we):
    """(start, end, title) of work-looking events inside the week, in UTC."""
    moved = {}  # one changed repeat (RECURRENCE-ID) replaces that repeat
    for ev in events:
        if ev.get("RECURRENCE-ID") and ev.get("UID"):
            moved.setdefault(ev["UID"], set()).add(ev["RECURRENCE-ID"].astimezone(timezone.utc))
    out = []
    for ev in events:
        if "DTSTART" not in ev or not is_work(ev):
            continue
        if ev.get("DTEND"):
            length = ev["DTEND"] - ev["DTSTART"]
        else:
            length = ev.get("DURATION", timedelta(hours=1))
        if length <= timedelta(0) or length > timedelta(hours=16):
            continue
        skip = set(x.astimezone(timezone.utc) for x in ev["exdate"])
        if not ev.get("RECURRENCE-ID"):
            skip |= moved.get(ev.get("UID"), set())
        for s in occurrences(ev, ws, we):
            if s.astimezone(timezone.utc) in skip:
                continue
            a, b = max(s, ws), min(s + length, we)
            if b > a:
                out.append((a.astimezone(timezone.utc), b.astimezone(timezone.utc), ev.get("SUMMARY", "")))
    return out


def merged_hours(ivs):
    total, end = 0.0, None
    cur_s = None
    for a, b, _ in sorted(ivs):
        if cur_s is None:
            cur_s, end = a, b
        elif a <= end:
            end = max(end, b)
        else:
            total += (end - cur_s).total_seconds()
            cur_s, end = a, b
    if cur_s is not None:
        total += (end - cur_s).total_seconds()
    return total / 3600.0


def week_window(now=None):
    z = ZoneInfo(LOCAL_TZ)
    now = now or datetime.now(z)
    monday = (now.astimezone(z) - timedelta(days=now.astimezone(z).weekday())).date()
    ws = datetime(monday.year, monday.month, monday.day, tzinfo=z)
    return ws, ws + timedelta(days=7)


def week_id(now=None):
    y, w, _ = (now or datetime.now(ZoneInfo(LOCAL_TZ))).isocalendar()
    return "%d-W%02d" % (y, w)


CAL_CACHE = {}


def fetch_calendar(url, force=False):
    hit = CAL_CACHE.get(url)
    if hit and not force and time.time() - hit[0] < CAL_CACHE_SECONDS:
        return hit[1]
    req = urllib.request.Request(url, headers={"User-Agent": "Consilium/1.0 (calendar reader)"})
    with urllib.request.urlopen(req, timeout=20) as r:
        text = r.read(5_000_000).decode("utf-8", "replace")
    if "BEGIN:VCALENDAR" not in text:
        raise ValueError("not a calendar")
    CAL_CACHE[url] = (time.time(), text)
    return text


# ---------------------------------------------------------------- busyness
def card_hours(c):
    try:
        h = float(c.get("hours"))
        return h if 0 < h <= 200 else DEFAULT_CARD_HOURS
    except (TypeError, ValueError):
        return DEFAULT_CARD_HOURS


def open_cards(state, uid):
    return [c for c in state.get("cards", []) if c.get("owner") == uid and c.get("status") in ("confirmed", "draft")
            and c.get("stage") != "done"]


def compute_loads(b):
    ws, we = week_window()
    rows = []
    for uid in b["members"]:
        u = STORE.get("users", uid)
        if not u:
            continue
        cal, cal_ok = 0.0, None
        if u.get("calendar"):
            try:
                cal = merged_hours(work_intervals(parse_ics(fetch_calendar(u["calendar"])), ws, we))
                cal_ok = True
            except Exception:
                cal_ok = False
        cards = open_cards(b["state"], uid)
        task = sum(card_hours(c) for c in cards)
        rows.append({"id": uid, "name": u["name"], "calendar": cal_ok, "calHours": round(cal, 1),
                     "taskHours": round(task, 1), "cards": len(cards), "hours": round(cal + task, 1)})
    avg = sum(r["hours"] for r in rows) / len(rows) if rows else 0
    for r in rows:
        r["ratio"] = round(r["hours"] / avg, 2) if avg > 0 else 1.0
        r["busy"] = len(rows) >= 2 and avg > 0 and r["ratio"] >= BUSY_RATIO
    return rows, round(avg, 1)


def reason(r, i, avg):
    first = "Lightest week on the team" if i == 0 else ("Quieter week than most" if r["ratio"] <= 0.85 else "About an average week")
    n = r["cards"]
    return first + " · " + ("no open cards" if n == 0 else "1 open card" if n == 1 else "%d open cards" % n)


def load_view(user, bid):
    b = board_for(user, bid)
    rows, avg = compute_loads(b)
    me = next((r for r in rows if r["id"] == user["id"]), None)
    others = sorted([r for r in rows if r["id"] != user["id"]], key=lambda r: (r["hours"], r["cards"]))
    view = {"week": week_id(), "avg": avg, "threshold": BUSY_RATIO, "me": me, "members": len(rows),
            "suggest": [{"id": r["id"], "name": r["name"], "reason": reason(r, i, avg)} for i, r in enumerate(others[:4])]}
    if b["leader"] == user["id"]:  # only the leader sees the ranking
        ranked = sorted(rows, key=lambda r: -r["hours"])
        view["ranking"] = [dict(r, rank=i + 1) for i, r in enumerate(ranked)]
    check_busy(b, rows)
    return view


def check_busy(b, rows):
    """Send the gentle busy notification at most once a week per board."""
    wk = week_id()
    for r in rows:
        if not r["busy"]:
            continue
        with LOCK:
            u = STORE.get("users", r["id"])
            if not u or u.get("notified", {}).get(b["id"]) == wk:
                continue
            u.setdefault("notified", {})[b["id"]] = wk
            STORE.put("users", u["id"], u)
        push_to(r["id"], BUSY_TITLE, BUSY_BODY + " (" + b["name"] + ")", "#/cards", tag="busy-" + b["id"])


def background_checks():
    while True:
        time.sleep(CHECK_EVERY_SECONDS)
        try:
            for bid in STORE.keys("boards"):
                b = STORE.get("boards", bid)
                if b:
                    check_busy(b, compute_loads(b)[0])
        except Exception as e:  # keep going
            print("Background check failed:", e)


# ---------------------------------------------------------------- phone notifications (Web Push)
try:
    from pywebpush import webpush, WebPushException
    from py_vapid import Vapid
    from cryptography.hazmat.primitives import serialization
    PUSH_OK = True
except ImportError:
    PUSH_OK = False

VAPID = {}
PUSH_LOG = []  # the last few sends, for checking


def vapid():
    if VAPID or not PUSH_OK:
        return VAPID
    with LOCK:
        cfg = STORE.get("config", "vapid")
        if not cfg:
            v = Vapid()
            v.generate_keys()
            pub = v.public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
            cfg = {"private_pem": v.private_pem().decode(), "public": base64.urlsafe_b64encode(pub).decode().rstrip("=")}
            STORE.put("config", "vapid", cfg)
        VAPID.update(cfg)
        VAPID["obj"] = Vapid.from_pem(cfg["private_pem"].encode())
    return VAPID


def push_key():
    if not PUSH_OK:
        return {"key": None, "error": "Phone notifications need the pywebpush package: pip install -r requirements.txt"}
    return {"key": vapid()["public"]}


def subscribe(user, body):
    sub = body.get("subscription")
    if not isinstance(sub, dict) or not sub.get("endpoint") or not isinstance(sub.get("keys"), dict):
        raise Fail(400, "That notification subscription was not complete.")
    with LOCK:
        u = STORE.get("users", user["id"])
        u["push"] = [s for s in u.get("push", []) if s.get("endpoint") != sub["endpoint"]][-4:] + [sub]
        STORE.put("users", u["id"], u)
    return {"ok": True, "devices": len(u["push"])}


def unsubscribe(user, body):
    with LOCK:
        u = STORE.get("users", user["id"])
        ep = (body.get("endpoint") or "")
        u["push"] = [s for s in u.get("push", []) if ep and s.get("endpoint") != ep] if ep else []
        STORE.put("users", u["id"], u)
    return {"ok": True, "devices": len(u["push"])}


def push_to(uid, title, body, url="#/cards", tag=None):
    if not PUSH_OK:
        return 0
    u = STORE.get("users", uid)
    if not u or not u.get("push"):
        return 0
    keys = vapid()
    data = json.dumps({"title": title, "body": body, "url": url, "tag": tag or "consilium"})
    sent, dead = 0, []
    for sub in u["push"]:
        try:
            ep = urllib.parse.urlparse(sub["endpoint"])
            webpush(subscription_info=sub, data=data, vapid_private_key=keys["obj"],
                    vapid_claims={"sub": "mailto:" + (env("PUSH_CONTACT") or "consilium@example.com"),
                                  "aud": ep.scheme + "://" + ep.netloc}, ttl=86400, timeout=10)
            sent += 1
        except WebPushException as e:
            code = getattr(getattr(e, "response", None), "status_code", None)
            if code in (404, 410):
                dead.append(sub["endpoint"])
            print("Notification not sent:", code, str(e)[:120])
        except Exception as e:
            print("Notification not sent:", str(e)[:120])
    PUSH_LOG.append({"to": uid, "title": title, "body": body, "sent": sent, "at": int(time.time())})
    del PUSH_LOG[:-50]
    if dead:
        with LOCK:
            u = STORE.get("users", uid)
            u["push"] = [s for s in u.get("push", []) if s.get("endpoint") not in dead]
            STORE.put("users", uid, u)
    return sent


def test_push(user):
    n = push_to(user["id"], "Notifications are on", "This is how Consilium will nudge you — gently, and not often.", "#/board", tag="test")
    if not n:
        raise Fail(400, "No phone or browser is set up for notifications yet, or sending failed. Turn them on first.")
    return {"ok": True, "sent": n}


# ---------------------------------------------------------------- HTTP routes
def handle(method, path, headers, body):
    """Returns (status, json) for /api/team/... requests."""
    try:
        parts = [p for p in path.split("/") if p][2:]  # after /api/team
        if method == "GET" and parts == ["push-key"]:
            return 200, push_key()
        if method == "GET" and parts == ["status"]:
            return 200, {"ok": True, "store": STORE_KIND, "push": PUSH_OK}
        if method == "POST" and parts == ["signup"]:
            return 200, signup(body)
        if method == "POST" and parts == ["login"]:
            return 200, login(body)
        auth = headers.get("Authorization", "")
        token = auth[7:] if auth.startswith("Bearer ") else ""
        user = user_for(token)
        if not user:
            return 401, {"error": "Please sign in again."}
        if method == "POST" and parts == ["logout"]:
            STORE.delete("sessions", token)
            return 200, {"ok": True}
        if method == "GET" and parts == ["me"]:
            return 200, me_info(user)
        if method == "POST" and parts == ["boards"]:
            return 200, create_board(user, body)
        if method == "POST" and parts == ["join"]:
            return 200, join_board(user, body)
        if method == "POST" and parts == ["calendar"]:
            return 200, set_calendar(user, body)
        if method == "POST" and parts == ["push", "subscribe"]:
            return 200, subscribe(user, body)
        if method == "POST" and parts == ["push", "unsubscribe"]:
            return 200, unsubscribe(user, body)
        if method == "POST" and parts == ["push", "test"]:
            return 200, test_push(user)
        if len(parts) >= 2 and parts[0] == "board":
            bid = parts[1]
            if method == "GET" and len(parts) == 2:
                return 200, get_board(user, bid, (body or {}).get("v"))
            if method == "POST" and parts[2:] == ["sync"]:
                return 200, sync_board(user, bid, body)
            if method == "GET" and parts[2:] == ["load"]:
                return 200, load_view(user, bid)
        return 404, {"error": "Not found."}
    except Fail as e:
        return e.code, {"error": e.msg}
    except urllib.error.URLError as e:
        print("Storage or network error:", e)
        return 502, {"error": "The server could not reach its database. Try again in a moment."}


def start_background():
    t = threading.Thread(target=background_checks, daemon=True)
    t.start()
