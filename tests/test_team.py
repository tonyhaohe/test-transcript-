"""
End-to-end check of the team features, against a real server.py on this
computer (local file storage, sample calendars, notifications to a fake phone).

    python3 tests/test_team.py
"""
import base64, json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import serialization

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8765
BASE = "http://127.0.0.1:%d" % PORT
passed = 0


def call(method, path, body=None, token=None, expect=200):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            code, out = r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        code, raw = e.code, e.read()
        try:
            out = json.loads(raw or b"{}")
        except ValueError:
            out = {}
    assert code == expect, "%s %s gave %s, wanted %s: %s" % (method, path, code, expect, out)
    return out


def ok(name, cond):
    global passed
    assert cond, "FAILED: " + name
    passed += 1
    print("  ok  " + name)


def fake_phone():
    k = ec.generate_private_key(ec.SECP256R1())
    pub = k.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    b64 = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")
    return {"endpoint": BASE + "/__push_sink", "keys": {"p256dh": b64(pub), "auth": b64(os.urandom(16))}}


def card(cid, owner, title, hours=None, status="confirmed", t=1, **kw):
    c = {"id": cid, "title": title, "owner": owner, "status": status, "stage": "todo", "priority": "Medium", "hours": hours,
         "history": [], "versions": [], "_t": t}
    c.update(kw)
    return c


def main():
    store = os.path.join(tempfile.mkdtemp(), "store.json")
    envv = dict(os.environ, TEAM_TEST="1", TEAM_STORE_FILE=store, SUPABASE_URL=os.environ.get("TEST_SB_URL", ""), SUPABASE_SERVICE_KEY=os.environ.get("TEST_SB_KEY", ""))
    srv = subprocess.Popen([sys.executable, "server.py", str(PORT)], cwd=ROOT, env=envv, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        for _ in range(50):
            try:
                call("GET", "/api/team/status")
                break
            except Exception:
                time.sleep(0.2)
        print("Accounts")
        st = call("GET", "/api/team/status")
        ok("server storage: %s, can send notifications" % st["store"], st["push"])
        people = ["Alex Kim", "Sam Lee", "Priya Shah", "Jordan Bell", "Mei Chen"]
        tok, uid = {}, {}
        for p in people:
            r = call("POST", "/api/team/signup", {"name": p, "email": p.split()[0].lower() + "@uni.test", "password": "secret1"})
            tok[p.split()[0]], uid[p.split()[0]] = r["token"], r["user"]["id"]
        call("POST", "/api/team/signup", {"name": "X", "email": "alex@uni.test", "password": "secret1"}, expect=409)
        call("POST", "/api/team/login", {"email": "alex@uni.test", "password": "wrong"}, expect=401)
        r = call("POST", "/api/team/login", {"email": "ALEX@uni.test", "password": "secret1"})
        ok("sign up, duplicate email refused, wrong password refused, sign in works", r["user"]["id"] == uid["Alex"])
        call("GET", "/api/team/me", token="nonsense", expect=401)

        print("Boards and codes")
        b = call("POST", "/api/team/boards", {"name": "HCI group"}, tok["Alex"])
        ok("board made with a 6-character code, Alex is leader", len(b["code"]) == 6 and b["leader"])
        call("POST", "/api/team/join", {"code": "ZZZZZZ"}, tok["Sam"], expect=404)
        for p in ["Sam", "Priya", "Jordan", "Mei"]:
            j = call("POST", "/api/team/join", {"code": b["code"].lower()}, tok[p])
            ok(p + " joins with the code (any case), and is not leader", j["id"] == b["id"] and not j["leader"])
        outsider = call("POST", "/api/team/signup", {"name": "Out Sider", "email": "out@uni.test", "password": "secret1"})["token"]
        call("GET", "/api/team/board/" + b["id"], token=outsider, expect=404)
        ok("someone not on the board cannot open it", True)
        bid = b["id"]

        print("Calendars")
        for p in ["Alex", "Sam", "Priya", "Jordan", "Mei"]:
            r = call("POST", "/api/team/calendar", {"url": BASE + "/samples/" + p.lower() + ".ics"}, tok[p])
            ok("%s calendar linked: %s work hours this week" % (p, r["week"]["hours"]), r["calendar"] and r["week"]["hours"] > 0)
        call("POST", "/api/team/calendar", {"url": BASE + "/README.md"}, tok["Sam"], expect=400)
        ok("a link that is not a calendar is refused", True)
        bp = call("GET", "/api/team/board/" + bid, token=tok["Sam"])
        ok("members list never includes anyone's calendar link", "samples" not in json.dumps(bp))

        print("Phones")
        for p in ["Alex", "Jordan"]:
            call("POST", "/api/team/push/subscribe", {"subscription": fake_phone()}, tok[p])
        sink = lambda: call("GET", "/__push_sink")["got"]
        call("POST", "/api/team/push/test", token=tok["Alex"])
        ok("test notification delivered (encrypted, signed) to Alex's phone", sink() == 1)
        call("POST", "/api/team/push/test", token=tok["Sam"], expect=400)

        print("Cards, sync and merging")
        r = call("POST", "/api/team/board/%s/sync" % bid, {"cards": [card("H1", uid["Alex"], "Write the intro", 3), card("H2", uid["Alex"], "Book the room")], "nextHand": 2}, tok["Alex"])
        v1 = r["version"]
        ok("Alex's two cards saved", len(r["state"]["cards"]) == 2)
        same = call("GET", "/api/team/board/%s?v=%s" % (bid, v1), token=tok["Sam"])
        ok("polling with the current version says nothing changed", same.get("same"))
        call("POST", "/api/team/board/%s/sync" % bid, {"cards": [card("H1", uid["Alex"], "Old edit that arrives late", 3, t=0)]}, tok["Sam"])
        r = call("GET", "/api/team/board/" + bid, token=tok["Mei"])
        ok("an older change does not overwrite a newer one", r["state"]["cards"][0]["title"] == "Write the intro")
        call("POST", "/api/team/board/%s/sync" % bid, {"cards": [card("H3", uid["Sam"], "Analyse survey", 2, t=5)]}, tok["Sam"])
        r = call("GET", "/api/team/board/" + bid, token=tok["Alex"])
        ok("Sam's card appears for Alex (live update)", any(c["id"] == "H3" for c in r["state"]["cards"]))

        print("Busyness")
        before = sink()
        L = call("GET", "/api/team/board/%s/load" % bid, token=tok["Alex"])
        me = L["me"]
        ok("Alex: %sh = %sh calendar + %sh cards; %s%% of average %sh" % (me["hours"], me["calHours"], me["taskHours"], int(me["ratio"] * 100), L["avg"]),
           me["calHours"] == 40.5 and me["taskHours"] == 4.0 and me["hours"] == 44.5)
        ok("Alex is busier than usual (30%+ above average)", me["busy"])
        ok("suggestions start with the lightest week (Jordan), with a reason", L["suggest"][0]["name"] == "Jordan Bell" and L["suggest"][0]["reason"].startswith("Lightest"))
        ok("leader sees the ranking, busiest first", [r["name"] for r in L["ranking"]][:1] == ["Alex Kim"] and L["ranking"][0]["rank"] == 1)
        Ls = call("GET", "/api/team/board/%s/load" % bid, token=tok["Sam"])
        ok("a member does not get the ranking", "ranking" not in Ls and not Ls["me"]["busy"])
        ok("busy notification sent to Alex once", sink() == before + 1)
        call("GET", "/api/team/board/%s/load" % bid, token=tok["Alex"])
        ok("not sent again the same week", sink() == before + 1)

        print("Hand-off")
        h = card("H2", uid["Jordan"], "Book the room", status="draft", t=int(time.time() * 1000), assignedBy=uid["Alex"])
        call("POST", "/api/team/board/%s/sync" % bid, {"cards": [h]}, tok["Alex"])
        ok("Jordan's phone told about the hand-off", sink() == before + 2)
        L2 = call("GET", "/api/team/board/%s/load" % bid, token=tok["Alex"])
        Lj = call("GET", "/api/team/board/%s/load" % bid, token=tok["Jordan"])
        ok("scores update: Alex's card hours %s -> %s, Jordan's %s" % (me["taskHours"], L2["me"]["taskHours"], Lj["me"]["taskHours"]),
           L2["me"]["taskHours"] == 3.0 and Lj["me"]["taskHours"] == 1.0)

        print("Privacy of files")
        for path in ["/data/store.json", "/team.py", "/server.py", "/.env"]:
            try:
                urllib.request.urlopen(BASE + path, timeout=5)
                ok(path + " hidden", False)
            except urllib.error.HTTPError as e:
                ok(path + " is not served", e.code == 404)
        for path in ["/sw.js", "/manifest.webmanifest", "/icons/icon-192.png", "/team.js"]:
            with urllib.request.urlopen(BASE + path, timeout=5) as r:
                ok(path + " served as " + r.headers.get("Content-Type", ""), r.status == 200)
        print("\nAll %d checks passed." % passed)
    finally:
        srv.terminate()
        out = srv.communicate(timeout=5)[0].decode(errors="replace")
        if "Traceback" in out:
            print(out[-3000:])


if __name__ == "__main__":
    main()
