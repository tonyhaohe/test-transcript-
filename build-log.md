# Build log (decision Q5)

How the hi-fi was built with AI: what was asked, what came out, what we changed and why. Add an entry each time the app is prompted again.

## 1 Dec 2026, evening: first build

**Asked for.** A working laptop web app for Concept 1, built from the 15 decisions of the 1 Dec call ([decision-record.md](decision-record.md)). Four screens (Q2): Board, Record transcript, Your cards, Card with Edit and its history. Laptop only (Q3). Real screens, scripted meeting and cards, one planted mis-hearing (Q4). Runs with one command, no accounts, no internet. Invented team ("Library study-space survey"), people named Member A to Member E. Every element traced to a requirement, a feedback line or a decision ([trace.md](trace.md)). Colours from our deck.

**What came out.** Plain HTML, CSS and JavaScript with no build step, so anyone in the group can open and read it. One script file, `data.js`, holds the meeting and the drafted cards; `app.js` holds the screens. State is kept in the browser, with a Reset in the "Viewing as" menu.

Design choices made while building, each tied to a decision:
- Member A gets four drafts, one for each thing a tester should try: a plain Yes, a mis-heard date to fix (Q4), a card that is not theirs to Follow up (Q11), and a joke to Delete inside Edit (Q11).
- Labels say "Draft" and "Drafted from Meeting 3", without the word AI (Q7 team note).
- The confirm question is "Assigned to you from this meeting. Will you do it?" with Yes / Edit / Follow up (Q10).
- Restore never deletes: it adds a new version, so nothing is lost and the history shows it (Q8).
- Edit is hidden, not greyed out, for anyone but the owner, even if they type the edit address (Q13).

**What we changed after checking it in a browser, and why.**
- Leaving the Upload screen kept an emptied text box, so the second try failed. Now the box resets when you leave.
- Two cards showed a due date while their reason said "no date given". They now have no due date.
- The top bar did not line up with the page content on a wide screen. Aligned.
- On "Your cards", stretching cards to equal heights left a large blank space next to a card being edited. Cards in a row now share a height so the buttons line up, except in a row with an open editor.
- The past versions list wrapped badly in a narrow column. Each version now has a header row with its Restore button.
- After Stop, the panel still said "being drafted" and the transcript sat in a scroll box that cut off the last line. The title changes to "Cards drafted from this meeting" and the full transcript shows.

**What we changed after an independent review, and why.** A reviewer who did not build it checked the app against this record and the trace table. No must-fix issues. We changed:
- Typing on another screen was wiped while a recording played, because every new transcript line redrew the page. Now only the recording screen redraws.
- A double-click on Yes or Follow up recorded the action twice. Now it counts once.
- Keyboard focus was lost after redraws, menus and dialogs. Focus now stays put or returns to the button that opened the menu or dialog, Tab stays inside a dialog, and Escape also cancels an open edit. "Choose a file" can now be reached by keyboard.
- The planted mis-hearing was the same as the lo-fi's ("fourth" for "fourteenth"). Phase 5 uses the same testers (Q15), so it is now new: "next Tuesday" heard for "next Thursday".
- The owner's name on board cards was the same size as the title. It is now larger (Q10).
- The new-card highlight faded before you reached the board. It now shows when the board opens.
- The line under the board's title looked like the rejected Q6 option b. Removed.
- The recording clock ran ahead of the transcript's times. It now follows them.
- After uploading, Back showed the wrong screen; a description could not be cleared; the Record screen did not say how to record again. All fixed.
- The decision record gained two open points (same testers meet the same tasks; how one laptop microphone names speakers) and corrected open points 1 and 4. The trace table gained rows for messages, dialogs, counts and indicators, and five rows were made accurate.

## 2 Dec 2026: the remaining features

**Asked for.** Complete the features the group decided on but put off on 1 Dec, still built with AI from the group's decisions: the read-only Change history page (Q8), Mark done with the evidence check (Q9), and the private reminder with "Waiting for (owner)" and a "Next day" button (Q12). For the check, testers should see both results: one card "Looks done", another "This part seems missing", which they can fix or override. Three things are not decided, so each is one line to change and not decided in the code: the product name, which cards get the check (High priority as recorded, or a per-card setting), and how someone takes a "Needs an owner" card.

**What came out.**
- Mark done on the card, for the owner only. A checked card opens a Mark done page: add a link or a file, press Check it, and a scripted result appears. Member A's "Write the user test task sheet" (a new card from Meeting 2) is the one where a part seems missing; adding more evidence then gives "Looks done". Every other checked card gets "Looks done". Cards that are not checked get a one-tap Done.
- Marking done anyway shows "Done (check overridden)" on the board, on the card and in Change history.
- A private reminder, shown only to the owner, on Your cards and the Board, with the deadline. "Next day" (in the Viewing as menu, next to Reset) moves the demo on 24 hours; cards still not confirmed then show on the board as "Waiting for (owner)", and that is recorded as a change.
- Change history: every change to every card, newest first, with its source (Meeting N, By hand, 24 hours passed) and who. No buttons.
- `data.js` now starts with `APP_NAME` and a `SWITCHES` block (`checkRule`, `takeNeedsOwner`), and marks which cards produce a piece of work.

**What we changed after checking it in a browser, and why.**
- With one waiting card the reminder said "These cards have waited". It now says "This card has".
- While adding more evidence, the "seems missing" message disappeared, so you could forget what to add. It now stays on screen.
- The "Check when done" checkbox in Edit touched its label. Spaced.

**What we changed after an independent review, and why.** A reviewer who did not build it checked the new features against the decision record. One must-fix, which we fixed with the rest:
- Restoring an older version and then the "done" version showed plain "Done", losing "(check overridden)". Each version now keeps whether the check was overridden, so Restore brings it back too.
- You could add evidence a second time while it was still "Checking" and skip the "seems missing" result. The form now hides while checking.
- Change history showed everyone's unconfirmed drafts to every member, although drafts are private until confirmed. Other people's drafts now appear there only once they show on the board as Waiting.
- Keyboard focus fell to the top of the page after Mark done, a check result, one-tap Done, I'll take it and Yes. Focus now goes to the page title or to the result's first button, and the result is announced to screen readers.
- The "Check when done" checkbox on Your cards had no name for screen readers. Named.
- Reloading during "Checking" lost the evidence. The result is now saved straight away.
- Pressing Next day before the meeting was in put Meeting 3 on the wrong day. Next day now appears only once the meeting is in.
- Typing the Mark done address for a card that needs no check opened the evidence page. It now shows the card. The tab title follows the page actually shown.
- Small fixes: the chip says "Waiting" (not "Waiting 24 hours", which went wrong after two days); Change history rows are even; a card is highlighted on the board only just after you confirm it.

## 3 Dec 2026: the name

**Asked for.** Rename the product to Consilium. Until now it was called Meeting Kanban, the concept name on slide 99.

**What came out.** One line changed in `data.js` (`APP_NAME`), which renames the header, the browser tab and every place the app names itself. The README title, trace table and decision record (open point 12) follow. The other two switches were left as they were, since they are not decided.

## 3 Dec 2026: a richer example meeting

**Asked for.** At the author's request, enrich the example transcript so it reads like a real student project meeting: still invented, about 35 to 45 lines, most of them making no card, with the planted mis-hearing kept.

**What came out.** Meeting 3 grew from 14 lines to 43, running 14:20 to 14:38. It opens with a recap of last week, settles a decision that is not a task (the survey closes on Friday), has a suggestion nobody takes up (a focus group), a line that trails off, an aside about the shared folder, one member volunteering another, a vague deadline ("by the end of next week") and a wrap-up. Only 14 lines lead to a card; the other 29 make none. The same eight cards are drafted, each from its own lines. The planted mis-hearing is unchanged: heard "next Tuesday", said "next Thursday". Playback is faster, so the recording still ends in under 40 seconds. Upload a transcript uses the same lines.

**What we changed after an independent review, and why.** A reviewer who did not write the meeting checked each card against its lines and read it for naturalness.
- The survey closed on the 9th but the data was cleaned by the 4th, before it closed. The survey now closes on Friday and the data is cleaned by Monday (the card's due date moved to Mon 7 Dec).
- "Book the room ... next Tuesday" read as the test date. It is now "by next Tuesday", a booking deadline.
- Two lines sounded written for the software ("I'll update the analysis plan with the two new questions by Thursday", "it's urgent"). Both now sound like people: "I'll add them by Thursday", "It's quite urgent, we can't run the test without it."
- Small wording changes for British English and less repetition; one earlier card's check result no longer mentions 50 responses, since the meeting agrees 41 is enough.

## 3 Dec 2026: drag and drop on the board

**Asked for.** At the author's request, let cards be dragged between the board's columns. This is not one of the 15 decisions; it is a quicker way to do what Edit already allows.

**What came out.** Changes in `app.js` and `styles.css` only; no new files.
- Only the owner can drag their own confirmed card, the same rule as Edit (Q13). Other people's cards, "Needs an owner" cards and "Waiting for" cards do not move.
- Dropping on To do or In progress moves the card. It is kept as a new version and in Change history as "Moved to … (dragged on the board)" (Q8).
- Dropping on Done does not skip the check (Q9). A checked card opens its Mark done page for evidence; other cards are marked done in one go. While you drag, the Done column says which will happen.
- Dragging a done card back out clears "check overridden", as Edit already did.
- The column under the card is outlined, and the dragged card fades.
- Order inside a column still follows priority then due date (1.3), so dropping only changes the column, not the position.

**Checked in a browser.** Each case above was tried by script in Chrome: the owner's card moves and is recorded; a High card dropped on Done opens Mark done; a Low card is marked done; someone else's card does not move; no errors.

**Not covered.** Dragging needs a mouse or trackpad. Keyboard users and touch screens still change the stage through Edit and Mark done (phone layout is out of scope, Q3).

## 3 Dec 2026: live transcription with voice matching

**Asked for.** At the author's request, replace the scripted meeting with real transcription. Open source, good enough on a laptop; voice matching so lines get the right speaker, with no set-up beforehand ("automatic, name after"); and cards drafted by an AI model with an API key. This changes decision Q4 (see open points 13 and 14).

**What came out.**
- `transcribe.js` reads the laptop microphone, cuts speech into chunks at pauses, and groups chunks by voice. `transcribe-worker.js` runs two open models in the browser through Transformers.js: Moonshine (speech to text) and WavLM speaker verification (a "voice fingerprint" per chunk). Close fingerprints become one speaker, live; when recording stops, all chunks are grouped again using the whole meeting.
- A new **Who is who?** screen after Stop: one panel per speaker with their longest line, a Play button and a member picker ("Someone else" for visitors). Picking one member for two speakers merges them; single lines can be moved. Uploaded transcripts come here too, with names matched to members.
- `server.py` (Python standard library only) serves the app and sends the named transcript to Claude, which returns cards through a fixed tool schema. The server checks every field (owners must be members, dates must be real, lines must exist) so a bad answer cannot break the app. The key sits in `.env`, which is git-ignored and never served.
- Drafts from Claude join the existing flow unchanged: each owner confirms on Your cards; a card with no owner goes to the board as "Needs an owner". Meetings now number on (Meeting 4, 5 ...) with "Record another meeting".
- The scripted meeting stays: "Play the example meeting" on the Record screen, or `transcriber: "demo"` in `data.js`. Opening `index.html` by double-click still works for it.

**Checked, and how.** The real models cannot be downloaded in the build environment, so they were not run here. Everything around them was tested in Chrome by script: a fake microphone playing a 20-second recording of two different "voices" taking turns, a stand-in worker that tells the voices apart by pitch, and a stand-in for Claude's API. Speech was found at the right moments (six turns), grouped into the right two speakers, named, drafted, and confirmed on Your cards; a no-owner card reached the board as Needs an owner. Also tried: upload with names matched, no API key (warning, then a clear error on Make cards), reload on Who is who? (transcript kept), Discard, double-clicked `index.html` (live off, example meeting plays as before), and the drag and drop checks. `server.py` was tested against a fake API: bad owners, dates and line numbers are cleaned, and `.env` and `server.py` cannot be downloaded.

**Still to check on a real laptop.** The first model download, speed on the group's laptops (WebGPU or not), how well voices are told apart in a real room, and the drafting quality on a real meeting. `voiceThreshold` in `data.js` may need tuning after the first try.

**Fixed after the first run on a real laptop (3 Dec).** Tested in the author's own Chrome with the real models and the author's API key:
- Claude's API refused the request (forcing a tool is not supported on the model used). Card drafting now uses structured outputs (`output_config.format`), which all current models support.
- The voice model ran on the processor and took over a second per chunk, so the transcript fell behind. It now runs on the graphics card when there is one: about 0.2 s for 3 s of speech.
- Chrome can keep sound paused if the audio starts long after the click (the model download sits in between). The audio now starts at the click.
- With the real models, two real speakers taking turns were written out word for word and grouped correctly (Speaker 1, 2, 1, 2).

## 3 Dec 2026, evening: transcription moves to AssemblyAI

**Asked for.** After trying it, the author found Moonshine's words not good enough, and wanted a service that is accurate and good at telling many voices apart. Being local was not a requirement. Comparisons of AssemblyAI and Deepgram favoured AssemblyAI on telling speakers apart, so the author chose AssemblyAI.

**What came out.**
- `transcribe.js` now streams the microphone to AssemblyAI's real-time model for the live transcript, with speaker labels. A turn shows first as "Not sure yet" and updates in place as AssemblyAI firms it up.
- When you stop, the whole recording (kept in the page's memory) goes through `server.py` to AssemblyAI's pre-recorded model, which hears the whole meeting at once; its words and speakers replace the live ones before Who is who?. If it fails, the live transcript is kept with a note. If the live stream drops mid-meeting, recording carries on.
- `server.py` gives the browser a 60-second AssemblyAI token for the live stream, so neither key ever reaches the page. The model names can be changed without code changes; an unknown pre-recorded model name falls back to AssemblyAI's default.
- The in-browser models (Moonshine, WavLM) and `transcribe-worker.js` are gone. Who is who?, card drafting and the rest are unchanged.

**Checked, and how.** AssemblyAI cannot be reached from the build environment, so it was tested against a stand-in: a fake microphone in Chrome, a fake AssemblyAI live stream and a fake pre-recorded API. Checked: the browser opens the stream with a token (never the key) and the right model and settings; turns update in place; the full recording uploads as a 16 kHz WAV of the right length; the final pass replaces the live lines; naming, drafting and confirming work; a failed final pass keeps the live lines; a refused key gives a clear message; an unknown model name falls back.

**Still to check with the real service.** Accuracy and speaker labels on a real meeting in a real room, and how long the final pass takes for a long meeting.



## 3 Dec 2026: a message when dragging someone else's card

**Asked for.** At the author's request, tell the viewer when they try to drag another person's card, instead of nothing happening.

**What came out.** Someone else's card on the board can now be picked up, but the drag is cancelled at once and a message says "This is (owner)'s card. Only they can move it." The card does not move, so only the owner still changes a card (Q13). "Needs an owner" cards have no owner and stay as they were.

## 3 Dec 2026, evening: Add card

**Asked for.** An "Add card" feature on the board, where you can assign people.

**What came out.**
- An "Add card" button on the board opens a New card page: title, "Who will do it?", due, priority, stage and description (the same fields as Edit).
- "Who will do it?" starts on you. Your own card goes straight on the board. A card for someone else goes to their Your cards to confirm ("Assigned to you by Member A. Will you do it?"), with the same private reminder and "Waiting for" after 24 hours as cards from meetings. "Nobody yet" puts it on the board as Needs an owner. A line under the choice says which will happen.
- Cards say where they came from: "Added by hand" on the board, "Added by Member A" on the card and in Change history. Whoever added a card for someone else sees it in Change history; other members do not until it is on the board.
- One owner per card, as everywhere else in the app (open point 15).

**Checked in a browser.** Adding with no title (asks for one), for yourself, for another member (they see it, confirm it, and it lands in the chosen column), with nobody, then Next day (shows as Waiting for), dragging your own added card, and no errors.

## 3 Dec 2026, evening: giving a "Needs an owner" card to someone

**Asked for.** Cards with no owner should be assignable to an owner.

**What came out.** A "Needs an owner" card's Owner panel now has "Give it to" (every member, you first) and "Assign", for anyone. Yourself: the card is yours at once. Someone else: it goes to their Your cards to confirm ("Assigned to you by Member A"), with the reminder and Waiting for after 24 hours; their Follow up hands it back. This settles open point 2, so the "I'll take it" switch is removed.

**Checked in a browser.** Taking a card yourself; giving one to another member, who sees and can follow it up; a third member then taking it; a followed-up card from the example meeting given to someone else; Next day showing it as Waiting for. No errors.

## 3 Dec 2026, evening: real times

**Asked for.** Make the times in Change history (and everywhere else) work properly.

**What came out.** The pretend clock (starting Tue 1 Dec 14:40, one minute per action) is gone. Every change is stamped with the real date and time, to the second, so Change history shows when things really happened and in the right order. Reminder deadlines are 24 real hours after a card was drafted or given to someone. "Next day" still skips 24 hours on top of real time, to try the reminder without waiting; the Viewing as menu shows how many days are skipped, and Reset clears them. New meetings are dated the day they are recorded, so Claude works out due dates ("by Friday") from the real date. Saved boards from before are converted; their earlier entries keep the old pretend times.

**Checked in a browser** with a fixed clock: stamps and order in Change history, the reminder deadline, Next day (Waiting for appears, stamped 24 hours after), Reset, and converting a board saved before this change. The earlier tests (add card, assign owner, versions and Restore, drag and drop) still pass.

## 3 Dec 2026, evening: the demo kept apart

**Asked for.** A button to see the original demo (the scripted board and the meeting where cards appear as it plays), kept apart from the real board so the two never mix and the demo can be removed, as a reference point.

**What came out.**
- Two boards, each saved on its own: the **real board** (opens by default, starts empty) and the **demo** (the original scripted board and Meeting 3). "View demo" in the top bar opens the demo, which shows a yellow bar and a "Demo" tag; "Leave demo" goes back. Nothing done in one appears in the other.
- The scripted content moved out of `data.js` into its own file, `demo.js`. Deleting `demo.js` and its line in `index.html` removes the demo; the app still works and the button disappears. `data.js` now holds only the real board's settings.
- The real board always records live; the demo always plays its script. The old `transcriber` switch and "Play the example meeting" on the real board are gone.
- "Reset demo" only appears in the demo. On the real board, "Back to today" clears days skipped with Next day.
- Boards saved before this were mixed. When the real board first opens, it takes the cards made from real meetings or added by hand, and their meetings; the scripted cards are left to the demo, which starts fresh.

**Checked in a browser.** Empty real board; opening the demo and playing its meeting; cards added in one board not showing in the other; the app with `demo.js` missing (no button, no errors, even when it was last on the demo); moving over an old mixed save; and every earlier test (add card, assign owner, versions, real times, drag and drop, live recording against the stand-in AssemblyAI) on the right board.


## 4 Dec 2026, night: team boards, busyness and phone notifications

**Asked for.** Accounts; a home page to make boards and join them by code; a calendar link per person; a busyness score (booked hours divided by the team average), with the ranking for the leader only; a gentle, lasting note on Your cards at 30% above average; who to hand off to, lightest first, with a reason each; one-click hand-off that updates scores live and is recorded in Change history; an installable phone app with gentle notifications.

**What came out.** `team.py` (server: accounts, boards, codes, merging changes, reading .ics calendars including repeats, busyness, Web Push), `team.js` (sign in, home page, settings, keeping the board in step), changes in `app.js` (workload panel, hand-off, Team workload page for the leader, an Estimated hours field), `sw.js` and `manifest.webmanifest` (phone app and notifications), sample calendars in `samples/`, `supabase/schema.sql`, `render.yaml`.

**Decisions made on the way.** Supabase is used only as storage, through the server, rather than for sign-in too. This keeps the database key, everyone's calendar links and the ranking on the server, and let everything be tested end to end before going online. Busyness is kept simple for now (calendar work hours + card hours); overlap between a card and the calendar block for it is not yet worked out. The busy notification is sent at most once a week per board; there is no repeated nagging.

**Checked.** `tests/test_team.py` (37 checks against the real server, including encrypted notifications delivered to a stand-in phone) and `tests/test_ui.py` (sign up, make a board, link a calendar, add cards, the busy panel, hand-off, Change history, Team workload, the other person confirming on a phone, live update back, the demo). Not checkable from here: Supabase itself and delivery to a real phone, which need the app online.
