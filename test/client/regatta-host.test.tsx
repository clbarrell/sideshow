import { describe, expect, it } from "vitest";
import type { Player } from "../../src/shared/protocol";
import { createHost } from "../../src/client/games/regatta/host";
import {
  assignRegattaCrews,
  buildRegattaCourse,
  distanceFor,
  measureFiveVsSixBias,
  overallRanks,
  pointsForHeat,
} from "../../src/client/games/regatta/rules";
import type { RegattaAccess, RegattaHostMessage, RegattaSharedState } from "../../src/client/games/regatta/protocol";

function player(index: number): Player {
  return { id: `p${index + 1}`, name: `Player ${index + 1}`, seat: index, color: `hsl(${index * 31} 70% 55%)`, connected: true, ready: true, awayAt: null };
}

function game(count = 24, seed = 71) {
  let time = 0;
  const messages: Array<{ frame: RegattaHostMessage; to?: string }> = [];
  const players = Array.from({ length: count }, (_, index) => player(index));
  const host = createHost({ players, seed, width: 1920, height: 1080,
    send: (frame, to) => messages.push({ frame: frame as RegattaHostMessage, to }) }, () => time);
  const setTime = (milliseconds: number) => { time = milliseconds; host.tick(0); };
  const advance = (milliseconds: number) => setTime(time + milliseconds);
  return { host, messages, players, advance, setTime };
}

function latestShared(messages: Array<{ frame: RegattaHostMessage }>) {
  return messages.findLast(({ frame }) => frame.t === "regatta:s")?.frame as RegattaSharedState | undefined;
}

function access(messages: Array<{ frame: RegattaHostMessage; to?: string }>, id: string) {
  return messages.findLast(({ frame, to }) => frame.t === "regatta:access" && to === id)?.frame as RegattaAccess | undefined;
}

function gateInput(frame: RegattaSharedState, identity: RegattaAccess, extra: Record<string, unknown>) {
  return { roundId: identity.roundId, heat: frame.h, gate: frame.g, ...extra };
}

describe("Regatta rules", () => {
  it("deterministically balances every supported roster and rotates every player through all roles", () => {
    for (let count = 12; count <= 24; count += 1) {
      const roster = Array.from({ length: count }, (_, index) => player(index));
      const assigned = assignRegattaCrews(roster, 1234);
      expect(assignRegattaCrews(roster, 1234)).toEqual(assigned);
      const sizes = [0, 1, 2, 3].map((crew) => assigned.filter((entry) => entry.crewIndex === crew).length);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      expect(new Set(assigned.map((entry) => entry.player.id))).toHaveLength(count);
      expect(assigned.every((entry) => new Set(entry.stationCycle).size === 3)).toBe(true);
    }
    const sizes22 = assignRegattaCrews(Array.from({ length: 22 }, (_, index) => player(index)), 3)
      .reduce<number[]>((sizes, entry) => { sizes[entry.crewIndex] += 1; return sizes; }, [0, 0, 0, 0]);
    expect(sizes22.sort((a, b) => b - a)).toEqual([6, 6, 5, 5]);
  });

  it("builds 18 repeatable shared gates with one safe, rapids and reef each", () => {
    const course = buildRegattaCourse(77);
    expect(course).toEqual(buildRegattaCourse(77));
    expect(course).not.toEqual(buildRegattaCourse(78));
    expect(course).toHaveLength(18);
    for (const gate of course) expect(gate.lanes.map(({ route }) => route).sort()).toEqual(["rapids", "reef", "safe"]);
  });

  it("matches the published distance table and narrow-water crossover", () => {
    expect(distanceFor("open", "safe", "brace", 0)).toBe(9);
    expect(distanceFor("open", "safe", "push", 1)).toBe(14);
    expect(distanceFor("open", "rapids", "brace", 1)).toBe(13);
    expect(distanceFor("open", "rapids", "push", 0)).toBe(4);
    expect(distanceFor("open", "rapids", "push", 1)).toBe(16);
    expect(distanceFor("narrow", "safe", "brace", 0)).toBe(8);
    expect(distanceFor("narrow", "safe", "push", .5)).toBe(11);
    expect(distanceFor("narrow", "rapids", "brace", 0)).toBe(10);
    expect(distanceFor("narrow", "rapids", "brace", .5)).toBe(10.5);
    expect(distanceFor("narrow", "rapids", "push", .5)).toBe(10);
    expect(distanceFor("narrow", "reef", "brace", 1)).toBe(6);
    expect(distanceFor("narrow", "reef", "push", 1)).toBe(4);
  });

  it("uses skipped competition places, a double final, and final-distance then total-distance tie-breaks", () => {
    expect(pointsForHeat([60, 60, 50, 40], 0)).toEqual([4, 4, 2, 1]);
    expect(pointsForHeat([60, 50, 40, 30], 2)).toEqual([8, 6, 4, 2]);
    expect(overallRanks([8, 8, 8, 7], [60, 60, 55, 90], [150, 140, 160, 200])).toEqual([1, 2, 3, 4]);
    expect(overallRanks([8, 8, 4, 2], [60, 60, 20, 10], [150, 150, 60, 30])).toEqual([1, 1, 3, 4]);
  });

  it("documents the 5-vs-6 exchangeable-skill case below its rebalance threshold", () => {
    for (const [seed, availability] of [[0x5B165B16, 0.97], [0x6131, 0.85]]) {
      const measured = measureFiveVsSixBias(20_000, seed, availability);
      expect(measured.advantagePercent).toBeLessThan(5);
      expect(Math.abs(measured.fiveWinRate - measured.sixWinRate)).toBeLessThan(0.1);
    }
  });
});

describe("Regatta host", () => {
  it("catches up through the exact 30s runway, 3x48s heats, 2x8s rotations and 6s reveal", () => {
    const { host, messages, advance } = game();
    advance(19_000);
    expect(latestShared(messages)).toMatchObject({ p: "runway", id: "practice", g: -1, o: -1 });
    advance(8_000);
    expect(latestShared(messages)).toMatchObject({ p: "runway", id: null });
    advance(3_000);
    expect(latestShared(messages)).toMatchObject({ p: "heat", h: 0, g: 0, o: 0 });
    advance(48_000);
    expect(latestShared(messages)).toMatchObject({ p: "rotation", h: 1 });
    advance(8_000 + 48_000);
    expect(latestShared(messages)).toMatchObject({ p: "rotation", h: 2 });
    advance(8_000 + 48_000);
    expect(latestShared(messages)).toMatchObject({ p: "reveal", h: 2 });
    advance(2_000);
    expect(latestShared(messages)?.p).toBe("finished");
    expect(host.isOver()).toBe(false);
    expect(latestShared(messages)?.c.every((crew) => crew[5] === 1)).toBe(true);
    advance(3_999);
    expect(host.isOver()).toBe(false);
    advance(1);
    expect(host.isOver()).toBe(true);
    expect(host.results()).toHaveLength(24);
    expect(host.results().every(({ place, score, detail }) => place === 1 && score === 10 && detail.includes("16 regatta points"))).toBe(true);
  });

  it("uses a fresh simulation-session id while preserving seeded assignment and course", () => {
    const first = game(12, 99);
    const second = game(12, 99);
    const accessOne = access(first.messages, "p1")!;
    const accessTwo = access(second.messages, "p1")!;
    expect(accessOne.roundId).not.toBe(accessTwo.roundId);
    expect(accessOne.crew).toEqual(accessTwo.crew);
    first.advance(30_000);
    second.advance(30_000);
    expect(latestShared(first.messages)?.gate).toEqual(latestShared(second.messages)?.gate);
  });

  it("accepts inclusive hit edges, consumes early misses, rejects duplicates, and keeps missing rowers in the denominator", () => {
    const { host, messages, advance, setTime } = game(24, 11);
    advance(30_000);
    const shared = latestShared(messages)!;
    const rower = Array.from({ length: 24 }, (_, index) => access(messages, `p${index + 1}`)!)
      .find((frame) => frame.stationCycle[0] === "row")!;
    const lowerEdgeRower = Array.from({ length: 24 }, (_, index) => access(messages, `p${index + 1}`)!)
      .find((frame) => frame.stationCycle[0] === "row" && frame.crew.crewId !== rower.crew.crewId)!;
    setTime(33_500);
    host.onInput(rower.playerId, gateInput(shared, rower, { t: "regatta:row", cycle: 0, seq: 1 }));
    setTime(33_850);
    host.onInput(lowerEdgeRower.playerId, gateInput(shared, lowerEdgeRower, { t: "regatta:row", cycle: 0, seq: 1 }));
    setTime(34_500);
    host.onInput(rower.playerId, gateInput(shared, rower, { t: "regatta:row", cycle: 0, seq: 2 }));
    setTime(36_900);
    host.onInput(rower.playerId, gateInput(shared, rower, { t: "regatta:row", cycle: 1, seq: 2 }));
    setTime(37_100);
    const result = latestShared(messages)!;
    expect(result.f.find(([seat]) => seat === rower.seat)!.slice(3, 5)).toEqual([2, 1]);
    expect(result.f.find(([seat]) => seat === lowerEdgeRower.seat)![3]).toBe(1);
    const crew = result.c.find(([id]) => id === rower.crew.crewId)!;
    expect(crew[3]).toBe(distanceFor(result.gate!.w, "safe", "brace", 1 / 4));
  });

  it("uses alternating submitted-member tie-breaks and never invents an unvoted route", () => {
    const { host, messages, advance, setTime } = game(24, 19);
    advance(30_000);
    const shared = latestShared(messages)!;
    const helms = Array.from({ length: 24 }, (_, index) => access(messages, `p${index + 1}`)!)
      .filter((frame) => frame.stationCycle[0] === "helm");
    const pair = [...Map.groupBy(helms, (frame) => frame.crew.crewId).values()].find((members) => members.length === 2)!
      .sort((a, b) => a.seat - b.seat);
    const choices = shared.gate!.l.map(([channel]) => channel);
    setTime(30_100);
    host.onInput(pair[0].playerId, gateInput(shared, pair[0], { t: "regatta:vote", seq: 1, choice: choices[0] }));
    host.onInput(pair[1].playerId, gateInput(shared, pair[1], { t: "regatta:vote", seq: 1, choice: choices[1] }));
    advance(200);
    const selected = latestShared(messages)!.c.find(([id]) => id === pair[0].crew.crewId)![1];
    expect(selected).toBe(choices[0]);
    expect(selected).not.toBe(choices[2]);
  });

  it("locks choices at 3.5s, accepts safe monotonic sequence gaps, and rejects malformed, stale, and wrong-gate input", () => {
    const { host, messages, advance, setTime } = game(24, 23);
    advance(30_000);
    const shared = latestShared(messages)!;
    const helm = Array.from({ length: 24 }, (_, index) => access(messages, `p${index + 1}`)!)
      .find((frame) => frame.stationCycle[0] === "helm")!;
    expect(() => host.onInput(helm.playerId, null)).not.toThrow();
    setTime(33_499);
    host.onInput(helm.playerId, gateInput(shared, helm, { t: "regatta:vote", seq: 1, choice: "left" }));
    host.onInput(helm.playerId, gateInput(shared, helm, { t: "regatta:vote", seq: 1_000_000, choice: "middle" }));
    host.onInput(helm.playerId, gateInput(shared, helm, { t: "regatta:vote", seq: Number.POSITIVE_INFINITY, choice: "right" }));
    setTime(33_500);
    host.onInput(helm.playerId, gateInput(shared, helm, { t: "regatta:vote", seq: 1_000_001, choice: "right" }));
    host.onInput(helm.playerId, gateInput(shared, helm, { t: "regatta:vote", seq: 999_999, choice: "left" }));
    host.onInput(helm.playerId, { ...gateInput(shared, helm, { t: "regatta:vote", seq: 1_000_002, choice: "right" }), gate: 99 });
    advance(200);
    const feedback = latestShared(messages)!.f.find(([seat]) => seat === helm.seat)!;
    expect(feedback[1]).toBe(1);
    expect(feedback[2]).toBe(1);
  });

  it("holds a reconnecting rower until the next gate", () => {
    const { host, messages, advance, setTime } = game(24, 29);
    advance(30_000);
    const first = latestShared(messages)!;
    const rower = Array.from({ length: 24 }, (_, index) => access(messages, `p${index + 1}`)!)
      .find((frame) => frame.stationCycle[0] === "row")!;
    setTime(34_000);
    host.onConnectionChange?.(rower.playerId, false);
    host.onConnectionChange?.(rower.playerId, true);
    const reconnect = access(messages, rower.playerId)!;
    expect(reconnect.participatesFromGate).toBe(1);
    host.onInput(rower.playerId, gateInput(first, reconnect, { t: "regatta:row", cycle: 0, seq: 1 }));
    setTime(38_000);
    const gateTwo = latestShared(messages)!;
    expect(gateTwo.o).toBe(1);
    setTime(42_500);
    host.onInput(rower.playerId, gateInput(gateTwo, reconnect, { t: "regatta:row", cycle: 0, seq: 1 }));
    advance(200);
    expect(latestShared(messages)!.f.find(([seat]) => seat === rower.seat)![3]).toBe(1);
  });

  it("keeps 24-seat shared state <=1KiB, broadcasts <=5Hz, and stays under the 60-message cold-sync burst", () => {
    const { host, messages, players, advance } = game(24, 31);
    expect(messages).toHaveLength(25);
    for (const participant of players) host.onInput(participant.id, { t: "regatta:sync", seq: 1 });
    for (const participant of players) host.onInput(participant.id, { t: "regatta:sync", seq: 2 });
    expect(messages).toHaveLength(49);
    expect(messages.filter(({ to }) => to !== undefined)).toHaveLength(48);
    messages.length = 0;
    advance(19_000);
    messages.length = 0;
    for (let index = 0; index < 20; index += 1) advance(50);
    const broadcasts = messages.filter(({ frame, to }) => frame.t === "regatta:s" && to === undefined);
    expect(broadcasts.length).toBeLessThanOrEqual(5);
    expect(Math.max(...broadcasts.map(({ frame }) => JSON.stringify(frame).length))).toBeLessThanOrEqual(1_024);
  });

  it("makes late arrivals spectators and destroys idempotently", () => {
    const { host, messages } = game(12);
    const late = player(20);
    host.onJoin?.(late);
    expect(access(messages, late.id)).toMatchObject({ spectator: true, participatesFromGate: Number.MAX_SAFE_INTEGER });
    expect(() => host.destroy?.()).not.toThrow();
    expect(() => host.destroy?.()).not.toThrow();
  });
});
