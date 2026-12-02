import type { Player } from "../../../shared/protocol";
import type {
  RegattaChannel,
  RegattaGateLane,
  RegattaPosture,
  RegattaRoute,
  RegattaStation,
  RegattaWater,
} from "./protocol";

export const REGATTA_TIMING = {
  runwayMs: 30_000,
  groupingMs: 19_000,
  practiceMs: 8_000,
  countdownMs: 3_000,
  gateMs: 8_000,
  chooseMs: 3_500,
  surgeMs: 7_100,
  beatCentersMs: [4_500, 6_250] as const,
  attemptCyclesMs: [[3_500, 5_375], [5_375, 7_100]] as const,
  hitWindowMs: 650,
  gatesPerHeat: 6,
  heats: 3,
  rotationMs: 8_000,
  heatRevealMs: 2_000,
  overallRevealMs: 4_000,
  revealMs: 6_000,
} as const;

export const REGATTA_CREWS = [
  { id: "anchor", name: "Anchor", color: "#17345B", icon: "anchor", flagShape: "swallowtail" },
  { id: "sun", name: "Sun", color: "#E9A928", icon: "sun", flagShape: "pennant" },
  { id: "gull", name: "Gull", color: "#168B91", icon: "gull", flagShape: "rounded" },
  { id: "kite", name: "Kite", color: "#D94B4B", icon: "kite", flagShape: "notched" },
] as const;

export const REGATTA_STATIONS: readonly RegattaStation[] = ["helm", "row", "trim"];
export const REGATTA_CHANNELS: readonly RegattaChannel[] = ["left", "middle", "right"];

export interface AssignedPlayer {
  player: Player;
  crewIndex: number;
  group: number;
  stationCycle: readonly [RegattaStation, RegattaStation, RegattaStation];
}

export interface RegattaGate {
  id: string;
  heat: number;
  index: number;
  ordinal: number;
  water: RegattaWater;
  lanes: readonly RegattaGateLane[];
}

export function seededRandom(seed: number) {
  let value = seed >>> 0;
  return () => {
    value += 0x6D2B79F5;
    let mixed = value;
    mixed = Math.imul(mixed ^ mixed >>> 15, mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ mixed >>> 7, mixed | 61);
    return ((mixed ^ mixed >>> 14) >>> 0) / 4_294_967_296;
  };
}

export function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

export function assignRegattaCrews(players: readonly Player[], seed: number): AssignedPlayer[] {
  const random = seededRandom(seed ^ 0x52454741);
  const ordered = shuffled([...players].sort((a, b) => a.seat - b.seat || a.id.localeCompare(b.id)), random);
  const crews: Player[][] = Array.from({ length: REGATTA_CREWS.length }, () => []);
  ordered.forEach((player, index) => crews[index % crews.length].push(player));
  return crews.flatMap((crew, crewIndex) => crew.map((player, group) => {
    const groupIndex = group % REGATTA_STATIONS.length;
    return {
      player,
      crewIndex,
      group: groupIndex,
      stationCycle: [
        REGATTA_STATIONS[groupIndex],
        REGATTA_STATIONS[(groupIndex + 1) % 3],
        REGATTA_STATIONS[(groupIndex + 2) % 3],
      ] as const,
    };
  }));
}

function rewardRange(water: RegattaWater, route: RegattaRoute, posture: RegattaPosture): readonly [number, number] {
  if (route === "reef") return posture === "brace" ? [4, 6] : [2, 4];
  if (route === "safe") {
    if (water === "open") return posture === "brace" ? [9, 13] : [10, 14];
    return posture === "brace" ? [8, 12] : [9, 13];
  }
  if (water === "open") return posture === "brace" ? [11, 13] : [4, 16];
  return posture === "brace" ? [10, 11] : [4, 16];
}

export function buildRegattaCourse(seed: number): RegattaGate[] {
  const random = seededRandom(seed ^ 0x434F5552);
  const gates: RegattaGate[] = [];
  for (let ordinal = 0; ordinal < REGATTA_TIMING.heats * REGATTA_TIMING.gatesPerHeat; ordinal += 1) {
    const heat = Math.floor(ordinal / REGATTA_TIMING.gatesPerHeat);
    const index = ordinal % REGATTA_TIMING.gatesPerHeat;
    const water: RegattaWater = (ordinal + (seed >>> 0)) % 2 === 0 ? "open" : "narrow";
    const routes = shuffled<RegattaRoute>(["safe", "rapids", "reef"], random);
    gates.push({
      id: `${heat + 1}.${index + 1}`,
      heat,
      index,
      ordinal,
      water,
      lanes: REGATTA_CHANNELS.map((channel, lane) => ({
        channel,
        route: routes[lane],
        safe: routes[lane] === "safe",
        brace: rewardRange(water, routes[lane], "brace"),
        push: rewardRange(water, routes[lane], "push"),
      })),
    });
  }
  return gates;
}

export function practiceGate(seed: number): RegattaGate {
  const source = buildRegattaCourse(seed ^ 0x50524143)[0];
  return { ...source, id: "practice", heat: 0, index: -1, ordinal: -1 };
}

export function distanceFor(water: RegattaWater, route: RegattaRoute, posture: RegattaPosture, rowing: number) {
  const p = Math.max(0, Math.min(1, rowing));
  let distance: number;
  if (route === "reef") distance = posture === "brace" ? 4 + 2 * p : 2 + 2 * p;
  else if (route === "safe") distance = (water === "open" ? 9 : 8) + (posture === "push" ? 1 : 0) + 4 * p;
  else if (posture === "push") distance = 4 + 12 * p;
  else distance = water === "open" ? 11 + 2 * p : 10 + p;
  return Math.round(distance * 10) / 10;
}

export function competitionRanks(values: readonly number[]): number[] {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => b.value - a.value || a.index - b.index);
  const result = Array<number>(values.length);
  order.forEach((entry, sortedIndex) => {
    result[entry.index] = sortedIndex > 0 && entry.value === order[sortedIndex - 1].value
      ? result[order[sortedIndex - 1].index]
      : sortedIndex + 1;
  });
  return result;
}

export function pointsForHeat(distances: readonly number[], heat: number) {
  const ranks = competitionRanks(distances);
  const scale = heat === 2 ? 2 : 1;
  return ranks.map((rank) => ([4, 3, 2, 1][rank - 1] ?? 0) * scale);
}

export function overallRanks(points: readonly number[], finalDistances: readonly number[], totalDistances: readonly number[]) {
  const order = points.map((score, index) => ({ score, final: finalDistances[index], total: totalDistances[index], index }))
    .sort((a, b) => b.score - a.score || b.final - a.final || b.total - a.total || a.index - b.index);
  const ranks = Array<number>(points.length);
  order.forEach((entry, sortedIndex) => {
    const previous = order[sortedIndex - 1];
    const tied = previous && entry.score === previous.score && entry.final === previous.final && entry.total === previous.total;
    ranks[entry.index] = tied ? ranks[previous.index] : sortedIndex + 1;
  });
  return ranks;
}

export interface CrewSizeBiasMeasurement {
  meanDistanceFive: number;
  meanDistanceSix: number;
  advantagePercent: number;
  fiveWinRate: number;
  sixWinRate: number;
}

/** Two five-seat and two six-seat crews under exchangeable skill and abstention. */
export function measureFiveVsSixBias(samples = 20_000, seed = 0x5B165B16, availability = 0.9): CrewSizeBiasMeasurement {
  const random = seededRandom(seed);
  let totalFive = 0;
  let totalSix = 0;
  let fiveWins = 0;
  let sixWins = 0;
  const sizes = [5, 5, 6, 6];
  function vote<T>(count: number, gate: number, fallback: T, choose: () => T): T {
    const first = random() < availability ? choose() : undefined;
    const second = count === 2 && random() < availability ? choose() : undefined;
    return (gate % 2 ? second ?? first : first ?? second) ?? fallback;
  }
  for (let sample = 0; sample < samples; sample += 1) {
    const skill = sizes.map((size) => Array.from({ length: size }, () => random() < 0.5 ? 0.51 : 0.91));
    const totals = [0, 0, 0, 0];
    const points = [0, 0, 0, 0];
    let distances: number[] = [];
    for (let heat = 0; heat < 3; heat += 1) {
      distances = skill.map((crew) => {
        const stations = REGATTA_STATIONS.map((_, station) => crew.filter((_, member) => (member + heat) % 3 === station));
        let distance = 0;
        for (let gate = 0; gate < 6; gate += 1) {
          const route = vote<RegattaRoute>(stations[0].length, gate, "safe", () => {
            const draw = random();
            return draw < 0.68 ? "safe" : draw < 0.96 ? "rapids" : "reef";
          });
          const posture = vote<RegattaPosture>(stations[2].length, gate, "brace", () => random() < 0.58 ? "brace" : "push");
          let hits = 0;
          for (const playerSkill of stations[1]) {
            if (random() >= availability) continue;
            hits += Number(random() < playerSkill) + Number(random() < playerSkill);
          }
          distance += Math.round(10 * distanceFor(gate % 2 ? "narrow" : "open", route, posture, hits / (stations[1].length * 2)));
        }
        return distance;
      });
      pointsForHeat(distances, heat).forEach((value, crew) => {
        points[crew] += value;
        totals[crew] += distances[crew];
      });
    }
    totalFive += (totals[0] + totals[1]) / 20;
    totalSix += (totals[2] + totals[3]) / 20;
    const winners = overallRanks(points, distances, totals).flatMap((rank, crew) => rank === 1 ? [crew] : []);
    fiveWins += winners.filter((crew) => crew < 2).length / winners.length;
    sixWins += winners.filter((crew) => crew >= 2).length / winners.length;
  }
  const meanDistanceFive = totalFive / samples;
  const meanDistanceSix = totalSix / samples;
  return {
    meanDistanceFive,
    meanDistanceSix,
    advantagePercent: Math.abs(meanDistanceSix - meanDistanceFive) / ((meanDistanceFive + meanDistanceSix) / 2) * 100,
    fiveWinRate: fiveWins / samples,
    sixWinRate: sixWins / samples,
  };
}
