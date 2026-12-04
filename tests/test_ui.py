"""
Browser check of the team screens (Chrome, desktop and phone sizes).
    python3 tests/test_ui.py      (needs: pip install playwright)
Screenshots go to tests/shots/.
"""
import json, os, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8766
BASE = "http://localhost:%d" % PORT
SHOTS = os.path.join(ROOT, "tests", "shots")
os.makedirs(SHOTS, exist_ok=True)


def call(method, path, body=None, token=None):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read() or b"{}")


def main():
    store = os.path.join(tempfile.mkdtemp(), "store.json")
    envv = dict(os.environ, TEAM_TEST="1", TEAM_STORE_FILE=store, SUPABASE_URL="", SUPABASE_SERVICE_KEY="")
    srv = subprocess.Popen([sys.executable, "server.py", str(PORT)], cwd=ROOT, env=envv, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    errors = []
    try:
        time.sleep(1.5)
        # Four teammates already set up through the API; Alex signs up in the browser.
        tok, uid = {}, {}
        for p in ["Sam Lee", "Priya Shah", "Jordan Bell", "Mei Chen"]:
            r = call("POST", "/api/team/signup", {"name": p, "email": p.split()[0].lower() + "@uni.test", "password": "secret1"})
            tok[p.split()[0]], uid[p.split()[0]] = r["token"], r["user"]["id"]
            call("POST", "/api/team/calendar", {"url": BASE + "/samples/" + p.split()[0].lower() + ".ics"}, r["token"])

        with sync_playwright() as pw:
            br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True)
            ctx = br.new_context(viewport={"width": 1366, "height": 900})
            page = ctx.new_page()
            page.on("console", lambda m: m.type == "error" and errors.append("console: " + m.text))
            page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
            page.goto(BASE)
            page.wait_for_selector("text=Sign in")
            page.screenshot(path=SHOTS + "/01-sign-in.png")
            page.click("text=Create an account")
            page.fill("#t-name", "Alex Kim"); page.fill("#t-email", "alex@uni.test"); page.fill("#t-pw", "secret1")
            page.click("button:has-text('Create account')")
            page.wait_for_selector("text=Your boards")
            page.fill("#t-bname", "HCI group project"); page.click("button:has-text('Make board')")
            page.wait_for_selector(".topbar >> text=HCI group project")
            print("ok  sign up and make a board in the browser")
            code = page.evaluate("window.TEAM.board.code")
            for p in tok:
                call("POST", "/api/team/join", {"code": code}, tok[p])
            # Settings: link a sample calendar
            page.goto(BASE + "/#/settings")
            page.wait_for_selector("text=Your calendar")
            page.click("button.linkish:has-text('Alex')")
            page.wait_for_selector("text=Linked. This week")
            print("ok  calendar linked from Settings:", page.inner_text(".ok-line"))
            page.screenshot(path=SHOTS + "/02-settings.png", full_page=True)
            # Add two cards by hand, one with an estimate
            for title, hours in [("Write the literature review", "4"), ("Book the usability lab", "")]:
                page.goto(BASE + "/#/new")
                page.fill("#f-title", title)
                if hours: page.fill("#f-hours", hours)
                page.click("button:has-text('Add card')")
                page.wait_for_selector(".tile >> text=" + title)
            print("ok  cards added with an hours estimate")
            time.sleep(1)
            page.evaluate("window.TEAM.refreshLoad()")
            page.goto(BASE + "/#/cards")
            page.wait_for_selector(".workload.busy", timeout=15000)
            print("ok  busy panel on Your cards:", page.inner_text(".workload.busy h2"))
            page.screenshot(path=SHOTS + "/03-your-cards-busy.png", full_page=True)
            first = page.inner_text(".wl-person.on b")
            print("ok  top suggestion:", first, "|", page.inner_text(".wl-person.on .wl-who span"))
            page.click(".wl-person:not(.on) >> nth=0")  # choose someone else, one click
            chosen = page.inner_text(".wl-person.on b")
            page.click(".wl-card button >> nth=0")
            page.wait_for_selector("#toast.show")
            print("ok  handed off to", chosen, "->", page.inner_text("#toast"))
            page.goto(BASE + "/#/history")
            page.wait_for_selector("text=Handed off to")
            print("ok  hand-off recorded in Change history")
            page.screenshot(path=SHOTS + "/04-history.png")
            page.goto(BASE + "/#/team")
            page.wait_for_selector(".wl-table")
            page.wait_for_timeout(1500)
            print("ok  leader sees Team workload:", page.inner_text(".wl-table tbody tr >> nth=0").replace("\t", " | "))
            page.screenshot(path=SHOTS + "/05-team-workload.png", full_page=True)

            # The person it was handed to, on a phone
            who = [p for p in tok if chosen.startswith(p)][0]
            phone = br.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
            pp = phone.new_page()
            pp.on("pageerror", lambda e: errors.append("phone pageerror: " + str(e)))
            pp.goto(BASE)
            pp.wait_for_selector("text=Sign in")
            pp.fill("#t-email", who.lower() + "@uni.test"); pp.fill("#t-pw", "secret1")
            pp.click("button:has-text('Sign in')")
            pp.wait_for_selector("text=HCI group project")
            pp.click("button:has-text('Open')")
            pp.goto(BASE + "/#/cards")
            pp.wait_for_selector("text=Assigned to you by Alex Kim")
            print("ok  %s sees the handed-off card to confirm, on a phone" % who)
            ok_nav = pp.locator(".nav >> text=Team workload").count() == 0
            print("ok  %s has no Team workload page" % who if ok_nav else "FAIL team nav visible")
            pp.screenshot(path=SHOTS + "/06-phone-your-cards.png", full_page=True)
            pp.click("button:has-text('Yes')")
            time.sleep(1.5)
            # Live update back on Alex's screen
            page.goto(BASE + "/#/board")
            page.wait_for_timeout(6500)
            txt = page.inner_text(".board")
            print("ok  Alex's board shows it as %s's now" % who if who in txt else "FAIL live update")
            sw = page.evaluate("navigator.serviceWorker.getRegistration().then(r => !!r)")
            print("ok  service worker registered" if sw else "FAIL no service worker")
            page.goto(BASE + "/#/board"); page.click("[data-act=space-demo]"); page.wait_for_selector("text=You are in the demo")
            print("ok  demo still works")
            page.click("text=Back to the real board"); page.wait_for_selector(".topbar >> text=HCI group project")
            print("ok  back to the real board")
            pp.goto(BASE + "/#/settings"); pp.wait_for_selector("text=Phone notifications")
            pp.screenshot(path=SHOTS + "/07-phone-settings.png", full_page=True)
            br.close()
        print("\nErrors:", errors or "none")
    finally:
        srv.terminate()
        out = srv.communicate(timeout=5)[0].decode(errors="replace")
        if "Traceback" in out:
            print(out[-3000:])


if __name__ == "__main__":
    main()
