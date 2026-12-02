# Large-party mode — implementation plan

**Status:** design proposal, not implemented or performance-certified. First game: [Regatta](../concepts/regatta.md).

## Product decision

A party of 22 should join one room, play together on one projector and keep the same phones, identities and running individual leaderboard throughout the evening. Build for **24 players**, not a special case of 22.

| | Standard party | Large party (v1) |
| --- | --- | --- |
| Seats | 1–10 | 1–24 |
| Catalogue | Existing games, existing player ranges | Large-party-compatible games only; Regatta initially supports 12–24 |
| Launch | Existing behavior | All connected players in a frozen round roster, at least game minimum |
| In-round late arrivals | Existing per-game behavior | Wait for next round; can watch projector |
| Identity | Existing colour | Stable seat number 01–24, name and colour; game-owned team emblems |
| Room lifecycle | Existing | Same QR/code, device rejoin, lobby → playing → standings |

Select **Standard (up to 10)** or **Large party (up to 24)** when creating a party. Default Standard. Mode is immutable for that room; avoid resizing a populated room or disrupting ongoing parties. Rejoining retains mode. Explain on the creation card that large parties have a separate catalogue; at <12 connected players show how many more are needed for Regatta. Team assignments belong to the game, not durable party membership. No multi-room, rotation/squad scheduler, persistent team standings or retrofit of legacy games in v1. The smaller-room game pool and its semantics remain untouched.

## Architecture and seam changes

Keep one Durable Object per room. Host remains the sole simulation/render authority. Controllers send compact game inputs; game payloads remain opaque to the DO. Team identity and rules are game code.

1. **Room configuration:** add shared PartyMode and mode-specific limits; persist chosen mode atomically with provisioning in `POST /api/rooms`. Empty legacy creation requests and existing persisted rooms default to Standard; reject unknown mode. Expose it in RoomState, preserve through resume and score reset, revert only when room is recycled. Update HomePage, identity/resume displays, docs and tests.
2. **Capacity:** replace room-path uses of MAX_PLAYERS in admission, free seats, grace/reclaim/waiter promotion with room capacity. Protocol shape validation permits up to 24 results/participant IDs and places; authoritative validation applies room/round-specific limits and known unique IDs. Maintain 10-player behavior for Standard.
3. **Catalogue/launch:** extend manifests with explicit large-party compatibility; share a lightweight data-only catalogue of eligible modes and counts with the server (avoid loading host/controller code in worker). Large rooms accept picks for compatible known games even below their minimum; launch additionally requires a supported connected count; standard selection/rate/lifecycle behaviors remain regression-tested. The authoritative launch freezes the connected IDs ordered by seat, seed, and game id. Host UI uses the same rules; server rejects invalid state transitions without silently starting an incompatible game.
4. **Round membership:** large-party participants retain their seats for the entire round even if they disconnect past grace. They recover the same role and team; new arrivals take free seats only and wait for the next round. Skip participant seat reclaim until exit, including on alarms; prevent reclaim timers spinning on protected seats. Nonparticipants see a clear Next round screen instead of game controls; the host creates the game from the snapshot only; route input from participants only in large rooms. Preserve old Standard late-join behavior. After round exit apply ordinary grace/reclaim/admission. Results must contain exactly one entry per frozen large-party participant, including disconnected participants; no new arrival can score for that round.
5. **Identity/UI:** distribute 24 stable seat marks, not 24 supposedly distinguishable colours. Lobby: 3 columns × 8 compact seats with full names, readiness and count; 16:9 projector view shows every joined person without scrolling. Phone shows own seat and party count. Standings: podium/highlights plus remaining ranks in columns (all 24 visible), with only current game placement and points; keep full history available on demand, not always on screen. Player points remain individual; same crew result can map to tied individual places. Use responsive layout and textual/symbol redundancy, including duplicate names.
6. **Durability:** keep roster, identity, totals, round snapshot and history authoritative; assess serialized 100-round history at 24 seats against actual storage limits and state-message size. If necessary store round records separately and send capped recent history/summary; do not drop historical leaderboard totals. Verify cold start, alarm, reset, full room and old saved state. Avoid storage writes for gameplay input.

## Traffic and performance envelope

Current constants (`room.ts`): 32 connections, 22 controller messages/s refill (44 burst), 30 host/s (60 burst), 260 room/s (520 burst); durable controller writes aggregate 10/s (40 burst); edge connection limiter 120 per 60 seconds per IP configured in wrangler. These are **application budgets**, not a claim about Cloudflare capacity. Audit actual platform constraints and costs before rollout.

- 24 phones + host = 25 live sockets. Proposed large-room connection ceiling 64 to allow replacement sockets and limited waiting/pending headroom; keep Standard ceiling 32, hello timeout and rate limits. Test common NAT (all venue phones share one IP), synchronized join and reconnect. Do not remove abuse protections.
- Regatta uses discrete taps and choices, not constant 20 Hz joystick streams. Design cap ≤2 messages/s/player sustained (48/s at 24), one immediate input plus coalesced updates at most 5/s/player in bursts. Host broadcasts compact public frames on changes/at ≤5 Hz, host replies targeted only on join/resync and staggers burst frames. Use stable seat indices rather than repeating full UUID/name lists each tick; assignment snapshots may be larger but remain under the wire cap. Aim under 100 inbound room messages/s sustained, including sync and lifecycle headroom; retain current 260/s aggregate budget initially, measure burst behavior rather than raising it blindly. Keep 8KiB inbound message limit and test actual encoded state/payload sizes, including all 24 final results with maximum-length permitted details.
- Shared updates sent **once** by the host and fanned out by DO. Avoid 24 targeted frames at 5–10Hz (120–240 host messages/s, exceeds current host limit). One broadcast at 5Hz implies 120 downstream phone deliveries/s; target compact frames ≤1KiB. No continuous full room-state updates. No per-input durable writes.
- Continuous future games (24 × 20Hz = 480 inputs/s before host traffic) are a separate engineering gate, not promised by Regatta support. Lower rate/change-only input or measured per-mode budget changes with tests before marking another game compatible.
- Host rendering target 60 fps at 1920×1080 on intended party laptop; p95 frame time ≤16.7ms during ordinary racing; investigate sustained >33ms or long tasks ≥50ms and ensure no missed input deadlines. Simulate 4 simple boats with bounded UI/particles/audio; cap pixel ratio if measured GPU fill cost demands it. Separate game time from rendering cadence, avoid per-frame React state.
- Proposed network acceptance: stable 24 connected devices through 3 complete games, no rate-limit false-disconnects, accepted input→host p95 <150ms under representative venue Wi-Fi (measure synchronized trace; account for clock offset), 100% accepted valid one-shot inputs under baseline, graceful feedback/recovery under imposed jitter/loss. No claim against a real venue until actually tested. Record host hardware/browser, actual rendering resolution, network setup, trace duration and p95 methodology.

## Implementation sequence / acceptance

| Phase | Deliverable | Proving evidence |
| --- | --- | --- |
| 0 | Check mode/create/protocol and load assumptions; get baseline | Existing tests and 10-client baseline; create a 24-client load fixture for use after capacity changes; measure projected history sizes |
| 1 | Mode persistence and capacity, room lifecycle | Standard still caps at 10; Large seats 01–24; rejects 25th; duplicate and saved identities correct; cold/resume/reset retain mode; both modes persist valid results |
| 2 | Large catalogue and membership | 11 can select but cannot launch Regatta, 12–24 can launch; direct invalid launch rejected; late/new phone waits; reconnect restores same frozen ID; no protected seat reclamation; full round result validated once |
| 3 | Projector/phone large-room shell | 24 realistic names on 16:9 lobby/standings, duplicate names, all readable; join and resume; countdown/loading; no scroll-dependent live info |
| 4 | Regatta vertical slice | 4 boats, 3 stations, one gate, 12/22/24 inputs; deterministic resolution and equal station weighting; then one complete heat before full 3-heat game |
| 5 | Integration + production polish | Complete 24-controller launch → play → standings → next game, repeated cycles, lock/rejoin, late join, host refresh/restart, mute/reduced motion, no cleanup leaks |
| 6 | Performance and human test | Sustained real-socket traces at 22 and 24, burst join/reconnect, frame-time metrics, projector/phone screenshots; physical mixed-skill group test |

Use focused room/client public-seam tests then `npm run verify` and real-browser journeys. Test exact 22 (5/5/6/6 crews), 24, 12, odd counts, 11, and legacy 10. Keep simulated load distinct from physical Wi-Fi and actual fun evidence. Implementation should follow the repository engineering-manager workflow; no release claim is made by this plan.
