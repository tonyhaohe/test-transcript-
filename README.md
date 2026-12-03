# Consilium: Concept 1 hi-fi

The hi-fi prototype from a university HCI group design project: a meeting is recorded or a transcript is uploaded, cards are drafted for whoever said they would do something, and each owner confirms their own cards on a shared Kanban board. It was built with AI, following the design decisions the group made.

A working web app for the Concept 1 hi-fi. The product is called Consilium; it was called Meeting Kanban during the build. It runs on a laptop in a browser. No accounts, and no installs beyond Python.

## Run it

From this folder:

```
python3 server.py
```

Then open <http://localhost:8000> in Chrome or Edge. On Windows, use `py server.py` if `python3` is not found. Press Ctrl+C in that window to stop it.

**To draft cards from real meetings**, `server.py` needs an Anthropic API key (from <https://console.anthropic.com>). Make a file called `.env` in this folder containing one line:

```
ANTHROPIC_API_KEY=sk-ant-...
```

then start `server.py` again. `.env` is in `.gitignore`, so the key is never committed. Each meeting costs a few pence of API use. Without a key you can still record and say who is who; making cards then shows an error.

**Just the demo:** double-click `index.html`. Live recording is off that way, but "Play the example meeting" on the Record screen runs the scripted meeting, the same for every tester.

## What you can do

1. **Board.** Cards from earlier meetings, by stage and priority, with the owner's name large. Drag your own card to another column to move it; dropping a checked card on Done opens Mark done for evidence.
2. **Record transcript.** Press it and talk. The laptop microphone is written out live, and each voice is labelled Speaker 1, Speaker 2 and so on. Press "Stop recording". On **Who is who?** choose the member for each speaker (play a line to check; pick the same member twice to merge; move single lines if needed), then **Make cards**: Claude drafts a card for each thing someone said they would do. The small "Upload a transcript" link is the other way in (lines like `Member A: I'll book the room`). "Play the example meeting" runs the old scripted meeting instead (an 18-minute meeting sped up to under 40 seconds).
3. **Your cards.** Each person sees the drafts assigned to them. From the example meeting, Member A gets four drafts. Each asks "Assigned to you from this meeting. Will you do it?" with Yes / Edit / Follow up. One has a mis-heard date to fix. One is a joke to delete (inside Edit). One is not yours: Follow up puts it on the board as "Needs an owner".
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
- **A real meeting:** start `server.py` with a key, press Record transcript, say a few lines with two people ("I'll book the room by Friday", "Can you send the survey?" "Yes, I'll do it tomorrow"), press Stop recording, name both speakers, press Make cards.
- **Upload:** open Upload a transcript (it starts filled with the example meeting), press Continue, check the names, press Make cards: Claude drafts the cards from the text.
- **Reminder and Waiting for:** play the example meeting. Switch to Member C: the board shows a private reminder. Press Next day in the Viewing as menu (it appears once the meeting is in): every card not yet confirmed shows as "Waiting for (owner)". Member A sees no reminder for other people.
- **Change history:** press Change history in the top bar.

## Live recording: what to know

- **First time:** the speech models download from Hugging Face (a few hundred MB), with a progress bar. After that they are kept in the browser and start in seconds. It needs internet the first time and for drafting cards.
- **Privacy:** the sound never leaves the laptop. Only the written transcript, with the names chosen on Who is who?, is sent to Claude to draft cards.
- **Browser:** Chrome or Edge. They use the graphics card (WebGPU) when they can, which is much faster; otherwise it runs on the processor, more slowly.
- **Voice matching is good, not perfect.** One laptop microphone in a room, people talking over each other, or someone answering without a pause can put words with the wrong speaker. Who is who? is where you fix that. If one person keeps being split into two speakers, lower `voiceThreshold` in `data.js`; if two people keep being merged, raise it.
- **Dates:** cards' due dates are worked out from the meeting's date on the app's demo clock (it starts on Tue 1 Dec and moves with Next day).
- The models: [Moonshine](https://github.com/usefulsensors/moonshine) (speech to text, MIT licence) and Microsoft's WavLM speaker verification model (voices), both run through Transformers.js. Drafting uses Claude Sonnet; set `CLAUDE_MODEL` before starting `server.py` to use another model.

## Switches (decisions not made yet)

All are one line each at the top of `data.js`. The name is now decided; the others are not:

| Switch | Default | Other setting |
|---|---|---|
| `APP_NAME` | `"Consilium"` (decided 3 Dec) | Any name; it changes the header, the browser tab and every place the app names itself. |
| `SWITCHES.checkRule` | `"priority"`: High cards get the evidence check; the per-card setting stays hidden. | `"flag"`: each card has a "Check when done" setting, shown and changeable on Your cards and in Edit. It starts on for cards that produce a piece of work. Priority then only orders the board. |
| `SWITCHES.takeNeedsOwner` | `false`: nobody can take a "Needs an owner" card. | `true`: the card shows an "I'll take it" button. |
| `SWITCHES.transcriber` | `"live"`: real microphone, voice matching and Claude drafting (needs `server.py`); the scripted meeting is still offered. | `"demo"`: only the scripted meeting, the same for every tester (decision Q4). |

Which cards "produce a piece of work" (`producesWork: true` in `data.js`): cards whose result is a document, file, data set or list that others use or review. Marked on: clean survey data, draft results section, update the analysis plan, write the task sheet, map study spaces, find two papers, write survey questions. Marked off: actions such as sending an email or reminder, booking a room, asking the library, recruiting responses, piloting the survey, setting up a folder, and the cake joke. This is a suggestion; the owner can change it under the "flag" rule. Member A's four drafts are all actions, so to see a card suggested on, view as Member B, C or D.

## Real and scripted

| Real (works) | Scripted (the same for every tester) |
|---|---|
| All screens, buttons, editing, versions and Restore, Follow up, Delete, Mark done, who may edit, the reminder, Change history | The example meeting: who said what (`data.js`), 43 lines. Like a real meeting, most of it (29 lines) is talk that makes no card: a recap, a decision, a suggestion nobody takes up, asides. |
| Live: recording, transcription, voice matching, Who is who?, and cards drafted by Claude from what was said | The cards drafted from the example meeting, their owners, priorities and reasons |
| Saving between page reloads (in this browser only). Reloading during a recording starts that meeting again; reloading on Who is who? keeps the transcript. | Log-in (there is none) |
| Switching member with "Viewing as" | |
| Upload: pasting text or choosing a file. Live, the cards come from what you upload. | In demo mode, whatever you upload, the cards come from the scripted meeting |
| Adding evidence: pasting a link or choosing a file (only its name is kept) | The evidence check result: whatever you add, the result is the one written in `data.js` (`checks`) |
| | Time: the app's clock starts at Tue 1 Dec 14:40, moves on a minute per action, and "Next day" adds 24 hours |
| | The reminder: shown in the app only, no email or phone notice |

Planted mis-hearing (example meeting only): Member A said "next Thursday"; the transcript heard "next Tuesday", so the room booking is due Tue 8 Dec instead of Thu 10 Dec. (It is new, not the lo-fi's, because Phase 5 uses the same testers.)

## Not built yet

Everything decided for the hi-fi is now built. Left out on purpose: phone layout (Q3), consent and setup screens (Q14). Not decided, so only behind switches: which cards get the check, and how someone takes a "Needs an owner" card.

## Files

| File | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app |
| `transcribe.js`, `transcribe-worker.js` | Live recording: the microphone, finding pauses, grouping voices; the worker runs the speech and voice models |
| `server.py` | Serves the app and drafts cards with Claude, keeping the API key off the page |
| `data.js` | The demo script and the switches: product name, switches, members, earlier cards, the meeting, the drafted cards, the check results. Change this to change the demo. |
| `decision-record.md` | The 15 decisions from the 1 Dec call, with sources and open points |
| `trace.md` | Every screen element and the requirement, feedback line or decision behind it |
| `build-log.md` | How the app was built with AI: prompt, what came out, what changed and why (decision Q5) |

All content is invented. People are Member A to Member E.
