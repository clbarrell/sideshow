# Regatta — four boats, one very loud room

**Status:** READY FOR FOCUSED PROTOTYPE (independent design review); not implemented or playtested. Requires [Large-party mode](../design/large-party-mode.md).

**Pitch:** Four crews race absurd homemade boats down the same river course. Helms choose channels, rowers supply the pace, and deckhands trim the sail. Get the crew in sync and rocket forward; disagree and watch the boat wobble like a bathtub.

**The moment:** “LEFT! BRACE! ROW NOW!” A beautifully coordinated crew surges past the leader while its rival spectacularly spins through the spray.

## Match shape

- 12–24 connected players, exactly four crews; at 22: 6/6/5/5. Allocate from a seeded shuffle, round-robin to size difference ≤1. No captain or manual team draft in v1.
- Everyone is active all the time. Three 48-second heats, each six 8-second gates, plus 30-second staging/practice/runway, two 8-second role changes and a short finish reveal (~3m 15s). Crews remain the same; roles rotate through all three stations across heats.
- Race is **synchronized gate racing**, not free-driving physics. All four boats encounter the same three route options at the same time. Their actual relative race progress is cumulative distance earned per gate; score resolves visibly through forward surges, drag and playful wobbles. No one waits for a finish, no elimination, no boat collisions or extra physics.
- Every new gate is a fresh chance. No permanent damage/resource economy. Vary visible route trade-offs and previewed beat spacing in later heats, not shorter warnings.

## Roles and crew sizing

Each crew has three stations, each with 1 or 2 members. Crew distribution by size: 3 → 1/1/1, 4 → 2/1/1, 5 → 2/2/1, 6 → 2/2/2. Split the seeded crew into three groups and cycle their station labels each heat. Every player plays every role once; the input range of a station is constant regardless of number of assigned players.

| Station | Phone (portrait, one thumb) | Big-screen job |
| --- | --- | --- |
| Helm | LEFT / MIDDLE / RIGHT large segmented buttons | Choose channel through upcoming gate |
| Row | One huge ROW button | Hit two generous rhythm beats per gate; builds thrust |
| Trim | PUSH / BRACE | Choose sail posture: speed vs stability around rough water |

No station may override another station's choices. There is no captain. Every helm/trim member has one editable vote until lock. If two valid votes differ, resolve using an alternating station tie-break member (ordered by seat, alternates each gate, announced on both phones and shown with a small star on the station's contribution strip). A lone submitted vote wins regardless of tie-break priority. With no votes, use the marked safe channel / BRACE. Never choose a third route that nobody voted for. The projector shows the provisional route and trim, plus disagreement and resolution, not a list of votes. Rowing performance is the mean of scored beat opportunities across all assigned rowers, not a sum. Larger crews get no extra thrust or multipliers. This establishes equal ceilings, not proven equal expected scores: paired decisions introduce disagreement and paired rowing lowers variance; test these differences rather than claiming normalization fixes balance.

Absent/disconnected members: ignore missing votes (retain any valid already-submitted choice); if no votes use the safe channel/BRACE. For rowing, the denominator is the full assigned group × two beats, including absent/missed attempts; connectivity never improves a boat's maximum or average by removing weak rowers. A player reconnecting during a gate sees status but participates from the next gate; past votes and attempts remain recorded. No auto-perfect bot, no mid-heat role change. All boats make baseline movement even if controls go silent. If actual dropout playtests show excessive crew punishment, test a neutral fallback separately, not an automatic perfect stroke or removing the denominator.

## Gate rules (prototype numerical starting point)

Each gate has one marked **SAFE** channel (circle), one **RAPIDS** shortcut (wave) and one **REEF** (cross, poor route), in different lane positions. Both viable routes are visible at once. The two authored gate types are Open Water and Narrow Water: they use the same rules, but Open Water gives SAFE and braced RAPIDS slightly higher base rewards. Relative rewards are previewed as simple distance ranges for PUSH or BRACE, not a formula to calculate mid-game. Every crew sees the same gate. The reef is a wrong turn, never a strategy.

A gate lasts 8s:
1. **0–3.5s — Choose:** reveal route icons, distance ranges, the safe marker and two beat positions. Helm and trim vote/edit simultaneously. Defaults are the marked SAFE channel / BRACE. Show provisional outcome, tie-break and confirmed input.
2. **3.5s — Lock:** helm and trim choices lock, boat lines up, rowers can see the chosen risk. No changing posture after seeing actual rowing success.
3. **3.5–7.1s — Row:** two beat centers at 4.5s and 6.25s. Attempt cycles [3.5, 5.375) and [5.375, 7.1); each player gets exactly **one attempted tap per cycle**, including early or late misses. Hit if the host receives it within ±0.65s of the beat (inclusive). Early tap consumes the attempt and gets immediate miss feedback; no retry, held input, auto-repeat or spam advantage. Show each approaching beat from gate start, visual confirmation/miss, and disabled state after each attempt. Both windows stay equally wide throughout.
4. **7.1–8s — Surge:** resolve, animate thrust, sail/wobble, rank movement and reason. Next gate starts on the same shared clock.

Let p = successful rowing attempts / (2 × assigned rowers), from 0 to 1. Distance, rounded to tenths:

| Route | BRACE | PUSH |
| --- | --- | --- |
| SAFE (Open Water) | 9 + 4p (9–13) | 10 + 4p (10–14) |
| SAFE (Narrow Water) | 8 + 4p (8–12) | 9 + 4p (9–13) |
| RAPIDS (Open Water) | 11 + 2p (11–13) | 4 + 12p (4–16) |
| RAPIDS (Narrow Water) | 10 + p (10–11) | 4 + 12p (4–16) |
| REEF (both) | 4 + 2p (4–6) | 2 + 2p (2–4) |

This is a visible **risk/reward bargain**. A confident crew can call RAPIDS + PUSH for a high ceiling, but a missed stroke costs much more; RAPIDS + BRACE has a forgiving floor, while SAFE + PUSH rewards solid but imperfect rowing. For Open Water, all hits yield 14 on SAFE/PUSH versus 16 on RAPIDS/PUSH; half the hits yield 12 versus 10, and no hits yield 10 versus 4 (BRACE through rapids yields 11). The riskier route depends on trust in the crew, not an independent bonus layered on solved choices. The Narrow Water type changes the trade-off without a new control or a shorter warning: at p=0, braced RAPIDS earns 10 vs SAFE/PUSH 9; at p=0.5, SAFE/PUSH earns 11 vs braced RAPIDS 10.5 and pushed RAPIDS 10; at p=1, pushed RAPIDS earns 16 vs SAFE/PUSH 13. If everyone always succeeds, or always obeys one caller, stop and revise the gate rather than adding content.

Use transparent ranges and a small low-risk/high-risk icon in the shared gate cards; a simple teaching example shows the gamble. No permanent damage, hidden modifier, random punishment or exact-timing multiplier. Course escalation is alternating lanes, visible risk type and different previewed spacing of the two beat markers if needed (same acceptance width and separate non-overlapping attempt cycles; prototype uses the fixed timings above).

## Shared picture and feedback

One fixed 16:9 regatta board. Top band shows **one** shared three-channel gate card (SAFE/RAPIDS/REEF in lane order, BRACE/PUSH ranges), phase timer and two large beat markers. Four stacked river lanes under it, one per crew, use a common horizontal progress axis for actual heat distance, so lead and overtakes read from boat positions rather than a separate misleading camera. Scale axis to 0–96 distance per heat (6 × 16); keep chunky boats inside safe margins. Each boat displays chosen channel arrow, trim icon and up to six numbered contribution pips grouped by station; accepted votes, individual hit/miss and tie-break priority flash in place rather than floating text. No four copies of the same gate HUD, private camera, scrolling zoom or 24 moving labels. Four large flags and ranks; heat score only updates at gate surge. At each new heat, reset the horizontal race position; cumulative regatta points shown alongside flags.
- Four flags: Anchor navy, Sun amber, Gull teal, Kite red; each distinctive flag shape and icon. All team indicators repeat in phone role header. Use seat numbers for individual contribution pulses and heat summaries, not dense name tags during race.
- Every gate: one set of chunky shared lane icons and two big rhythm markers, team choice arrows, animated oars, sail tilt, wake, spray and clear progress surge. Rank labels adjacent to boats. Outcomes visually explain the input→distance link rather than secret formulas.
- Between heats: show four crew results and own role change; projector shows seated names in four team cards. Phones show role, simple task and crew identity. All gameplay-relevant info on projector, no private screen reading in action. Buttons give immediate pressed state, explicit confirmed/locked state, haptic where supported.
- Art direction: playful painted wooden tubs and beach-made regatta flags, cream paper race-board frame, deep blue water, bright chunky silhouettes, minimal texture. Camera side/top-down hybrid readable at distance. Distinct happy/failed animations without camera shake.
- Audio cue sheet: shared runway/go, route reveal, two rhythm ticks (always visually mirrored), clean sync chime, comic splash, heat finish, optional jaunty light music. Cap spam/polyphony to one cue per team per gate, phone haptics/personal confirmation optional. No audio-only timing cues. All effects reduced-motion/muted-safe.

## Scoring and round lifecycle

Each heat is a fresh sprint, with crews ranked by heat distance and earning 4/3/2/1 regatta points; heat 3 doubles those points (8/6/4/2). Tied heat ranks share points and skip subsequent places. Show the heat winner before resetting the boats, even when a different crew leads overall. Overall crew rank by total regatta points; tie-break by final heat distance, then total distance, then shared place. A crew last in both opening heats still has a route to beat their early leading rival by winning the final sprint. Each participant receives their crew competition rank (ties skip places) and same party points: 10/8/6/4 (ties receive identical points). No individual bonus that incentivizes sabotage, no size bonus because all stations are normalized. Results detail: crew name and regatta points; heat summaries show contribution descriptively, not a public weakest-player award. Team reset between separate Regatta rounds; personal party points persist.

Initial runway 30s: first 19s show four large flags with grouped names/seat numbers and role assignments; ask players to stand/sit near their crew when practical (no essential movement). Phones show matching flag, seat, role and one sentence. Run one full 8-second unscored gate with all three real controls and receipt/miss feedback; then 3s clear countdown to GO. Role rotation 8s: show next phone role and one illustrated example in the new role; final 3s are countdown; no live scored input until GO. If a real group cannot learn a new role in eight seconds, lengthen the runway/practice, not the gate. For slow loads, start after runway without waiting indefinitely; auto-resync next gate. Reloaded host reconstructs same roster/crew/course from seed and restarts round per platform contract. Phone reload requests authoritative current status, discards old gate inputs and role, rejoins at next gate even if it was active before. Late arrivals watch and join next round.

## Protocol and performance constraints

Game messages stay opaque to the shell. Inputs carry round/heat/gate ID, role-appropriate action and sequence number (row attempts additionally identify the beat cycle); host validates against current phase, identity, assigned role, timing window and duplicate taps. Host receipt time determines beats; never trust arbitrary phone clock. Choices are last valid vote before lock. Bound choice traffic (≤5/s bursts, ≤2/s sustained per phone); no held-input polling, no per-frame phone state. Host broadcasts compact shared state (crew assignments, phases, choices, confirmations, current gate and scores) on changes coalesced ≤5Hz; small targeted resync only when needed. Measure payload and 24-device load. Render a fixed four boats plus bounded effects; no collisions, physics engine or complex pathfinding. Host uses monotonic elapsed phase timing, bounded animation dt only; no missed gate due to a dropped frame.

## Prototype & acceptance

**Build cost:** small–medium for game rules and canvas; wider scope is Large-party shell and actual load/training verification.

1. Paper/greybox: four crews, three station controls, two gate types, one 8-second gate, then one full six-gate heat before building all three heats or commissioning art. Play a mix of 3-, 5-, 6-member crews; see whether risk changes with actual rowing confidence.
2. Test all 12–24 counts and reproducible seeds; prove crew size diff ≤1, every group cycles all roles, max possible distance equal across crew sizes, alternating tie priority, no missing-input advantage. Deterministic fixtures for all table entries and risk crossovers, ties, early/late/duplicate taps (miss consumes attempt), malformed inputs and comeback scoring. Monte Carlo or enumerated mixed-skill/abstention and paired disagreement scenarios to measure 5-vs-6 differences; a repeated advantage >5% mean distance or >10 percentage points simulated win rate under exchangeable skill should trigger a rebalance before playtest, not be called fair.
3. Run full 22 and 24 controller journeys; test bottlenecks, cold-load/rejoin, 24-seat identity and results, projector at distance in 16:9, keyboard/touch, reduced-motion and silence. Full cleanup and repeated rounds.
4. Mixed-skill human group gate: can each person explain their task after one practice gate? Do helm and trim coordinate rather than a single loud person ordering everything? Does rowing feel like meaningful contribution? Can spectators accurately explain who surged and why? Does a 6-person crew have an advantage over 5? Do people feel that each station can influence a meaningful outcome, and does risk-taking change with row confidence? Are losing crews still cheering or planning during the double-points final heat? Revise based on evidence.

**Fun hypothesis:** four small teams can create simultaneous, comprehensible chaos that is funnier at 22 than at eight because every person has a distinct responsibility and the race outcome feels earned, not averaged away. The central risk is role votes feeling decorative or fully solved. This is a prototype hypothesis, not a PLAY-READY claim.

## Independent design review and revision

Initial independent verdict: **REVISE**. The four-boat presentation and role rotation were endorsed; the following issues were identified before prototype:

| Finding | Resolution in revised brief |
| --- | --- |
| One loud player could solve the additive route/trim formula for everyone | SAFE vs RAPIDS with rowing-dependent payoff, a real PUSH gamble and two visible gate types; stop if one choice still dominates |
| ROW retries rewarded mashing; rowing began before choices locked | One irrevocable attempt per beat cycle and two broad windows after lock |
| Tied paired votes could select an unvoted reef; disconnecting weak rowers could improve averages | Alternating announced tie-break between submitted votes; marked safe default; full assigned denominator; test expected as well as maximum fairness |
| 22 players need to find their crews and learn the controls | 19s grouping, full 8s practice gate, 3s GO; explicit role-change onboarding |
| Four copies of the same route info and confusing progress | One shared gate/beat band, four true-distance boat lanes and numbered contribution pips |
| Foregone winner could kill the energy of the final heat | Fresh heat races, double-points final heat, final-distance tie-break, separate heat winners |
| Minor contradictory lane rule and large-room selection gate | One safe/one rapids/one reef per gate; game selectable below minimum, server enforces count at launch |

Follow-up independent verdict: **READY FOR FOCUSED PROTOTYPE**. The reviewer confirmed the structural changes and flagged one minor balance issue: Narrow Water's SAFE choice remained dominated by braced RAPIDS. Narrow Water RAPIDS/BRACE is now 10 + p, rather than 11 + 2p (or the suggested 10 + 2p). The steeper reduction ensures SAFE is strictly best at attainable p=0.5 even for a single rower with two beat attempts; RAPIDS alternatives still win at p=0 and p=1. Open Water is unchanged.

These are design fixes, not tested outcomes. Actual social energy, risk choices, timing accessibility and crew-size fairness remain playtest gates.
