-- The full scouting report (Flashy, 13 Dec 2026): the opponent's scrims and
-- officials since their season started, found on logs.tf by five or more of
-- their roster playing together, each with its demo on demos.tf.
--   kind       'official' (one of their ETF2L match's logs) or 'scrim'
--   state      'todo', 'done' (log and demo read), 'log' (log only, no demo
--              found or the demo failed), 'failed'
--   roster     how many of their roster played in it
-- The logs are stored as matches like any other; they never enter
-- log_index, so the Matches list (your own logs) never shows them.
CREATE TABLE scout_log (
    team_id      INTEGER NOT NULL,
    log_id       INTEGER NOT NULL,
    map          TEXT NOT NULL,
    played_at    INTEGER NOT NULL,
    kind         TEXT NOT NULL,
    roster       INTEGER NOT NULL,
    demos_tf_id  INTEGER,
    demo_id      INTEGER,
    state        TEXT NOT NULL DEFAULT 'todo',
    note         TEXT,
    PRIMARY KEY (team_id, log_id)
) STRICT;

-- One report per team: when it was built, from when, and the roster used.
CREATE TABLE scout_report (
    team_id      INTEGER PRIMARY KEY,
    since        INTEGER NOT NULL,
    built_at     INTEGER NOT NULL,
    roster_json  TEXT NOT NULL
) STRICT;
