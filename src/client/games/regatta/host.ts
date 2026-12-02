import type { Player, RoundResult } from "../../../shared/protocol";
import type { GameHost, HostContext } from "../registry";
import { releaseRegattaBackdrop, renderRegatta } from "./render";
import { createRegattaSound } from "./sound";
import {
  assignRegattaCrews,
  buildRegattaCourse,
  competitionRanks,
  distanceFor,
  overallRanks,
  pointsForHeat,
  practiceGate,
  REGATTA_CREWS,
  REGATTA_STATIONS,
  REGATTA_TIMING,
  type AssignedPlayer,
  type RegattaGate,
} from "./rules";
import type {
  RegattaAccess,
  RegattaBeatState,
  RegattaChannel,
  RegattaContributionView,
  RegattaCrewView,
  RegattaHostMessage,
  RegattaInput,
  RegattaPhase,
  RegattaPosture,
  RegattaRevealView,
  RegattaRoute,
  RegattaSeatFeedback,
  RegattaSharedState,
  RegattaStation,
  RegattaView,
} from "./protocol";
import { isRegattaInput } from "./protocol";

interface ParticipantState extends AssignedPlayer {
  connected: boolean;
  lastSeq: number;
  participatesFromGate: number;
  choiceTokens: number;
  choiceTokenAt: number;
  lastSyncAt: number;
}

interface CrewState {
  index: number;
  members: ParticipantState[];
  distance: number;
  totalDistance: number;
  points: number;
  heatDistances: [number, number, number];
  rank: number | null;
  previousRank: number | null;
  lastDelta: number;
  lastPoints: number;
}

interface CrewGateState {
  votes: Map<string, RegattaChannel | RegattaPosture>;
  attempts: Map<string, [RegattaBeatState, RegattaBeatState]>;
  channel: RegattaChannel;
  posture: RegattaPosture;
  route: RegattaRoute;
  helmDisagreement: boolean;
  trimDisagreement: boolean;
  rowHits: number;
  rowDenominator: number;
}

interface ActiveGate {
  gate: RegattaGate;
  startedAt: number;
  locked: boolean;
  beatPlayed: [boolean, boolean];
  resolved: boolean;
  crews: CrewGateState[];
}

type Clock = () => number;
type RegattaSound = ReturnType<typeof createRegattaSound>;
const EPSILON = 1e-6;
const BROADCAST_MS = 200;
const PARTY_POINTS = [10, 8, 6, 4] as const;

function stationFor(player: ParticipantState, heat: number): RegattaStation {
  return player.stationCycle[Math.max(0, Math.min(2, heat))];
}

function choiceOrdinal(choice: RegattaChannel | RegattaPosture | undefined): 0 | 1 | 2 | null {
  if (choice === "left" || choice === "brace") return 0;
  if (choice === "middle" || choice === "push") return 1;
  if (choice === "right") return 2;
  return null;
}

function beatOrdinal(value: RegattaBeatState): 0 | 1 | 2 {
  return value === "hit" ? 1 : value === "miss" ? 2 : 0;
}

function validChoiceForStation(choice: RegattaInput & { t: "regatta:vote" }, station: RegattaStation) {
  return station === "helm"
    ? choice.choice === "left" || choice.choice === "middle" || choice.choice === "right"
    : station === "trim" && (choice.choice === "brace" || choice.choice === "push");
}

export function createHost(ctx: HostContext, clock: Clock = () => performance.now()): GameHost {
  // Crew/course determinism comes from the seed; this nonce rejects inputs
  // buffered across a host refresh or authenticated projector reconnect.
  const roundId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `r${ctx.seed >>> 0}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const assignments = assignRegattaCrews(ctx.players, ctx.seed);
  const participants = new Map<string, ParticipantState>(assignments.map((assignment) => [assignment.player.id, {
    ...assignment,
    connected: assignment.player.connected,
    lastSeq: 0,
    participatesFromGate: assignment.player.connected ? -1 : 0,
    choiceTokens: 5,
    choiceTokenAt: 0,
    lastSyncAt: -Infinity,
  }]));
  const crews: CrewState[] = REGATTA_CREWS.map((_, index) => ({
    index,
    members: [...participants.values()].filter((player) => player.crewIndex === index)
      .sort((a, b) => a.player.seat - b.player.seat || a.player.id.localeCompare(b.player.id)),
    distance: 0,
    totalDistance: 0,
    points: 0,
    heatDistances: [0, 0, 0],
    rank: null,
    previousRank: null,
    lastDelta: 0,
    lastPoints: 0,
  }));
  const course = buildRegattaCourse(ctx.seed);
  const practice = practiceGate(ctx.seed);
  const spectators = new Map<string, Player>();
  const spectatorSyncAt = new Map<string, number>();
  const sound: RegattaSound | null = typeof AudioContext === "undefined" ? null : createRegattaSound();

  let phase: RegattaPhase = "runway";
  let phaseElapsed = 0;
  let phaseStartedAt = 0;
  let nowMs = 0;
  let heat = 0;
  let activeGate: ActiveGate | null = null;
  let reveal: RegattaRevealView[] | undefined;
  let over = assignments.length === 0;
  let destroyed = false;
  let renderedCanvas: HTMLCanvasElement | undefined;
  let revision = 0;
  let broadcastElapsed = 0;
  let lastWallSample = clock();
  let wallAdvancedSinceTick = 0;

  function roleHeat() {
    return phase === "rotation" ? Math.min(2, heat + 1) : heat;
  }

  function nextGateOrdinal() {
    if (activeGate) return activeGate.gate.ordinal + 1;
    if (phase === "runway") return phaseElapsed < REGATTA_TIMING.groupingMs ? -1 : 0;
    if (phase === "rotation") return (heat + 1) * REGATTA_TIMING.gatesPerHeat;
    return heat * REGATTA_TIMING.gatesPerHeat;
  }

  function safeChannel(gate: RegattaGate) {
    return gate.lanes.find((lane) => lane.safe)?.channel ?? "middle";
  }

  function membersAt(crew: CrewState, station: RegattaStation, atHeat = heat) {
    return crew.members.filter((player) => stationFor(player, atHeat) === station)
      .sort((a, b) => a.player.seat - b.player.seat || a.player.id.localeCompare(b.player.id));
  }

  function tieBreakMember(crew: CrewState, station: "helm" | "trim", gate: RegattaGate) {
    const members = membersAt(crew, station);
    return members.length < 2 ? null : members[Math.max(0, gate.ordinal) % members.length];
  }

  function resolveChoice(crew: CrewState, station: "helm" | "trim", fallback: RegattaChannel | RegattaPosture) {
    if (!activeGate) return { value: fallback, disagreement: false };
    const members = membersAt(crew, station);
    const submitted = members.flatMap((member) => {
      const value = activeGate!.crews[crew.index].votes.get(member.player.id);
      return value === undefined ? [] : [{ member, value }];
    });
    if (!submitted.length) return { value: fallback, disagreement: false };
    const disagreement = new Set(submitted.map(({ value }) => value)).size > 1;
    if (!disagreement) return { value: submitted[submitted.length - 1].value, disagreement: false };
    const priority = tieBreakMember(crew, station, activeGate.gate);
    return { value: submitted.find(({ member }) => member.player.id === priority?.player.id)?.value ?? submitted[0].value, disagreement: true };
  }

  function refreshChoices() {
    if (!activeGate) return;
    for (const crew of crews) {
      const gateState = activeGate.crews[crew.index];
      const helm = resolveChoice(crew, "helm", safeChannel(activeGate.gate));
      const trim = resolveChoice(crew, "trim", "brace");
      gateState.channel = helm.value as RegattaChannel;
      gateState.posture = trim.value as RegattaPosture;
      gateState.route = activeGate.gate.lanes.find((lane) => lane.channel === gateState.channel)?.route ?? "safe";
      gateState.helmDisagreement = helm.disagreement;
      gateState.trimDisagreement = trim.disagreement;
    }
  }

  function beginGate(gate: RegattaGate) {
    activeGate = {
      gate,
      startedAt: nowMs,
      locked: false,
      beatPlayed: [false, false],
      resolved: false,
      crews: crews.map((crew) => ({
        votes: new Map(),
        attempts: new Map(membersAt(crew, "row", gate.heat).map((player) => [player.player.id, ["waiting", "waiting"]])),
        channel: safeChannel(gate),
        posture: "brace",
        route: "safe",
        helmDisagreement: false,
        trimDisagreement: false,
        rowHits: 0,
        rowDenominator: membersAt(crew, "row", gate.heat).length * 2,
      })),
    };
    refreshChoices();
    revision += 1;
    sound?.play(gate.ordinal < 0 ? "ready" : "gate");
  }

  function currentGateElapsed() {
    return activeGate ? Math.max(0, nowMs - activeGate.startedAt) : 0;
  }

  function currentRanks() {
    return competitionRanks(crews.map((crew) => crew.distance));
  }

  function resolveGate() {
    if (!activeGate || activeGate.resolved) return;
    refreshChoices();
    const beforeRanks = currentRanks();
    for (const crew of crews) {
      const state = activeGate.crews[crew.index];
      for (const attempts of state.attempts.values()) {
        for (let cycle = 0; cycle < 2; cycle += 1) if (attempts[cycle] === "waiting") attempts[cycle] = "miss";
      }
      state.rowHits = [...state.attempts.values()].flat().filter((attempt) => attempt === "hit").length;
      const rowing = state.rowDenominator ? state.rowHits / state.rowDenominator : 0;
      const delta = distanceFor(activeGate.gate.water, state.route, state.posture, rowing);
      crew.previousRank = beforeRanks[crew.index];
      crew.lastDelta = delta;
      if (activeGate.gate.ordinal >= 0) {
        crew.distance = Math.round((crew.distance + delta) * 10) / 10;
        crew.totalDistance = Math.round((crew.totalDistance + delta) * 10) / 10;
      }
    }
    const afterRanks = currentRanks();
    crews.forEach((crew) => { crew.rank = afterRanks[crew.index]; });
    activeGate.resolved = true;
    revision += 1;
    sound?.play("surge");
    if (activeGate.crews.some((state) => state.route === "reef")) sound?.play("splash");
  }

  function finishHeat() {
    const distances = crews.map((crew) => crew.distance);
    const points = pointsForHeat(distances, heat);
    const ranks = competitionRanks(distances);
    reveal = crews.map((crew) => {
      crew.heatDistances[heat] = crew.distance;
      crew.lastPoints = points[crew.index];
      crew.points += points[crew.index];
      crew.rank = ranks[crew.index];
      return { crewId: REGATTA_CREWS[crew.index].id, rank: ranks[crew.index], distance: crew.distance, pointsAwarded: points[crew.index], totalPoints: crew.points };
    });
    activeGate = null;
    revision += 1;
    if (heat < REGATTA_TIMING.heats - 1) {
      phase = "rotation";
      phaseElapsed = 0;
      phaseStartedAt = nowMs;
      sound?.play("heat");
    } else {
      const ranksOverall = overallRanks(
        crews.map((crew) => crew.points),
        crews.map((crew) => crew.heatDistances[2]),
        crews.map((crew) => crew.totalDistance),
      );
      crews.forEach((crew) => { crew.rank = ranksOverall[crew.index]; });
      phase = "reveal";
      phaseElapsed = 0;
      phaseStartedAt = nowMs;
      sound?.play("finish");
    }
  }

  function beginHeat(nextHeat: number) {
    heat = nextHeat;
    phase = "heat";
    phaseElapsed = 0;
    phaseStartedAt = nowMs;
    for (const crew of crews) {
      crew.distance = 0;
      crew.previousRank = null;
      crew.rank = null;
      crew.lastDelta = 0;
    }
    beginGate(course[heat * REGATTA_TIMING.gatesPerHeat]);
    sound?.play(heat === 0 ? "go" : "heat");
  }

  function endGate() {
    if (!activeGate) return;
    if (activeGate.gate.ordinal < 0) {
      activeGate = null;
      revision += 1;
      return;
    }
    const nextIndex = activeGate.gate.index + 1;
    if (nextIndex >= REGATTA_TIMING.gatesPerHeat) finishHeat();
    else beginGate(course[heat * REGATTA_TIMING.gatesPerHeat + nextIndex]);
  }

  function nextEventDelay() {
    if (phase === "finished") return Math.max(0, REGATTA_TIMING.overallRevealMs - phaseElapsed);
    if (phase === "rotation") return Math.max(0, REGATTA_TIMING.rotationMs - phaseElapsed);
    if (phase === "reveal") return Math.max(0, REGATTA_TIMING.heatRevealMs - phaseElapsed);
    if (phase === "runway" && !activeGate) {
      if (phaseElapsed < REGATTA_TIMING.groupingMs - EPSILON) return REGATTA_TIMING.groupingMs - phaseElapsed;
      if (phaseElapsed < REGATTA_TIMING.runwayMs - EPSILON) return REGATTA_TIMING.runwayMs - phaseElapsed;
      return 0;
    }
    if (!activeGate) return Infinity;
    const elapsed = currentGateElapsed();
    if (!activeGate.locked) return Math.max(0, REGATTA_TIMING.chooseMs - elapsed);
    if (!activeGate.beatPlayed[0]) return Math.max(0, REGATTA_TIMING.beatCentersMs[0] - elapsed);
    if (!activeGate.beatPlayed[1]) return Math.max(0, REGATTA_TIMING.beatCentersMs[1] - elapsed);
    if (!activeGate.resolved) return Math.max(0, REGATTA_TIMING.surgeMs - elapsed);
    return Math.max(0, REGATTA_TIMING.gateMs - elapsed);
  }

  function handleEvent() {
    if (phase === "rotation") {
      beginHeat(heat + 1);
      return;
    }
    if (phase === "reveal") {
      phase = "finished";
      phaseElapsed = 0;
      phaseStartedAt = nowMs;
      revision += 1;
      return;
    }
    if (phase === "finished") {
      over = true;
      revision += 1;
      return;
    }
    if (phase === "runway" && !activeGate) {
      if (phaseElapsed < REGATTA_TIMING.runwayMs - EPSILON) beginGate(practice);
      else beginHeat(0);
      return;
    }
    if (!activeGate) return;
    const elapsed = currentGateElapsed();
    if (!activeGate.locked && elapsed + EPSILON >= REGATTA_TIMING.chooseMs) {
      activeGate.locked = true;
      refreshChoices();
      revision += 1;
    } else if (!activeGate.beatPlayed[0] && elapsed + EPSILON >= REGATTA_TIMING.beatCentersMs[0]) {
      activeGate.beatPlayed[0] = true;
      sound?.play("beat");
    } else if (!activeGate.beatPlayed[1] && elapsed + EPSILON >= REGATTA_TIMING.beatCentersMs[1]) {
      activeGate.beatPlayed[1] = true;
      sound?.play("beat");
    } else if (!activeGate.resolved && elapsed + EPSILON >= REGATTA_TIMING.surgeMs) resolveGate();
    else if (elapsed + EPSILON >= REGATTA_TIMING.gateMs) endGate();
  }

  function advance(milliseconds: number) {
    let remaining = Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0;
    let guard = 0;
    while (remaining > EPSILON && !over && guard++ < 256) {
      const untilEvent = nextEventDelay();
      const step = Math.min(remaining, untilEvent);
      if (step > 0) {
        nowMs += step;
        phaseElapsed += step;
        broadcastElapsed += step;
        remaining -= step;
      }
      if (untilEvent <= step + EPSILON) handleEvent();
      if (step <= EPSILON && untilEvent > EPSILON) break;
    }
    if (broadcastElapsed + EPSILON >= BROADCAST_MS) {
      broadcastElapsed %= BROADCAST_MS;
      sendShared();
    }
  }

  function syncWall() {
    const sample = clock();
    if (!Number.isFinite(sample)) return;
    const elapsed = Math.max(0, sample - lastWallSample);
    lastWallSample = Math.max(lastWallSample, sample);
    if (elapsed > 0) {
      advance(elapsed);
      wallAdvancedSinceTick += elapsed;
    }
  }

  function accessFor(player: Player): RegattaAccess {
    const state = participants.get(player.id);
    if (!state) return {
      t: "regatta:access", rev: 0, roundId, playerId: player.id, seat: player.seat,
      spectator: true,
      crew: { crewId: "spectator", name: "Spectator", color: "#5B6B73", icon: "gull" },
      station: "helm", nextStation: "row", stationCycle: ["helm", "row", "trim"], tieBreak: false,
      participatesFromGate: Number.MAX_SAFE_INTEGER, members: [],
    };
    const crew = crews[state.crewIndex];
    const identity = REGATTA_CREWS[state.crewIndex];
    return {
      t: "regatta:access",
      rev: state.lastSeq,
      roundId,
      playerId: player.id,
      seat: player.seat,
      spectator: false,
      crew: { crewId: identity.id, name: identity.name, color: identity.color, icon: identity.icon },
      station: stationFor(state, roleHeat()),
      nextStation: stationFor(state, Math.min(2, roleHeat() + 1)),
      stationCycle: state.stationCycle,
      tieBreak: Boolean(activeGate && (tieBreakMember(crew, "helm", activeGate.gate)?.player.id === player.id
        || tieBreakMember(crew, "trim", activeGate.gate)?.player.id === player.id)),
      participatesFromGate: state.participatesFromGate,
      members: crew.members.map((member) => ({
        playerId: member.player.id,
        seat: member.player.seat,
        name: member.player.name,
        station: stationFor(member, roleHeat()),
        connected: member.connected,
      })),
    };
  }

  function sendAccess(player: Player) {
    ctx.send(accessFor(player), player.id);
  }

  function sharedFeedback(): RegattaSeatFeedback[] {
    if (!activeGate) return [];
    return [...participants.values()].sort((a, b) => a.player.seat - b.player.seat).map((player) => {
      const state = activeGate!.crews[player.crewIndex];
      const attempts = state.attempts.get(player.player.id) ?? ["waiting", "waiting"];
      const crew = crews[player.crewIndex];
      const priority = tieBreakMember(crew, "helm", activeGate!.gate)?.player.id === player.player.id
        || tieBreakMember(crew, "trim", activeGate!.gate)?.player.id === player.player.id;
      return [player.player.seat, choiceOrdinal(state.votes.get(player.player.id)), activeGate!.locked ? 1 : 0,
        beatOrdinal(attempts[0]), beatOrdinal(attempts[1]), priority ? 1 : 0] as const;
    });
  }

  function sharedState(): RegattaSharedState {
    return {
      t: "regatta:s",
      v: revision,
      r: roundId,
      p: phase,
      ms: Math.round(phaseRemaining()),
      h: roleHeat(),
      g: activeGate?.gate.index ?? -1,
      o: activeGate?.gate.ordinal ?? -1,
      id: activeGate?.gate.id ?? null,
      ge: Math.round(currentGateElapsed()),
      ...(activeGate ? { gate: {
        w: activeGate.gate.water,
        l: activeGate.gate.lanes.map((lane) => [lane.channel, lane.route, lane.safe ? 1 : 0] as const),
      } } : {}),
      c: crews.map((crew) => {
        const gate = activeGate?.crews[crew.index];
        return [REGATTA_CREWS[crew.index].id, gate?.channel ?? "middle", gate?.posture ?? "brace",
          crew.distance, crew.points, crew.rank] as const;
      }),
      f: sharedFeedback(),
    };
  }

  function sendShared() {
    ctx.send(sharedState());
  }

  function phaseRemaining() {
    if (activeGate) return Math.max(0, REGATTA_TIMING.gateMs - currentGateElapsed());
    if (phase === "runway") return Math.max(0, REGATTA_TIMING.runwayMs - phaseElapsed);
    if (phase === "rotation") return Math.max(0, REGATTA_TIMING.rotationMs - phaseElapsed);
    if (phase === "reveal") return Math.max(0, REGATTA_TIMING.heatRevealMs - phaseElapsed);
    if (phase === "finished") return Math.max(0, REGATTA_TIMING.overallRevealMs - phaseElapsed);
    return 0;
  }

  function prompt() {
    if (phase === "runway" && phaseElapsed < REGATTA_TIMING.groupingMs) return "Find your flag, crew and first station";
    if (phase === "runway" && activeGate) return "Practice together — this gate does not score";
    if (phase === "runway") return "Get ready — race starts in 3";
    if (phase === "rotation") return "New station — check your phone";
    if (phase === "reveal" || phase === "finished") return "Regatta results";
    if ((activeGate?.resolved)) return "SURGE! Distance added";
    if ((currentGateElapsed()) >= REGATTA_TIMING.chooseMs) return "ROW — one tap on each beat";
    return "Choose a channel and sail posture";
  }

  function view(): RegattaView {
    const ranks = currentRanks();
    const gateElapsed = currentGateElapsed();
    return {
      phase,
      nowMs,
      phaseStartedAtMs: activeGate?.startedAt ?? phaseStartedAt,
      phaseEndsAtMs: nowMs + phaseRemaining(),
      countdownMs: phaseRemaining(),
      heatIndex: heat,
      heatCount: 3,
      gate: activeGate ? {
        id: activeGate.gate.id,
        heatIndex: activeGate.gate.heat,
        gateIndex: activeGate.gate.index,
        scored: activeGate.gate.ordinal >= 0,
        water: activeGate.gate.water,
        elapsedMs: gateElapsed,
        durationMs: 8000,
        chooseEndsMs: 3500,
        rowStartsMs: 3500,
        beatCentersMs: [4500, 6250],
        attemptCyclesMs: [[3500, 5375], [5375, 7100]],
        surgeStartsMs: 7100,
        lanes: activeGate.gate.lanes,
      } : null,
      crews: crews.map((crew): RegattaCrewView => {
        const gate = activeGate?.crews[crew.index];
        const identity = REGATTA_CREWS[crew.index];
        const contributions: RegattaContributionView[] = crew.members.map((member) => {
          const station = stationFor(member, roleHeat());
          const attempts = gate?.attempts.get(member.player.id) ?? ["waiting", "waiting"];
          const voted = gate?.votes.has(member.player.id) ?? false;
          const state: RegattaContributionView["state"] = !member.connected ? "absent" : station === "row"
            ? attempts[1] !== "waiting" ? attempts[1] : attempts[0]
            : activeGate?.locked ? "locked" : voted ? "confirmed" : "waiting";
          return {
            playerId: member.player.id, seat: member.player.seat, name: member.player.name, station,
            connected: member.connected, state, ...(station === "row" ? { beats: attempts } : {}),
          };
        }).sort((a, b) => REGATTA_STATIONS.indexOf(a.station) - REGATTA_STATIONS.indexOf(b.station) || a.seat - b.seat);
        return {
          crewId: identity.id, name: identity.name, color: identity.color, icon: identity.icon, flagShape: identity.flagShape, station: crew.index,
          members: crew.members.map((member) => ({ playerId: member.player.id, seat: member.player.seat, name: member.player.name,
            station: stationFor(member, roleHeat()), connected: member.connected })),
          distance: crew.distance, totalDistance: crew.totalDistance, points: crew.points,
          rank: phase === "reveal" || phase === "finished" ? crew.rank : ranks[crew.index], previousRank: crew.previousRank,
          route: gate?.route ?? "safe", channel: gate?.channel ?? "middle", posture: gate?.posture ?? "brace",
          provisional: Boolean(activeGate && !activeGate.locked),
          disagreement: { helm: gate?.helmDisagreement ?? false, trim: gate?.trimDisagreement ?? false },
          tieBreak: {
            helmPlayerId: activeGate ? tieBreakMember(crew, "helm", activeGate.gate)?.player.id ?? null : null,
            trimPlayerId: activeGate ? tieBreakMember(crew, "trim", activeGate.gate)?.player.id ?? null : null,
          },
          contributions, lastDelta: crew.lastDelta, rowHits: gate?.rowHits ?? 0, rowDenominator: gate?.rowDenominator ?? 0,
        };
      }),
      prompt: prompt(),
      reveal,
    };
  }

  function consumeChoiceToken(player: ParticipantState) {
    const elapsed = Math.max(0, nowMs - player.choiceTokenAt);
    player.choiceTokens = Math.min(5, player.choiceTokens + elapsed * 0.002);
    player.choiceTokenAt = nowMs;
    if (player.choiceTokens < 1) return false;
    player.choiceTokens -= 1;
    return true;
  }

  function onInput(playerId: string, value: unknown) {
    if (destroyed || !isRegattaInput(value)) return;
    syncWall();
    const player = participants.get(playerId);
    if (value.t === "regatta:sync") {
      const joined = player?.player ?? spectators.get(playerId);
      const lastSync = player?.lastSyncAt ?? spectatorSyncAt.get(playerId) ?? -Infinity;
      if (joined && nowMs - lastSync >= 2_000) {
        if (player) player.lastSyncAt = nowMs;
        else spectatorSyncAt.set(playerId, nowMs);
        sendAccess(joined);
      }
      return;
    }
    if (!player || !player.connected || !activeGate || value.roundId !== roundId) return;
    if (value.heat !== activeGate.gate.heat || value.gate !== activeGate.gate.index) return;
    if (value.seq <= player.lastSeq) return;
    if (player.participatesFromGate > activeGate.gate.ordinal) return;
    const station = stationFor(player, activeGate.gate.heat);
    const elapsed = currentGateElapsed();
    if (value.t === "regatta:vote") {
      if (elapsed >= REGATTA_TIMING.chooseMs || !validChoiceForStation(value, station) || !consumeChoiceToken(player)) return;
      player.lastSeq = value.seq;
      activeGate.crews[player.crewIndex].votes.set(playerId, value.choice);
      refreshChoices();
      revision += 1;
      return;
    }
    if (station !== "row") return;
    const [cycleStart, cycleEnd] = REGATTA_TIMING.attemptCyclesMs[value.cycle];
    if (elapsed < cycleStart || elapsed >= cycleEnd) return;
    const attempts = activeGate.crews[player.crewIndex].attempts.get(playerId);
    if (!attempts || attempts[value.cycle] !== "waiting") return;
    player.lastSeq = value.seq;
    const center = REGATTA_TIMING.beatCentersMs[value.cycle];
    attempts[value.cycle] = elapsed >= center - REGATTA_TIMING.hitWindowMs && elapsed <= center + REGATTA_TIMING.hitWindowMs ? "hit" : "miss";
    revision += 1;
  }

  for (const player of ctx.players) sendAccess(player);
  sendShared();

  return {
    onInput,
    onJoin(player) {
      syncWall();
      const state = participants.get(player.id);
      if (state) {
        const wasConnected = state.connected;
        state.connected = player.connected;
        state.player = player;
        if (player.connected && !wasConnected) state.participatesFromGate = nextGateOrdinal();
      } else spectators.set(player.id, player);
      sendAccess(player);
    },
    onLeave(id) {
      syncWall();
      const state = participants.get(id);
      if (state) state.connected = false;
      else {
        spectators.delete(id);
        spectatorSyncAt.delete(id);
      }
      revision += 1;
    },
    onConnectionChange(id, connected) {
      syncWall();
      const state = participants.get(id);
      if (!state) return;
      const wasConnected = state.connected;
      state.connected = connected;
      if (connected && !wasConnected) {
        state.participatesFromGate = nextGateOrdinal();
        sendAccess(state.player);
      }
      revision += 1;
    },
    tick(dt) {
      if (destroyed) return;
      syncWall();
      const fallback = Math.max(0, (Number.isFinite(dt) ? dt : 0) * 1_000 - wallAdvancedSinceTick);
      wallAdvancedSinceTick = 0;
      advance(fallback);
    },
    render(c, width, height) {
      if (renderedCanvas && renderedCanvas !== c.canvas) releaseRegattaBackdrop(renderedCanvas);
      renderedCanvas = c.canvas;
      renderRegatta(c, width, height, view());
    },
    isOver: () => over,
    results(): RoundResult[] {
      const ranks = overallRanks(crews.map((crew) => crew.points), crews.map((crew) => crew.heatDistances[2]), crews.map((crew) => crew.totalDistance));
      return [...participants.values()].sort((a, b) => a.player.seat - b.player.seat).map((player) => {
        const crew = crews[player.crewIndex];
        const place = ranks[player.crewIndex];
        return {
          id: player.player.id,
          place,
          score: PARTY_POINTS[place - 1] ?? 0,
          detail: `${REGATTA_CREWS[player.crewIndex].name} · ${crew.points} regatta points · ${crew.totalDistance.toFixed(1)} distance`,
        };
      });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (renderedCanvas) releaseRegattaBackdrop(renderedCanvas);
      renderedCanvas = undefined;
      sound?.destroy();
      spectators.clear();
      spectatorSyncAt.clear();
    },
  };
}

export type { RegattaHostMessage };
