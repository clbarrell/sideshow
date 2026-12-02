# Regatta visual direction — “The Notice Board Race”

## Player promise

The projector is a hand-painted riverside regatta notice board: one obvious call
to make, four foolishly determined homemade boats, and a visible consequence for
every gate. It must read from the back of a bright room before it looks ornate.
Phones are personal crew pennants: glance-light, one-thumb instruments that
confirm a contribution without asking players to look away from the race.

## Fixed board composition (1920 × 1080)

- **Paper frame (0–48 px):** warm cream, double ink rule, tiny knot marks only
  in the corners. It never carries gameplay text.
- The masthead identifies the heat, gate and water. The left panel gives the
  current call and carries the single eight-second rail. The two numbered
  buoys sit at 4.5 and 6.25 seconds.
- Three channel cards follow the order of the phone's LEFT, MIDDLE and RIGHT
  controls. Each pairs a route emblem with the BRACE and PUSH distance ranges.
- Four river lanes use the same 0–96 heat-distance scale. At the left bank,
  the crew pennant sits above the current channel, route and posture. Each
  boat carries its rank alongside the hull. Seat contributions and regatta
  points stay at the right bank as the boats move.
- During the surge, the distance gain appears beside the moving hull and
  the right bank reports the crew’s stroke count. The distance rule below
  the river stays fixed between gates.

Staging and rotation swap the river ledger for four large crew cards. Cards
retain the flag shape, emblem, crew name, seat number and role, so people can
find their team across a room. A role change shows exactly one illustrated
example: `HELM → choose a channel`, `ROW → strike the two buoys`, or `TRIM →
choose PUSH or BRACE`.

## Palette and type

| Job | Value | Use |
| --- | --- | --- |
| Cream paper | `#F6E7C5` | board, cards, phone type panels |
| Paper shadow | `#C89D61` | deck depth, wood highlights |
| Ink | `#102C43` | primary lettering and outlines |
| River blue | `#0B5F86` | water, timing rail |
| Deep river | `#063953` | lane separators, night-side hulls |
| Anchor navy | `#315C9B` | crew flag/trim |
| Sun amber | `#EDAD32` | crew flag/trim |
| Gull teal | `#159B8E` | crew flag/trim |
| Kite red | `#D94A4B` | crew flag/trim |
| Safe green | `#4E9871` | only SAFE marks/positive confirmation |
| Rapids orange | `#D66A36` | risk callout |
| Reef charcoal | `#42494D` | avoid / failure marker |

System sans labels carry instructions, seat numbers and scores. Bold Georgia
lettering names the crews, boats and race on the printed board. Both are
available locally. Each crew has its own flag shape and emblem.

## Vector art vocabulary

Ink outlines, flat paint and small highlights keep the native Canvas artwork
crisp at race scale. Anchor sails a blue bathtub with a bent tap. Sun’s
orange crate has slats and braces. Gull’s tin hull has a row of rivets.
Kite’s paper dart has a lashed bow and a diamond sail. Each carries two
skippers and moving oars. The same hull and pennant appear on the crew
roster, river and award plaques.

Route cards use a circle for SAFE, three diagonal waves for RAPIDS, and a
crossed reef stake for REEF. Their card order follows the real channel order.
Contribution pips are seat numbers grouped `H / R / T`; a star outline marks
the current tie-break person. Names are used in staging/rotation/result cards;
during active racing the bounded numbered pips are the readable identity.

## Motion and feedback

- At gate opening, the three routes, reward ranges and crew choices are
  visible together. Split helm or trim votes are labelled on the crew plate.
- After lock at 3.5 s, the two numbered buoys mark the rowing windows.
  The shared call changes to ROW NOW during each window. An accepted stroke
  drives the oars, and each rower's seat has a receipt for both beats.
- From 7.1 s, each hull travels to its new distance in a 550 ms ease-out.
  Rank arrows, stroke counts and distance gains remain legible during the
  movement. A bad route can rock a boat. Brief wakes and spray stay in its lane.
- Between heats, the roster shows the last heat result and the next station.
  The final reveal gives tied crews equal billing.

Reduced motion uses instant surge positions and steady boats. Text, rank,
distance and beat receipts still convey the result.

## Phone surface

Portrait controls occupy the lower two-thirds of the safe area with a 20 px
minimum edge inset plus `env(safe-area-inset-*)`. Buttons are 72 px high or
larger, have a persistent ink outline, and use native `<button>` focus/pressed
states. The fixed header repeats crew flag/emblem/name, player seat, and role.

- **Helm:** one three-way segmented control: LEFT / MIDDLE / RIGHT. A selected
  button changes fill immediately. `PENDING` and then `CONFIRMED` distinguish
  local intent from host receipt. Locked controls remain labelled `LOCKED`.
- **Row:** one enormous `ROW` button. Its beat rail always shows both shared
  beat positions. The current cycle says `STRIKE NOW`, then `HIT!` or `MISS`
  only after authoritative feedback. A used cycle disables without shrinking
  the target.
- **Trim:** two half-screen buttons: `PUSH — fast / risky` and `BRACE — safe /
  steady`, with the same sent/confirmed/locked treatment.

Each valid touch calls `unlockAudio()` and may make a gentle 10 ms haptic.
Hit/miss haptic and optional local sound occur only when the authoritative
contribution changes, never just on the tap. Unsupported audio/vibration are
silent no-ops. During runway/rotation/reveal, phones show one role-specific
example and `LOOK UP` rather than a dead controller.

## Performance boundaries

During a gate, the Canvas draws four boats, three cards and at most 24
contribution pips plus 24 spray marks per frame. The frame, river and distance
rule share one offscreen backdrop per projector canvas. The renderer paints it
at display pixel resolution up to 3840×2160, only repaints when that size changes,
and releases it when the game ends. It falls back to live vector drawing if an
offscreen 2D context is unavailable. The host owns the clock and state, and the
board interpolates the supplied elapsed time. The target remains 60 fps at
1920×1080, with fewer effects in reduced motion.
