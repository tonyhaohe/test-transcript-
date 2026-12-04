# Consilium: Concept 1 hi-fi

The hi-fi prototype from a university HCI group design project: a meeting is recorded or a transcript is uploaded, cards are drafted for whoever said they would do something, and each owner confirms their own cards on a shared Kanban board. It was built with AI, following the design decisions the group made.

A working web app for the Concept 1 hi-fi. The product is called Consilium; it was called Meeting Kanban during the build. It runs in a browser, on a laptop or online, and installs on a phone as an app. People sign in, make or join a team board with a code, and the board notices when someone's week is much fuller than the team's (see **Team boards** below).

## Run it

From this folder:

```
pip install -r requirements.txt     (once: for phone notifications)
python3 server.py
```

Then open <http://localhost:8000> in Chrome or Edge. On Windows, use `py server.py` if `python3` is not found. Press Ctrl+C in that window to stop it.

**To record real meetings**, `server.py` needs two API keys: one from AssemblyAI (<https://www.assemblyai.com>, writes out the meeting and tells voices apart) and one from Anthropic (<https://console.anthropic.com>, drafts the cards). Make a file called `.env` in this folder containing:

```
ASSEMBLYAI_API_KEY=...
ANTHROPIC_API_KEY=sk-ant-...
```

then start `server.py` again. `.env` is in `.gitignore`, so the keys are never committed. An hour of meeting costs about 50 cents of AssemblyAI (the live transcript plus the final pass) and a few pence of Claude.

**Just the demo:** double-click `index.html` and press **View demo**. Live recording needs `server.py`, but the demo works straight from the file.

## Team boards, busyness and phone notifications

Added 4 Dec 2026, on the branch `team-workload`.

- **Accounts.** Sign in with email and password. The home page lists your boards. **Make a board** (you become its leader) or **Join a board** with its 6-letter code. Everyone on a board sees the same cards; changes appear on the others' screens within a few seconds.
- **Calendar link.** In **Settings**, paste your calendar's secret iCal (.ics) link (the page says where to find it in Google, Outlook and Apple). Only your total hours are used; nobody else sees your events or the link.
- **Busyness.** For this week (Monday to Sunday): hours of calendar events that look like work (meals, gym, all-day and "free" events are left out; overlaps count once) plus the estimated hours of your open cards (each card has an "Estimated hours" field; empty counts as 1 hour). Your score is your hours divided by the team average.
- **The gentle nudge.** At 30% or more above average, a white panel at the top of **Your cards** says "You're busier than usual this week — consider handing off a task." It stays until your week evens out. It lists who could take something, lightest week first, each with a one-line reason; choose one and press **Hand to …** on a card. They confirm it on their Your cards, as with any card given to someone, and it is recorded in **Change history**. Scores update straight away. People with a light week get a calm note pointing to cards that need an owner.
- **Leader only.** The board's leader also has **Team workload**: everyone ranked, busiest first, with the numbers. The server sends the ranking only to the leader.
- **Phone notifications.** Open the app's online address on your phone, add it to your Home Screen (iPhone: Share → Add to Home Screen, then open it from there), then **Settings → Turn on notifications**. You get one quiet notification a week at most when you are much busier than usual, and one when someone hands you a card. **Send a test notification** checks it works.

To try it without real calendars, Settings has five sample calendars (Alex is very busy, Jordan is quiet). They repeat every week, so they always have events.

The numbers to tune are at the top of `team.py`: `BUSY_RATIO` (1.3 = 30%), `DEFAULT_CARD_HOURS`, and `NOT_WORK` (words in an event title that mean it is not work).

### Where things are kept

On a laptop with no settings, accounts and boards are kept in `data/store.json` (never served, never committed). Online, they go in Supabase: one table, made by `supabase/schema.sql`. Only `server.py` talks to it, using the secret key; the browser never sees the database.

### Put it online (about 20 minutes, free)

Phone notifications and installing on a phone need the app online over https.

**1. Supabase (the storage)**
1. Go to <https://supabase.com>, sign in with GitHub, press **New project** (any name, any database password, region London). Wait a minute for it to start.
2. Open **SQL Editor** → **New query**, paste everything in `supabase/schema.sql`, press **Run**.
3. Open **Project Settings** → **API Keys** (or **API**). Copy the **Project URL** and the **secret** key (`sb_secret_…`, or the older `service_role` key). Keep the secret key private.

**2. Render (the server)**
1. Go to <https://render.com>, sign in with GitHub, press **New** → **Web Service**, and pick `test-transcript-tool`.
2. Branch: `team-workload`. Runtime: Python. Build command: `pip install -r requirements.txt`. Start command: `python server.py`. Instance type: Free.
3. Under **Environment Variables** add `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` (from step 1), and, for recording meetings, `ASSEMBLYAI_API_KEY` and `ANTHROPIC_API_KEY`.
4. Press **Create Web Service**. After a few minutes it shows your address, like `https://consilium-xxxx.onrender.com`. Open it, create an account and make a board.

The free plan sleeps after 15 minutes without visits, and the first visit after that takes about 30 seconds. Before a demo or user test, open it a minute early. Busy-week notifications are checked whenever someone opens the board, and every 30 minutes while the server is awake.

### Run the checks

```
pip install -r requirements.txt
python3 tests/test_team.py     # 37 checks: accounts, boards, calendars, busyness, privacy, notifications
python3 tests/test_ui.py       # the screens in Chrome, desktop and phone size (needs: pip install playwright)
```

## The real board and the demo

The app has two boards that never mix:

- **The real board** (what opens by default) starts empty. Real meetings and cards you add go here.
- **The demo** (**View demo** in the top bar) is the original scripted example: a board from Meetings 1 and 2, and Meeting 3, which plays back live with cards appearing as it goes, the same for every tester. A yellow bar and a "Demo" tag show you are in it; **Leave demo** goes back. **Reset demo** (Viewing as menu) starts it again. Nothing done in the demo reaches the real board, or the other way round.

The demo lives in its own file, `demo.js`. To remove it, delete `demo.js` and its `<script>` line in `index.html`; the app works without it and the View demo button disappears.

Boards saved before 3 Dec mixed the two. When the real board first opens, it keeps the cards made from real meetings or added by hand; the scripted cards stay in the demo.

## What you can do

Items 1, 3 to 7 and the "Try" list below walk through the demo, where the scripted cards are. Recording (item 2) and Upload use the real board.

1. **Board.** Cards from earlier meetings, by stage and priority, with the owner's name large. Drag your own card to another column to move it; dropping a checked card on Done opens Mark done for evidence. **Add card** (top right) adds a card by hand: choose who will do it. Your own goes straight on the board; one for someone else waits on their Your cards until they confirm it; with nobody chosen it shows as "Needs an owner".
2. **Record transcript.** Press it and talk. AssemblyAI writes the laptop microphone out live and labels each voice Speaker 1, Speaker 2 and so on. Press "Stop recording": the whole recording then goes over to AssemblyAI's more accurate pre-recorded model for the final words and speakers. On **Who is who?** choose the member for each speaker (play a line to check; pick the same member twice to merge; move single lines if needed), then **Make cards**: Claude drafts a card for each thing someone said they would do. The small "Upload a transcript" link is the other way in (lines like `Member A: I'll book the room`). "Play the example meeting" runs the old scripted meeting instead (an 18-minute meeting sped up to under 40 seconds).
3. **Your cards.** Each person sees the drafts assigned to them. From the example meeting, Member A gets four drafts. Each asks "Assigned to you from this meeting. Will you do it?" with Yes / Edit / Follow up. One has a mis-heard date to fix. One is a joke to delete (inside Edit). One is not yours: Follow up puts it on the board as "Needs an owner", where anyone can open it and give it to someone ("Give it to" on the card).
4. **Card.** Open any card from the board. The owner sees one Edit button. Inside Edit: change the card, see past versions, and Restore one. Other members see no Edit button.
5. **Mark done.** The owner sees Mark done on their card. A checked card (High priority, by default) asks for evidence, a link or a file, and checks it against the card's description. The result is either "Looks done" or "This part seems missing: ...", with Add more evidence or Mark done anyway. Marking done anyway shows "Done (check overridden)". Other cards get a one-tap Done.
6. **Reminder and Next day.** An owner with cards to confirm sees a private reminder (only when viewing as them). "Next day" in the Viewing as menu moves the demo on 24 hours; cards still not confirmed then show on the board as "Waiting for (owner)".
7. **Change history.** A read-only list of every change to every card: when, which card, what changed, where it came from (Meeting N, by hand, or 24 hours passed) and who.

Use the **Viewing as** menu (top right) to switch member. **Next day** and **Reset demo** are in the same menu; Reset puts everything back for the next tester.

## Try the new features in under a minute each

- **Check finds a missing part, then fix it:** as Member A, open "Write the user test task sheet" (In progress), press Mark done, paste any link, press Check it. It says the ratings page seems missing. Press Add more evidence, choose any file, Check it again: Looks done. Press Mark done.
- **Override:** do the same but press Mark done anyway. The board shows "Done (check overridden)", and so does Change history.
- **Looks done first time:** switch to Member E, open "Recruit survey responses", Mark done, paste any link, Check it.
- **One-tap Done:** switch to Member B, open "Find two more study-space papers" (Low), press Mark done.
- **A real meeting:** start `server.py` with both keys, press Record transcript, say a few lines with two people ("I'll book the room by Friday", "Can you send the survey?" "Yes, I'll do it tomorrow"), press Stop recording, name both speakers, press Make cards.
- **Upload:** on the real board, open Upload a transcript, paste a transcript (lines like `Member A: I'll book the room`), press Continue, check the names, press Make cards: Claude drafts the cards from the text.
- **Reminder and Waiting for:** in the demo, play the example meeting (Record transcript). Switch to Member C: the board shows a private reminder. Press Next day in the Viewing as menu (it appears once the meeting is in): every card not yet confirmed shows as "Waiting for (owner)". Member A sees no reminder for other people.
- **Change history:** press Change history in the top bar.

## Live recording: what to know

- **Two passes.** While you talk, AssemblyAI's real-time model (`assemblyai-stt-3-7-realtime`) shows the words and speakers live. When you stop, the whole recording goes to its pre-recorded model (`assemblyai-stt-3-7`), which hears the meeting at once and is more accurate; its result is what you name on Who is who?. If that step fails, the live transcript is kept.
- **Privacy:** the recording goes to AssemblyAI, and the written transcript with the names chosen on Who is who? goes to Claude. The API keys stay in `server.py`; the browser only gets a 60-second token to open the live stream.
- **Browser:** Chrome or Edge.
- **Telling voices apart is good, not perfect.** One laptop microphone in a room, or people talking over each other, can put words with the wrong speaker. Who is who? is where you fix that. If one person is often split into two speakers, lower `maxSpeakers` in `data.js`.
- **Dates:** cards' due dates are worked out from the date the meeting was recorded.
- Settings: the live model and `maxSpeakers` are in `data.js`; set `ASSEMBLYAI_MODEL` or `CLAUDE_MODEL` before starting `server.py` to use other models.

## Switches (decisions not made yet)

All are one line each at the top of `data.js`. The name is now decided; the others are not:

| Switch | Default | Other setting |
|---|---|---|
| `APP_NAME` | `"Consilium"` (decided 3 Dec) | Any name; it changes the header, the browser tab and every place the app names itself. |
| `SWITCHES.checkRule` | `"priority"`: High cards get the evidence check; the per-card setting stays hidden. | `"flag"`: each card has a "Check when done" setting, shown and changeable on Your cards and in Edit. It starts on for cards that produce a piece of work. Priority then only orders the board. |

Which cards "produce a piece of work" (`producesWork: true` in `data.js`): cards whose result is a document, file, data set or list that others use or review. Marked on: clean survey data, draft results section, update the analysis plan, write the task sheet, map study spaces, find two papers, write survey questions. Marked off: actions such as sending an email or reminder, booking a room, asking the library, recruiting responses, piloting the survey, setting up a folder, and the cake joke. This is a suggestion; the owner can change it under the "flag" rule. Member A's four drafts are all actions, so to see a card suggested on, view as Member B, C or D.

## Real and scripted

| Real (works) | Scripted (the same for every tester) |
|---|---|
| All screens, buttons, editing, versions and Restore, Follow up, Delete, Mark done, who may edit, the reminder, Change history | The example meeting in the demo: who said what (`demo.js`), 43 lines. Like a real meeting, most of it (29 lines) is talk that makes no card: a recap, a decision, a suggestion nobody takes up, asides. |
| Live: recording, transcription and speaker labels (AssemblyAI), Who is who?, and cards drafted by Claude from what was said | The cards drafted from the example meeting, their owners, priorities and reasons |
| Saving between page reloads (in this browser only). Reloading during a recording starts that meeting again; reloading on Who is who? keeps the transcript. | Log-in (there is none) |
| Switching member with "Viewing as" | |
| Upload: pasting text or choosing a file. Live, the cards come from what you upload. | In demo mode, whatever you upload, the cards come from the scripted meeting |
| Adding evidence: pasting a link or choosing a file (only its name is kept) | The evidence check result: whatever you add, the result is the one written in `data.js` (`checks`) |
| Time: the real date and time on this laptop. "Next day" (Viewing as menu) adds 24 hours on top, to try the reminder without waiting; Reset clears it | |
| | The reminder: shown in the app only, no email or phone notice |

Planted mis-hearing (example meeting only): Member A said "next Thursday"; the transcript heard "next Tuesday", so the room booking is due Tue 8 Dec instead of Thu 10 Dec. (It is new, not the lo-fi's, because Phase 5 uses the same testers.)

## Not built yet

Everything decided for the hi-fi is now built. Left out on purpose: phone layout (Q3), consent and setup screens (Q14). Not decided, so only behind a switch: which cards get the check.

## Files

| File | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app |
| `transcribe.js` | Live recording: streams the microphone to AssemblyAI and sends the whole recording for the final pass |
| `server.py` | Serves the app, talks to AssemblyAI and Claude, and keeps both API keys off the page |
| `data.js` | Settings for the real board: product name, team, members, switches, live recording settings |
| `demo.js` | The scripted demo: earlier cards, the example meeting, its drafted cards and check results. Delete it (and its line in `index.html`) to remove the demo |
| `decision-record.md` | The 15 decisions from the 1 Dec call, with sources and open points |
| `trace.md` | Every screen element and the requirement, feedback line or decision behind it |
| `build-log.md` | How the app was built with AI: prompt, what came out, what changed and why (decision Q5) |

All content is invented. People are Member A to Member E.
