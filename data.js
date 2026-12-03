/*
  Settings for the real board: the product name, the team, the switches
  for decisions not made yet, and the live recording settings.

  The scripted demo (the example board and meeting, the same for every
  tester, decision Q4) is in demo.js, kept apart so it never mixes with the
  real board. app.js only reads these files.
*/

/* The product name, in one place. It drives the header, the browser tab and
   every other place the app names itself. */
var APP_NAME = "Consilium";

window.APP_DATA = {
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
                  for cards that produce a piece of work. Priority is then
                  only used for ordering.
     The scripted demo is no longer a switch: it lives apart in demo.js. */
  SWITCHES: {
    checkRule: "priority"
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


  /* The evidence check (decision Q9) is still scripted: whatever link or file
     is added, it "says" this. demo.js has its own results for its cards. */
  checks: {
    default: { first: { result: "looks", text: "the evidence matches the card's description." } }
  }
};
