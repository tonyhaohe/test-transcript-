# Trace table: every screen element to its reason

Each element on screen traces to a requirement (slide 89: 1.1 to 2.2), a feedback line (deck slide number) or a board decision (Q1 to Q15, see [decision-record.md](decision-record.md)). Slide numbers use the 1 Dec deck, title slide = 1.

Requirements (slide 89): 1.1 store each task's progress; 1.2 assign people to tasks; 1.3 organise tasks by priority; 1.4 let each task hold its own context; 1.5 lessen the burden on users; 1.6 transcribe meetings; 1.7 get every member to engage; 2.1 transcripts at least 70% accurate; 2.2 simple to set up.

## On every screen (top bar)

| Element | Traces to |
|---|---|
| Product name "Consilium", from one constant (`APP_NAME`) | The author's decision of 3 Dec (the concept was called Meeting Kanban on s99 and during the build); one line to change |
| Team name "Library study-space survey" | Placeholder content: the brief for the build asks for an invented team (no requirement behind it) |
| "Board" tab | Q2 (screen 1) |
| "Your cards" tab with a count of cards waiting for you | Q2 (screen 3); 1.7 (each member sees what waits for them) |
| "Change history" tab | Q8 (a separate read-only Change history page); s88 (teammates) "make the version control page more obvious" |
| "Record transcript" button, always visible | Q1; s94 and s88 "rename to Record transcript"; 1.6 |
| Button turns red with "Recording" and a running time while a meeting records | 1.6; Q6 (makes clear what is happening) |
| "Viewing as" menu to switch member | Q13 (owner-only Edit needs a way to switch person); Q2 and Q4 (log-in is faked) |
| "Reset demo" inside that menu | Q4 (same start for every tester) |
| "Now: …" (the real time, with any skipped days) and "Next day (skip 24 hours)" inside that menu | Q12 and Q2 ("a Next day button in the demo"); real times since 3 Dec, the author's request |
| Plain page title on each screen | Q6 |

## The real board and the demo (since 3 Dec)

| Element | Traces to |
|---|---|
| "View demo" in the top bar opens the scripted demo; "Leave demo" and "Back to the real board" return | Q4 (the scripted demo stays as a reference point); the author's request of 3 Dec to keep it apart from the real board |
| Yellow bar "You are in the demo …" and a "Demo" tag next to the name | Q6 (always clear which board you are on) |
| Separate saved boards: nothing done in one appears in the other | The author's request of 3 Dec (not mixed) |
| The demo lives in `demo.js`; deleting it removes the demo and its button | The author's request of 3 Dec (removable) |
| Real board starts empty, with "This is your team's board. Record a meeting or add a card to start." | Q6; 2.2 |
| "Reset demo" only in the demo; on the real board, "Back to today" clears skipped days | Q4 (same start for every tester); the real board is never wiped by a reset |

## Screen 1: Board

| Element | Traces to |
|---|---|
| Columns To do, In progress, Done with counts | 1.1 |
| Cards sorted High, Medium, Low (then by due date) | 1.3 |
| Priority chip on each card | 1.3 |
| Due date on each card | 1.1, 1.4 |
| Owner's name large (larger than the card title), with a coloured initial, on every card | Q10; 1.2 |
| "Meeting 2" / "Meeting 3" on each card not yet done | 1.4; s81 "see where each item came from" |
| "Done" mark on done cards | 1.1 |
| "Needs an owner" card (dashed outline, no owner) | Q11 |
| Only confirmed cards and "Needs an owner" cards show; drafts do not | Q7 (draft until the owner confirms); lo-fi screen 2 "nothing is on the board until its owner confirms" |
| A newly confirmed card is highlighted when you next open the board | Q6 (make clear what just changed) |
| No banner line and no line under the title | Q6 (option a, not option b) |
| Click a card to open it | Q2 (screen 4) |
| Drag your own card to another column to move it | Not a board decision: added 3 Dec at the author's request; 1.1, 1.5 (a quicker way to change stage than Edit) |
| Only the owner's cards can be dragged; others' cards do not move | Q13 (only the owner changes a card) |
| Trying to drag someone else's card shows "This is (owner)'s card. Only they can move it." | Q13; Q6 (make clear what is happening). Added 3 Dec at the author's request |
| Dropping on Done goes through Mark done: a checked card opens the evidence page, others are marked done in one go; the Done column says which while you drag | Q9 (the check cannot be skipped by dragging) |
| The column under the card is outlined while dragging | Q6 (make clear what will happen) |
| Each drag is kept as a version and in Change history ("Moved to … (dragged on the board)") | Q8 |

## Screen 1b: New card (Add card on the board)

| Element | Traces to |
|---|---|
| "Add card" button on the board | The author's request of 3 Dec (cards that were not said in a meeting); 1.1, 1.2 |
| Form: title, "Who will do it?", due, priority, stage (To do or In progress), description | 1.1, 1.2, 1.3, 1.4; the same fields as Edit (Q8) |
| "Who will do it?" starts on you; each member, or "Nobody yet" | 1.2; Q11 (Needs an owner) |
| A card for yourself goes straight on the board | Q7 (the owner has, in effect, confirmed it) |
| A card for someone else waits on their Your cards ("Assigned to you by Member A. Will you do it?"), with the same reminder and Waiting for after 24 hours | Q7 and Q10 (each owner confirms their own cards); Q12 |
| Help line under the owner changes with the choice; a side panel says who sees it | Q6 (says what will happen) |
| "Added by hand" on the tile, "Added by Member A" on the card and in its history | 1.4; s81 "see where each item came from" |
| One owner per card | Q10 (one owner's name, large) |

## Screen 2: Record transcript

| Element | Traces to |
|---|---|
| Start panel: microphone, "Record this meeting", one sentence on what happens | Q1; Q6; s94 "not obvious ... that Record meeting creates them" |
| Large "Record transcript" button | Q1; s94; 1.5 and 2.2 (one button) |
| Small "Upload a transcript" link | Q1 option c |
| Recording bar: "Recording", meeting time, "This laptop's microphone" | 1.6; Q1 (meeting in the room) |
| "Stop and make cards" button; it pulses when the meeting has ended | 1.5; 1.6 |
| "Listening" indicator under the newest line | 1.6; Q6 (shows the app is still recording) |
| Line count and card count in the two panel headings | Q6 (says what you are looking at) |
| Transcript panel: time, speaker and words for each line, arriving live | 1.6; Q1 team note (every line names its speaker) |
| A realistic 43-line meeting where most lines make no card (recap, a decision, a suggestion not taken up, asides) | 1.5 (the app picks tasks out of real talk and leaves chatter alone); the author's request of 3 Dec to enrich the example transcript |
| Panel "Cards being drafted from this meeting", each draft with owner and due date | Q7 (team wording, no "AI"); s88 (teammates) "make it clear the actions being generated during meeting are the cards that you will get" |
| "Draft" label on each drafted card | Q7 |
| "Making cards" step after Stop | s94 "AI's role unclear" (shows that Stop makes the cards) |
| Summary "Meeting 3 is in ... 8 cards drafted for 5 people. Each owner confirms their own." | Q7; 1.2; 1.7 |
| "Confirm your cards (4)" button | Q2 (flow Record to Your cards); 1.7 |
| Panel retitles to "Cards drafted from this meeting" and shows each card's state | Q6 (title says what you are looking at) |
| Note (in the demo): "This demo has one scripted meeting. To play it again, choose Reset demo" | Q4 (scripted, same for every tester) |

## Screen 2, live (switch `transcriber: "live"`, the default since 3 Dec)

| Element | Traces to |
|---|---|
| Real laptop microphone, written out live by AssemblyAI | 1.6; 2.1; the author's request of 3 Dec for real, accurate transcription (open point 13) |
| Each line labelled Speaker 1, 2 ... by AssemblyAI, with a numbered colour dot; "Not sure yet" until it decides | Open point 10 (one laptop microphone, speaker labels with no set-up); Q14 (no set-up screen) |
| After Stop, the whole recording is transcribed again for the final words and speakers ("Finishing the transcript") | 2.1 (the more accurate model); 1.2 (cards go to the right person) |
| "Voices heard" panel with lines per speaker | Q6 (says what is happening); 1.6 |
| Microphone level bar and "Writing up what was just said…" | Q6 (shows the app is hearing and working) |
| "Getting ready" while it connects | Q6 (says why it waits) |
| "Start the app with server.py" panel when opened by double-click, with a link to the demo | 2.2; Q4 (the scripted meeting stays available, in the demo) |
| Note that the recording goes to AssemblyAI and the transcript to Claude | Q14 and open point 14 (consent) |
| Warning when server.py is missing either API key or cannot be reached | Q6; 2.2 |
| If the final pass fails, the live transcript is kept, with a note saying so | 1.5 (a meeting is never lost) |
| "Making cards" while Claude drafts | Q7; s94 "AI's role unclear" |
| Cards with no owner named go straight to the board as "Needs an owner" ("Nobody took it on in the meeting") | Q11 |
| "Record another meeting" (Meeting 4, 5 ...) | 1.1 (the board keeps growing across meetings) |

## Screen 2c: Who is who? (live only)

| Element | Traces to |
|---|---|
| Title "Who is who?" with the meeting and date | Q6 |
| One panel per speaker: line count, their longest line, "Play this line", "Who is this?" with each member or "Someone else" | Open point 10; 1.2 (cards go to the right person) |
| Choosing the same member for two speakers merges them | Open point 10 (grouping can split one person) |
| Each transcript line can be moved to another speaker | Open point 10 (grouping can put a line with the wrong person) |
| "Make cards" asks for every speaker to be named first | 1.2 |
| "Discard this meeting", with a confirm dialog | Q6 (undoable choices are confirmed) |
| Uploaded transcripts come here too, names matched to members where they agree | Q1 option c; 1.2 |

## Screen 2b: Upload a transcript

| Element | Traces to |
|---|---|
| Title "Upload a transcript", link back to Record transcript | Q1 option c |
| Text box (pre-filled with the scripted meeting) and "Choose a file" | Q1 option c; Q4 (same meeting for every tester) |
| Hint "Each line needs the speaker's name" | Q1 team note; board response to Q1 (the sample upload needs speaker labels) |
| "Make cards" and "Cancel"; error if the box is empty | Q1 |

## Screen 3: Your cards ("Cards from today's meeting")

| Element | Traces to |
|---|---|
| Title "Cards from today's meeting"; line naming the meeting and that these are assigned to you | Q6 (its own example title); s88 (teammates) "make it clear that you are now looking at cards that came from the meeting" |
| Only the viewer's own drafts | 1.2; lo-fi screen 3 "each owner sees only their own cards"; Q13 |
| "Draft" label | Q7 |
| Card title | 1.4 |
| Owner's name large | Q10 |
| Suggested priority with its reason | 1.3; lo-fi screen 3 |
| Due date | 1.1, 1.4 |
| "Where it came from": time, speaker and words | 1.4; 2.1 (the source words let the owner spot a mis-hearing); s81 "see where each item came from" |
| Question "Assigned to you from this meeting. Will you do it?" | Q10 (the board's rewording after the Q7 team note, without "AI") |
| Buttons Yes / Edit / Follow up | Q10; Q11; see open point 1 in the decision record (Yes or Accept) |
| Edit: title, due date, priority (with the suggestion shown), description; "Save and confirm" | 2.1 correction path; 1.3; s94 "Edit button" |
| "Delete card" inside Edit, with a confirm step that points to Follow up for real tasks | Q11 option c |
| Follow up puts the card on the board as "Needs an owner" | Q11 |
| Empty states (nothing yet, all caught up) | Q6 (says what you are looking at) |

## Screen 4: Card

| Element | Traces to |
|---|---|
| Title "Card", with Board and stage above it | Q6; s88 (teammates) "change the card view so its obvious its card view" |
| Card title and description | 1.4 |
| "Where it came from": meeting, time, speaker and words | 1.4; s81 |
| "This card's history": drafted, edited, confirmed, restored, with times and who | Q7 ("Drafted from Meeting 3" in its history); Q8; 1.1 |
| Side panel: owner (large), priority (with the suggestion if changed), due, stage, from which meeting | Q10; 1.1, 1.2, 1.3, 1.4 |
| "Needs an owner" and who followed it up, for a followed-up card | Q11 |
| One Edit button, shown only to the owner (hidden, not greyed out, for everyone else) | Q8; Q13; s94 "greyed-out items were confusing" |
| No owner notes | Q6; s88 "no need for owners notes" |

## Screen 4b: Edit card

| Element | Traces to |
|---|---|
| Title "Edit card" with breadcrumb | Q6 |
| Fields: title, due, priority, stage (To do, In progress; Done only if the card is already done), description; Save changes, Cancel | Q8; 1.1; 1.3 |
| "Past versions": each version with time, who (or "Drafted from Meeting 3" for the first version of a drafted card), what changed, and "Restore"; current marked | Q8; s94 "an Edit button with undo inside, not undo on every row"; 2.1 correction path |
| Restore adds a new version (nothing is lost) and a history line | Q8; 1.1 |
| "Delete card" with confirm | Q11 option c |
| Only the owner can open it, even by typing the address | Q13 |

## Screen 5: Mark done (with the evidence check)

| Element | Traces to |
|---|---|
| "Mark done" button on the card, for the owner only | Q9; 1.1; Q13 (owner only) |
| One-tap Done for cards that are not checked (Medium and Low by default) | Q9 option a ("Medium and Low get a one-tap Done"); s87 "chased by an app" |
| Mark done screen: title, "What the card asks for", evidence added so far | Q6; 1.4 (the check uses the card's own description) |
| Add evidence: a link, or choose a file | Q9; lo-fi screen 5 |
| "Checking" step | Q6 (shows something is happening) |
| "Looks done" with the reason, and Mark done | Q9; the author's answer of 2 Dec (one card gets "Looks done") |
| "This part seems missing: ..." with Add more evidence or Mark done anyway | Q9; s88 "if task checker overridden, mark a task so"; the author's answer of 2 Dec (fix or override) |
| "Done (check overridden)" on the board, the card and in Change history | Q9 option a; s88 |
| Evidence and check result shown on the done card | 1.4; 1.1 |
| Which cards are checked: High priority (default) or a per-card "Check when done" setting (switch) | Q9 as recorded; the author questioned priority as the test on 2 Dec, so the rule is a switch (`checkRule`) |
| "Check when done" setting on Your cards and in Edit, with its suggestion (only under the "flag" switch) | As above; s88 "easy and medium tasks should not have the checker" (about size, not priority) |
| Edit's Stage list has no Done for open cards, with a hint to use Mark done | Q9 (Done goes through the check) |

## Private reminder and Waiting for (Q12)

| Element | Traces to |
|---|---|
| "Only you see this" reminder on Your cards and the Board, shown only to the owner with cards to confirm, with the deadline | Q12 option b (private reminder first); s81 Must "steps in unprompted"; 1.7 |
| After 24 hours: the card shows on the board as "Waiting for (owner)", dashed | Q12 option b; lo-fi screen 1 |
| The reminder changes to say the cards now show on the board | Q12 |
| A waiting card can be opened; its owner sees "Confirm in Your cards" | Q12; Q13 (only the owner confirms) |
| History line "Not confirmed after 24 hours ...", source "24 hours passed" | Q8 (every change is recorded); 1.1 |

## Screen 6: Change history

| Element | Traces to |
|---|---|
| Title "Change history", count of changes | Q6; Q8 |
| Table: when, card, what changed, source (Meeting N, By hand, 24 hours passed), who | Q8 option a; lo-fi screen 6 (which meeting, who); s94 "undo on every row ... confusing" |
| No buttons on the page; card titles link to the card, where the owner can Edit and Restore | Q8 option a ("read-only, no buttons"); Q13 |
| Deleted cards and drafts still listed, marked | Q8 (every change); 1.1 |

## Give a "Needs an owner" card to someone (card view, Owner panel)

| Element | Traces to |
|---|---|
| "Give it to" with each member (you first) and "Assign", under "Needs an owner" | Open point 2, decided 3 Dec; Q11 (Needs an owner); 1.2 |
| Anyone can assign it, since it has no owner yet | Q13 (only the owner edits: here there is none) |
| Yourself: yours at once ("Taken by Member A" in its history) | Q7 (choosing it is confirming it) |
| Someone else: it goes to their Your cards ("Assigned to you by Member A. Will you do it?"), with the reminder and Waiting for after 24 hours; Follow up hands it back | Q7, Q10, Q11, Q12 |
| A line under the choice says which will happen | Q6 |

## Shared across screens

| Element | Traces to |
|---|---|
| Short confirmation messages after an action (with a "View card" link after confirming) | Q6 (make clear what just happened); 1.7 |
| Confirm dialogs for Delete and Reset demo, saying what will happen | Q11 option c (Delete is for plainly wrong cards); Q4 (Reset) |
| "This card is not on the board" page, titled "Card" | Q6 |
| Keyboard use: focus kept after redraws, Escape closes menus, dialogs and edits | Usability, so testers on a laptop are not slowed (Q3) |

## Left out on purpose

| Not on screen | Why |
|---|---|
| Moving an open card to Done in Edit | Done goes through Mark done (Q9) |
| A reminder by email or phone | Laptop browser only (Q3); the reminder is shown in the app |
| Consent and setup screens | Q14 |
| Phone layout | Q3 |
| Owner notes | Q6 |
| The word "AI" in labels | Q7 team note |
