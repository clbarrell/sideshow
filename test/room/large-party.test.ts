import { env } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import {
  GRACE_MS,
  MAX_HISTORY,
  MAX_MESSAGE_BYTES,
  PARTY_CAPACITY,
  type PartyMode,
  type RoomState,
} from "../../src/shared/protocol";

type Message = Record<string, unknown>;

async function createParty(mode?: PartyMode) {
  const response = await SELF.fetch("https://party.test/api/rooms", {
    method: "POST",
    ...(mode ? { body: JSON.stringify({ mode }), headers: { "Content-Type": "application/json" } } : {}),
  });
  expect(response.status).toBe(201);
  return response.json() as Promise<{ code: string; hostToken: string }>;
}

async function connect(code: string) {
  const response = await SELF.fetch(`https://party.test/parties/room/${code}`, {
    headers: { Upgrade: "websocket" },
  });
  expect(response.status).toBe(101);
  if (!response.webSocket) throw new Error("Expected WebSocket");
  response.webSocket.accept();
  return response.webSocket;
}

function nextMessage(socket: WebSocket): Promise<Message> {
  return new Promise((resolve) => socket.addEventListener("message", (event) => resolve(JSON.parse(String(event.data)) as Message), { once: true }));
}

function nextMessageMatching(socket: WebSocket, matches: (message: Message) => boolean): Promise<Message> {
  return new Promise((resolve) => {
    const onMessage = (event: MessageEvent) => {
      const message = JSON.parse(String(event.data)) as Message;
      if (!matches(message)) return;
      socket.removeEventListener("message", onMessage);
      resolve(message);
    };
    socket.addEventListener("message", onMessage);
  });
}

function nextClose(socket: WebSocket): Promise<CloseEvent> {
  return new Promise((resolve) => socket.addEventListener("close", resolve, { once: true }));
}

async function joinHost(socket: WebSocket, hostToken: string) {
  const welcome = nextMessage(socket);
  socket.send(JSON.stringify({ t: "hello", role: "host", token: hostToken }));
  const message = await welcome;
  await nextMessage(socket);
  return message;
}

async function joinController(socket: WebSocket, key: string, name = key) {
  const welcome = nextMessage(socket);
  socket.send(JSON.stringify({ t: "hello", role: "controller", key, name }));
  const message = await welcome;
  await nextMessage(socket);
  return message;
}

function stateOf(message: Message) {
  return message.state as RoomState;
}

async function joinPlayers(code: string, count: number, offset = 0) {
  const joined: Array<{ socket: WebSocket; key: string; id: string }> = [];
  for (let index = 0; index < count; index++) {
    const playerIndex = index + offset;
    const key = `large-device-${playerIndex}`;
    const socket = await connect(code);
    const welcome = await joinController(socket, key, `Player ${playerIndex + 1}`);
    joined.push({ socket, key, id: (welcome.you as { id: string }).id });
  }
  return joined;
}

async function pickRegatta(host: WebSocket) {
  const picked = nextMessageMatching(host, (message) => stateOf(message)?.gameId === "regatta");
  host.send(JSON.stringify({ t: "pick", gameId: "regatta" }));
  await picked;
}

describe("large-party rooms", () => {
  it("defaults creation to standard, persists large mode, and rejects unknown modes", async () => {
    const standard = await createParty();
    const standardHost = await connect(standard.code);
    expect(stateOf(await joinHost(standardHost, standard.hostToken)).mode).toBe("standard");

    const large = await createParty("large");
    const largeHost = await connect(large.code);
    expect(stateOf(await joinHost(largeHost, large.hostToken)).mode).toBe("large");
    await evictDurableObject(env.Room.get(env.Room.idFromName(large.code)), { webSockets: "close" });
    const resumed = await connect(large.code);
    expect(stateOf(await joinHost(resumed, large.hostToken)).mode).toBe("large");

    for (const body of [{ mode: "enormous" }, { mode: null }, { mode: "large", extra: true }, ["large"]]) {
      const response = await SELF.fetch("https://party.test/api/rooms", { method: "POST", body: JSON.stringify(body) });
      expect(response.status).toBe(400);
    }
  });

  it("admits seats 01–24 and rejects a twenty-fifth controller", async () => {
    const { code } = await createParty("large");
    const players = await joinPlayers(code, PARTY_CAPACITY.large);
    const observer = players.at(-1)?.socket;
    if (!observer) throw new Error("Expected players");

    const overflow = await connect(code);
    const error = nextMessage(overflow);
    const closed = nextClose(overflow);
    overflow.send(JSON.stringify({ t: "hello", role: "controller", key: "large-device-overflow", name: "Overflow" }));
    await expect(error).resolves.toMatchObject({ t: "error", message: "This party is full." });
    await expect(closed).resolves.toMatchObject({ code: 1008 });

    const state = stateOf(await joinController(await connect(code), players[0].key));
    expect(state.players).toHaveLength(24);
    expect(state.players.map((player) => player.seat).sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, index) => index));
  });

  it("uses a 64-socket ceiling for large rooms", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    try {
      const { code } = await createParty("large");
      const pending = await Promise.all(Array.from({ length: 64 }, () => connect(code)));
      const staleCloses = pending.map(nextClose);
      const overflow = await connect(code);
      await expect(nextClose(overflow)).resolves.toMatchObject({ code: 1013 });
      vi.setSystemTime(new Date(Date.now() + 10_001));
      const valid = await connect(code);
      await expect(Promise.all(staleCloses)).resolves.toEqual(
        Array.from({ length: 64 }, () => expect.objectContaining({ code: 1008 })),
      );
      await expect(joinController(valid, "after-large-pending")).resolves.toMatchObject({ t: "welcome" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps Regatta out of standard rooms and other games out of large rooms", async () => {
    const standard = await createParty();
    const standardHost = await connect(standard.code);
    await joinHost(standardHost, standard.hostToken);
    const standardRejected = nextMessageMatching(standardHost, (message) => message.t === "state");
    standardHost.send(JSON.stringify({ t: "pick", gameId: "regatta" }));
    expect(stateOf(await standardRejected).gameId).toBeNull();

    const invalid = await createParty("large");
    const invalidHost = await connect(invalid.code);
    await joinHost(invalidHost, invalid.hostToken);
    const largeRejected = nextMessageMatching(invalidHost, (message) => message.t === "state");
    invalidHost.send(JSON.stringify({ t: "pick", gameId: "kart" }));
    expect(stateOf(await largeRejected).gameId).toBeNull();
  });

  it("selects Regatta below minimum but only launches with 12–24 connected players in seat order", async () => {
    const party = await createParty("large");
    const host = await connect(party.code);
    await joinHost(host, party.hostToken);
    const players = await joinPlayers(party.code, 11);
    await pickRegatta(host);
    const tooSmall = nextMessageMatching(host, (message) => stateOf(message)?.phase === "lobby");
    host.send(JSON.stringify({ t: "launch" }));
    expect(stateOf(await tooSmall)).toMatchObject({ phase: "lobby", gameId: "regatta", activeRound: null });

    players.push(...await joinPlayers(party.code, 1, 11));
    const launched = nextMessageMatching(host, (message) => message.t === "launch");
    const playing = nextMessageMatching(host, (message) => stateOf(message)?.phase === "playing");
    host.send(JSON.stringify({ t: "launch" }));
    await launched;
    expect(stateOf(await playing).activeRound?.participantIds).toEqual(players.map((player) => player.id));
  });

  it("freezes large-round membership, blocks late input, and requires exact result coverage", async () => {
    const party = await createParty("large");
    let host = await connect(party.code);
    await joinHost(host, party.hostToken);
    const players = await joinPlayers(party.code, 12);
    await pickRegatta(host);
    const playing = nextMessageMatching(host, (message) => stateOf(message)?.phase === "playing");
    host.send(JSON.stringify({ t: "launch" }));
    const round = stateOf(await playing);
    expect(round.activeRound?.participantIds).toEqual(players.map((player) => player.id));

    const late = await connect(party.code);
    const lateWelcome = await joinController(late, "late-large-player", "Late");
    expect(stateOf(lateWelcome).activeRound?.participantIds).not.toContain((lateWelcome.you as { id: string }).id);
    late.send(JSON.stringify({ t: "g", d: { action: "late" } }));
    const routed = nextMessageMatching(host, (message) => message.t === "g");
    players[0].socket.send(JSON.stringify({ t: "g", d: { action: "participant" } }));
    await expect(routed).resolves.toMatchObject({ t: "g", from: players[0].id, d: { action: "participant" } });

    const incomplete = players.slice(0, 11).map((player, index) => ({ id: player.id, place: index + 1, score: 1 }));
    const rejected = nextClose(host);
    host.send(JSON.stringify({ t: "roundOver", gameName: "Regatta", results: incomplete }));
    await expect(rejected).resolves.toMatchObject({ code: 1008 });

    host = await connect(party.code);
    expect(stateOf(await joinHost(host, party.hostToken)).phase).toBe("playing");
    const impossiblePlace = players.map((player, index) => ({ id: player.id, place: index === 11 ? 24 : index + 1, score: 1 }));
    const placeRejected = nextClose(host);
    host.send(JSON.stringify({ t: "roundOver", gameName: "Regatta", results: impossiblePlace }));
    await expect(placeRejected).resolves.toMatchObject({ code: 1008 });

    host = await connect(party.code);
    expect(stateOf(await joinHost(host, party.hostToken)).phase).toBe("playing");
    const results = players.map((player, index) => ({ id: player.id, place: index + 1, score: 1, detail: "d".repeat(64) }));
    const standings = nextMessageMatching(host, (message) => stateOf(message)?.phase === "standings");
    host.send(JSON.stringify({ t: "roundOver", gameName: "G".repeat(64), results }));
    const completed = stateOf(await standings);
    expect(completed.history.at(-1)?.results).toEqual(results);
    expect(completed.totals[(lateWelcome.you as { id: string }).id]).toBeUndefined();
  });

  it("holds all participant seats through a large round after grace expires", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    try {
      const party = await createParty("large");
      const host = await connect(party.code);
      await joinHost(host, party.hostToken);
      const players = await joinPlayers(party.code, 24);
      await pickRegatta(host);
      const playing = nextMessageMatching(host, (message) => stateOf(message)?.phase === "playing");
      host.send(JSON.stringify({ t: "launch" }));
      await playing;

      const disconnected = nextMessageMatching(host, (message) => stateOf(message)?.players.find((player) => player.id === players[0].id)?.connected === false);
      players[0].socket.close(1000, "offline");
      await disconnected;
      vi.setSystemTime(new Date(Date.now() + GRACE_MS + 1));

      const newcomer = await connect(party.code);
      const error = nextMessage(newcomer);
      newcomer.send(JSON.stringify({ t: "hello", role: "controller", key: "new-during-round", name: "New" }));
      await expect(error).resolves.toMatchObject({ t: "error", message: "This party is full." });

      const returning = await connect(party.code);
      const welcome = await joinController(returning, players[0].key);
      expect(welcome.you).toMatchObject({ id: players[0].id, seat: 0 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps worst-case history off routine large-party frames and delivers it to the host on demand", async () => {
    const { code, hostToken } = await createParty("large");
    const ids = Array.from({ length: 24 }, (_, index) => `${index}`.padStart(64, "a"));
    const results = ids.map((id, index) => ({ id, place: index + 1, score: 10_000, detail: "d".repeat(64) }));
    const state: RoomState = {
      code,
      mode: "large",
      partyName: "P".repeat(48),
      phase: "standings",
      gameId: "regatta",
      activeRound: null,
      players: ids.map((id, seat) => ({ id, seat, name: "N".repeat(12), color: "#FFFFFF", connected: true, ready: false, awayAt: null })),
      totals: Object.fromEntries(ids.map((id) => [id, 1_000_000])),
      history: Array.from({ length: MAX_HISTORY }, (_, round) => ({
        round: round + 1,
        gameId: "regatta",
        gameName: "G".repeat(64),
        at: Number.MAX_SAFE_INTEGER,
        results,
      })),
      round: MAX_HISTORY,
      startedAt: Number.MAX_SAFE_INTEGER,
    };

    const storedBytes = new TextEncoder().encode(JSON.stringify(state)).byteLength;
    const inputBytes = new TextEncoder().encode(JSON.stringify({ t: "roundOver", gameName: "G".repeat(64), results })).byteLength;
    expect(storedBytes).toBeLessThan(512 * 1024);
    expect(inputBytes).toBeLessThan(MAX_MESSAGE_BYTES);

    const room = env.Room.getByName(code);
    await runInDurableObject(room, async (_instance, durable) => { await durable.storage.put("state", state); });
    await evictDurableObject(room, { webSockets: "close" });
    const projector = await connect(code);
    const welcome = await joinHost(projector, hostToken);
    expect(new TextEncoder().encode(JSON.stringify(welcome)).byteLength).toBeLessThan(12 * 1024);
    expect(stateOf(welcome)).toMatchObject({ historyCount: MAX_HISTORY, history: [state.history.at(-1)], totals: state.totals });

    const history = nextMessageMatching(projector, (message) => message.t === "history");
    projector.send(JSON.stringify({ t: "getHistory" }));
    await expect(history).resolves.toEqual({ t: "history", history: state.history });
  });
});
