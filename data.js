/*
  The demo script and the settings. The scripted meeting below is what the
  "demo" transcriber plays (and what "Play the example meeting" plays in live
  mode): every tester gets exactly the same meeting and the same draft cards
  (decision Q4). All content is invented: the team, people, tasks and words.

  Change this file to change the demo. app.js only reads it.
*/

/* The product name, in one place. It drives the header, the browser tab and
   every other place the app names itself. Not decided yet: change it here. */
var APP_NAME = "Consilium";

window.DEMO = {
  APP_NAME: APP_NAME,

  /* ------------------------------------------------------------------
     SWITCHES: decisions the team has not made yet. Each is one line.
     ------------------------------------------------------------------
     checkRule: which cards get the evidence check when marked done.
       "priority" (default, decision Q9 as recorded): High priority cards
                  are checked; Medium and Low get a one-tap Done. The
                  per-card "Check when done" setting stays hidden.
       "flag":    each card has its own "Check when done" setting, shown
                  and changeable on Your cards and in Edit. It starts on
                  for cards marked producesWork below. Priority is then
                  only used for ordering.
     takeNeedsOwner: how someone takes a "Needs an owner" card (Q11 left
       this open).
       false (default): nobody can take it in the demo.
       true:  the card view shows an "I'll take it" button to everyone.
     transcriber: where Record transcript gets its meeting from.
       "live" (default): the laptop microphone. AssemblyAI writes it out
                  and tells voices apart, people say who is who, then Claude
                  drafts the cards (server.py, needs both API keys). The scripted meeting below can still be
                  played from the Record screen.
       "demo":    only the scripted meeting below, the same for every tester
                  (decision Q4). Works by double-clicking index.html.      */
  SWITCHES: {
    checkRule: "priority",
    takeNeedsOwner: false,
    transcriber: "live"
  },

  /* Settings for live recording with AssemblyAI (keys go in .env, see README).
     streamModel: the real-time model, for the live transcript while you talk.
     fileModel is set in server.py (ASSEMBLYAI_MODEL): the pre-recorded model
       that goes over the whole recording when you stop, for the final words
       and speakers.
     maxSpeakers: the most speaker labels AssemblyAI may give. A few more than
       the team, so a visitor gets their own label. Too high can split one
       person into several speakers (easy to fix on Who is who?).          */
  LIVE: {
    streamModel: "assemblyai-stt-3-7-realtime",
    maxSpeakers: 7
  },

  team: "Library study-space survey",

  // Nobody logs in. The "Viewing as" menu switches between these (Q2, Q13).
  members: [
    { id: "A", name: "Member A", colour: "#2563EB" },
    { id: "B", name: "Member B", colour: "#0E7C66" },
    { id: "C", name: "Member C", colour: "#B54708" },
    { id: "D", name: "Member D", colour: "#7A2E8E" },
    { id: "E", name: "Member E", colour: "#B42318" }
  ],
  startViewer: "A",

  meetings: {
    1: { label: "Meeting 1", date: "2026-11-17" },
    2: { label: "Meeting 2", date: "2026-11-24" },
    3: { label: "Meeting 3", date: "2026-12-01" }
  },

  // Time is faked. The demo clock starts here and moves on one minute per action.
  clockStart: "2026-12-01T14:40",

  // Cards already on the board from Meetings 1 and 2, confirmed by their owners.
  board: [
    {
      id: "c1", producesWork: false, title: "Recruit survey responses (target 50)", owner: "E",
      priority: "High", due: "2026-12-03", stage: "doing", meeting: 2,
      desc: "Share the survey link in course group chats and on the library noticeboard until 50 students have answered.",
      quote: [{ who: "E", time: "15:12", text: "I'll keep pushing the survey until we hit fifty." }],
      confirmedAt: "2026-11-24T16:02"
    },
    {
      id: "c2", producesWork: true, title: "Map study spaces on each library floor", owner: "D",
      priority: "Medium", due: "2026-12-07", stage: "doing", meeting: 2,
      desc: "Walk each floor and list every study space: seats, sockets, noise level and opening hours.",
      quote: [{ who: "D", time: "15:16", text: "I'll walk every floor and map the spaces before Monday week." }],
      confirmedAt: "2026-11-24T17:40"
    },
    {
      id: "c3", producesWork: true, title: "Find two more study-space papers", owner: "B",
      priority: "Low", due: "2026-12-11", stage: "todo", meeting: 2,
      desc: "Two more published studies on how students choose where to study, for the background section.",
      quote: [{ who: "B", time: "15:20", text: "I can find a couple more papers on how students pick study spaces." }],
      confirmedAt: "2026-11-24T18:15"
    },
    {
      id: "c4", producesWork: false, title: "Pilot the survey with three students", owner: "A",
      priority: "High", due: "2026-11-20", stage: "done", meeting: 1,
      desc: "Ask three students outside the team to try the survey and note any question they found unclear.",
      quote: [{ who: "A", time: "11:08", text: "I'll pilot it with three people from my flat this week." }],
      confirmedAt: "2026-11-17T12:30"
    },
    {
      id: "c5", producesWork: true, title: "Write survey questions", owner: "C",
      priority: "Medium", due: "2026-11-19", stage: "done", meeting: 1,
      desc: "Draft the survey questions and check each one against the question design checklist.",
      quote: [{ who: "C", time: "11:03", text: "I'll write the questions and run them past the checklist." }],
      confirmedAt: "2026-11-17T12:05"
    },
    {
      id: "c6", producesWork: false, title: "Set up shared folder", owner: "E",
      priority: "Low", due: "2026-11-18", stage: "done", meeting: 1,
      desc: "One shared folder for the survey export, notes and drafts.",
      quote: [{ who: "E", time: "11:15", text: "I'll make us a shared folder tonight." }],
      confirmedAt: "2026-11-17T12:40"
    },
    {
      // Member A's checked card whose evidence check finds a part missing (see checks below).
      id: "c7", producesWork: true, title: "Write the user test task sheet", owner: "A",
      priority: "High", due: "2026-12-04", stage: "doing", meeting: 2,
      desc: "The sheet testers will use: the five test tasks, then a 1 to 5 ratings page.",
      quote: [{ who: "A", time: "15:24", text: "I'll write the task sheet for the user test, the tasks and a ratings page." }],
      confirmedAt: "2026-11-24T16:20"
    }
  ],

  // Meeting 3, recorded live in the demo. Each line names its speaker
  // (team assumption under Q1). "at" is when the line appears, in seconds
  // from pressing Record transcript; the meeting is played back faster than
  // real time so it takes under 40 seconds.
  // Meeting 3 as said in the room: 43 lines, of which only 14 lead to a card.
  // The rest is what real meetings are made of: a recap, a decision that is
  // not a task (closing on Friday), a suggestion nobody takes up (a focus
  // group), a line that trails off, an aside, and the wrap-up.
  transcript: [
    { id: 1, at: 0.6, time: "14:20", who: "B", text: "Right, shall we start? Is everyone here?" },
    { id: 2, at: 1.3, time: "14:20", who: "E", text: "Member D's just coming, they're getting a coffee." },
    { id: 3, at: 2.1, time: "14:20", who: "D", text: "Here, sorry. Go on." },
    { id: 4, at: 2.7, time: "14:21", who: "B", text: "Okay. Quick recap of last week first. Member A, how's the task sheet?" },
    { id: 5, at: 3.7, time: "14:21", who: "A", text: "The tasks are written. I still need to do the ratings page, but that's this week." },
    { id: 6, at: 4.8, time: "14:21", who: "B", text: "And Member E, how are the responses?" },
    { id: 7, at: 5.5, time: "14:22", who: "E", text: "We're on 41 now. It was thirty-something on Friday, so it's moving, just slowly." },
    { id: 8, at: 6.6, time: "14:22", who: "D", text: "The map's about half done. The third floor is a bit of a maze, honestly." },
    { id: 9, at: 7.6, time: "14:23", who: "B", text: "Good. So, the data. When do we close the survey?" },
    { id: 10, at: 8.4, time: "14:23", who: "C", text: "I'd say this Friday. If it goes past that, we won't have time to analyse anything." },
    { id: 11, at: 9.5, time: "14:24", who: "E", text: "Could we not leave it open a bit longer? We might get to 50." },
    { id: 12, at: 10.4, time: "14:24", who: "B", text: "I think Friday. It's what we put in the plan, and 41 is already enough to work with." },
    { id: 13, at: 11.5, time: "14:24", who: "E", text: "Yeah, okay. Fair enough." },
    { id: 14, at: 12.1, time: "14:25", who: "B", text: "Okay, so that's agreed. The survey closes on Friday." },
    { id: 15, at: 12.9, time: "14:25", who: "C", text: "I'll clean the survey data over the weekend, so by Monday, and jot down what I take out." },
    { id: 16, at: 14.0, time: "14:26", who: "B", text: "Thanks. Who can email the supervisor about the ethics amendment?" },
    { id: 17, at: 15.0, time: "14:26", who: "A", text: "I'll do it first thing tomorrow. It's quite urgent, we can't run the test without it." },
    { id: 18, at: 15.7, time: "14:27", who: "E", text: "I'll send one more reminder to the course list on Thursday, before it closes." },
    { id: 19, at: 16.7, time: "14:27", who: "D", text: "Do we want to do a focus group as well? Five people, half an hour?" },
    { id: 20, at: 17.7, time: "14:28", who: "B", text: "Hmm. Maybe. It's quite late for that." },
    { id: 21, at: 18.4, time: "14:28", who: "C", text: "Let's see what the survey says first." },
    { id: 22, at: 19.1, time: "14:28", who: "D", text: "Okay, fair. Just a thought." },
    { id: 23, at: 19.7, time: "14:29", who: "B", text: "The user test, then. We need a room." },
    // Planted mis-hearing (Q4): Member A said "next Thursday". It differs from the
    // lo-fi's mis-hearings because Phase 5 uses the same testers (Q15).
    { id: 24, at: 20.4, time: "14:29", who: "A", text: "And I'll book the seminar room for the user test by next Tuesday." },
    { id: 25, at: 21.3, time: "14:30", who: "C", text: "Is that the one on the second floor, with the..." },
    { id: 26, at: 22.1, time: "14:30", who: "A", text: "Yeah, that one." },
    { id: 27, at: 22.6, time: "14:31", who: "D", text: "Someone should ask the library if we can put posters up on each floor." },
    { id: 28, at: 23.6, time: "14:31", who: "B", text: "Member A, you know the people on the front desk, don't you?" },
    { id: 29, at: 24.4, time: "14:31", who: "A", text: "Sort of. I'm not sure that one's me." },
    { id: 30, at: 25.1, time: "14:32", who: "B", text: "Right then, we'll come back to that one." },
    { id: 31, at: 25.7, time: "14:32", who: "D", text: "I'll start the results section once the data's clean. A first draft by the end of next week." },
    { id: 32, at: 26.9, time: "14:33", who: "C", text: "That works. You'll have the clean file on Monday." },
    { id: 33, at: 27.8, time: "14:33", who: "E", text: "Oh, and the analysis plan still doesn't have the two new questions in it." },
    { id: 34, at: 28.8, time: "14:34", who: "E", text: "Member B, you wrote the plan. Could you add them?" },
    { id: 35, at: 29.6, time: "14:34", who: "B", text: "Yeah, fine. I'll add them by Thursday." },
    { id: 36, at: 30.7, time: "14:35", who: "A", text: "Sorry, before I forget. Is the shared folder the one Member E set up, or the new one?" },
    { id: 37, at: 31.9, time: "14:35", who: "E", text: "The one I set up. Ignore the other one." },
    { id: 38, at: 32.6, time: "14:36", who: "B", text: "And Member A is bringing cake for the library staff, obviously." },
    { id: 39, at: 33.5, time: "14:36", who: "A", text: "Ha. Obviously." },
    { id: 40, at: 34.0, time: "14:37", who: "C", text: "To be fair, they have been really helpful." },
    { id: 41, at: 34.7, time: "14:37", who: "B", text: "Right, I think that's everything. Same time next week?" },
    { id: 42, at: 35.6, time: "14:38", who: "D", text: "Works for me." },
    { id: 43, at: 36.1, time: "14:38", who: "B", text: "Great. Thanks, all." }
  ],
  meetingStart: "14:20",
  meetingEndAt: 37.7,

  // What the drafting step "produces" from Meeting 3. Each draft appears in
  // the recording panel when the last of its source lines has been heard.
  drafts: [
    {
      id: "m3-1", producesWork: true, title: "Clean survey data", owner: "C", priority: "High",
      reason: "due Monday, and the analysis waits on it", due: "2026-12-07",
      desc: "Clean the survey export once it closes, then write a short note on what was taken out and why.",
      lines: [15]
    },
    {
      id: "m3-2", producesWork: false, title: "Email supervisor about the ethics amendment", owner: "A", priority: "High",
      reason: "due tomorrow, and called urgent", due: "2026-12-02",
      desc: "Ask the supervisor to approve the ethics amendment for the user test.",
      lines: [16,  17]
    },
    {
      id: "m3-3", producesWork: false, title: "Send survey reminder to the course list", owner: "E", priority: "Medium",
      reason: "due in two days", due: "2026-12-03",
      desc: "One more reminder email to the course mailing list with the survey link, before it closes on Friday. 41 responses so far.",
      lines: [18]
    },
    {
      // The planted mis-hearing: due date should be Thu 10 Dec ("next Thursday").
      id: "m3-4", producesWork: false, title: "Book seminar room for the user test", owner: "A", priority: "Medium",
      reason: "said once, not called urgent", due: "2026-12-08",
      desc: "Book a library seminar room for the user test session.",
      lines: [24], misheard: { field: "due", heard: "2026-12-08", said: "2026-12-10" }
    },
    {
      // Assigned to Member A from someone else's question: the Follow up case (Q11).
      id: "m3-5", producesWork: false, title: "Ask the library about posters on each floor", owner: "A", priority: "Medium",
      reason: "no date given", due: null,
      desc: "Ask the library front desk if the team can put survey posters up on each floor.",
      lines: [27,  28,  29]
    },
    {
      id: "m3-6", producesWork: true, title: "Draft results section", owner: "D", priority: "Medium",
      reason: "said \"by the end of next week\", after the data is clean", due: "2026-12-11",
      desc: "First draft of the results section, from the cleaned survey data.",
      lines: [31]
    },
    {
      // Member E volunteers Member B; Member B agrees in their own words.
      id: "m3-7", producesWork: true, title: "Update analysis plan with the two new questions", owner: "B", priority: "Medium",
      reason: "due in two days", due: "2026-12-03",
      desc: "Add the two new survey questions to the analysis plan, with how each will be analysed.",
      lines: [33,  34,  35]
    },
    {
      // A joke drafted as a task: the Delete-inside-Edit case (Q11).
      id: "m3-8", producesWork: false, title: "Bring cake for the library staff", owner: "A", priority: "Low",
      reason: "said in passing, no date given", due: null,
      desc: "Bring a cake for the library staff.",
      lines: [38,  39]
    }
  ],

  /* Scripted results of the evidence check (decision Q9), the same for every
     tester. Whatever link or file is added, the check "says" what is written
     here. "first" is the result of the first check; "after" is the result
     once more evidence is added. A checked card not listed gets "default". */
  checks: {
    c7: {
      first: { result: "missing", text: "the ratings page. The card asks for the five test tasks and a 1 to 5 ratings page. The tasks are there, but there is no ratings page." },
      after: { result: "looks", text: "the five test tasks and the ratings page are both there." }
    },
    c1:     { first: { result: "looks", text: "the survey export shows the responses collected, 41, which the team agreed is enough." } },
    c2:     { first: { result: "looks", text: "a list of study spaces for every floor, with seats, sockets and noise level." } },
    c3:     { first: { result: "looks", text: "two published papers on how students choose where to study." } },
    "m3-1": { first: { result: "looks", text: "a cleaned survey file and a short note on what was removed." } },
    "m3-2": { first: { result: "looks", text: "an email to the supervisor about the ethics amendment." } },
    "m3-6": { first: { result: "looks", text: "a first draft of the results section." } },
    "m3-7": { first: { result: "looks", text: "both new questions are in the analysis plan." } },
    default: { first: { result: "looks", text: "the evidence matches the card's description." } }
  }
};
