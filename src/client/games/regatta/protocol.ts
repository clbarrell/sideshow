export type RegattaPhase = "runway" | "heat" | "rotation" | "reveal" | "finished";
export type RegattaStation = "helm" | "row" | "trim";
export type RegattaChannel = "left" | "middle" | "right";
export type RegattaRoute = "safe" | "rapids" | "reef";
export type RegattaPosture = "brace" | "push";
export type RegattaWater = "open" | "narrow";
export type RegattaBeatState = "waiting" | "hit" | "miss";
export type RegattaContributionState = RegattaBeatState | "confirmed" | "locked" | "absent";

export interface RegattaGateLane {
  channel: RegattaChannel;
  route: RegattaRoute;
  safe: boolean;
  brace: readonly [number, number];
  push: readonly [number, number];
}
export type GateLane = RegattaGateLane;

export interface RegattaGateView {
  id: string;
  heatIndex: number;
  gateIndex: number;
  scored: boolean;
  water: RegattaWater;
  elapsedMs: number;
  durationMs: 8000;
  chooseEndsMs: 3500;
  rowStartsMs: 3500;
  beatCentersMs: readonly [4500, 6250];
  attemptCyclesMs: readonly [readonly [3500, 5375], readonly [5375, 7100]];
  surgeStartsMs: 7100;
  lanes: readonly RegattaGateLane[];
}

export interface RegattaMemberView {
  playerId: string;
  seat: number;
  name: string;
  station: RegattaStation;
  connected: boolean;
}

export interface RegattaContributionView extends RegattaMemberView {
  state: RegattaContributionState;
  beat?: 0 | 1;
  beats?: readonly [RegattaBeatState, RegattaBeatState];
}

export interface RegattaCrewView {
  crewId: string;
  name: string;
  color: string;
  icon: "anchor" | "sun" | "gull" | "kite";
  flagShape: "swallowtail" | "pennant" | "rounded" | "notched";
  station: number;
  members: RegattaMemberView[];
  distance: number;
  totalDistance: number;
  points: number;
  rank: number | null;
  previousRank: number | null;
  route: RegattaRoute;
  channel: RegattaChannel;
  posture: RegattaPosture;
  provisional: boolean;
  disagreement: { helm: boolean; trim: boolean };
  tieBreak: { helmPlayerId: string | null; trimPlayerId: string | null };
  contributions: RegattaContributionView[];
  lastDelta: number;
  rowHits: number;
  rowDenominator: number;
}

export interface RegattaRevealView {
  crewId: string;
  rank: number;
  distance: number;
  pointsAwarded: number;
  totalPoints: number;
}

export interface RegattaView {
  phase: RegattaPhase;
  nowMs: number;
  phaseStartedAtMs: number;
  phaseEndsAtMs: number;
  countdownMs: number;
  heatIndex: number;
  heatCount: 3;
  gate: RegattaGateView | null;
  crews: RegattaCrewView[];
  prompt: string;
  reveal?: RegattaRevealView[];
}

export type RegattaInput =
  | { t: "regatta:sync"; seq: number }
  | { t: "regatta:vote"; roundId: string; heat: number; gate: number; seq: number; choice: RegattaChannel | RegattaPosture }
  | { t: "regatta:row"; roundId: string; heat: number; gate: number; cycle: 0 | 1; seq: number };

export interface RegattaAccess {
  t: "regatta:access";
  rev: number;
  roundId: string;
  playerId: string;
  seat: number;
  spectator: boolean;
  crew: Pick<RegattaCrewView, "crewId" | "name" | "color" | "icon">;
  station: RegattaStation;
  nextStation: RegattaStation;
  stationCycle: readonly [RegattaStation, RegattaStation, RegattaStation];
  tieBreak: boolean;
  participatesFromGate: number;
  members: RegattaMemberView[];
}

/** Compact wire tuples keep a full 24-seat shared snapshot below 1 KiB. */
export type RegattaSharedCrew = readonly [
  crewId: string,
  channel: RegattaChannel,
  posture: RegattaPosture,
  distance: number,
  points: number,
  rank: number | null,
];
/** vote: helm left/middle/right = 0/1/2, trim brace/push = 0/1. beat: 0 waiting, 1 hit, 2 miss. */
export type RegattaSeatFeedback = readonly [seat: number, vote: 0 | 1 | 2 | null, locked: 0 | 1, beat0: 0 | 1 | 2, beat1: 0 | 1 | 2, tieBreak: 0 | 1];

export interface RegattaSharedState {
  t: "regatta:s";
  v: number;
  r: string;
  p: RegattaPhase;
  ms: number;
  h: number;
  g: number;
  o: number;
  id: string | null;
  ge: number;
  gate?: { w: RegattaWater; l: Array<readonly [RegattaChannel, RegattaRoute, 0 | 1]> };
  c: RegattaSharedCrew[];
  f: RegattaSeatFeedback[];
}

export type RegattaHostMessage = RegattaAccess | RegattaSharedState;

const channels: RegattaChannel[] = ["left", "middle", "right"];
const postures: RegattaPosture[] = ["brace", "push"];

export function isRegattaInput(value: unknown): value is RegattaInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Partial<RegattaInput>;
  if (input.t === "regatta:sync") return Number.isSafeInteger(input.seq) && Number(input.seq) >= 0;
  if (input.t === "regatta:vote") {
    return typeof input.roundId === "string"
      && Number.isInteger(input.heat)
      && Number.isInteger(input.gate)
      && Number.isSafeInteger(input.seq)
      && Number(input.seq) >= 0
      && [...channels, ...postures].includes(input.choice as RegattaChannel | RegattaPosture);
  }
  return input.t === "regatta:row"
    && typeof input.roundId === "string"
    && Number.isInteger(input.heat)
    && Number.isInteger(input.gate)
    && Number.isSafeInteger(input.seq)
    && Number(input.seq) >= 0
    && (input.cycle === 0 || input.cycle === 1);
}

export function isRegattaHostMessage(value: unknown): value is RegattaHostMessage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const frame = value as Partial<RegattaHostMessage>;
  if (frame.t === "regatta:access") {
    return typeof frame.roundId === "string" && typeof frame.playerId === "string"
      && Number.isInteger(frame.seat) && Array.isArray(frame.stationCycle) && frame.stationCycle.length === 3;
  }
  return frame.t === "regatta:s" && typeof frame.r === "string" && typeof frame.p === "string"
    && Number.isFinite(frame.ms) && Array.isArray(frame.c) && Array.isArray(frame.f);
}
