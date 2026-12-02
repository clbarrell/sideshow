import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RegattaController from "../../src/client/games/regatta/controller";
import type { RegattaAccess, RegattaSharedState, RegattaStation } from "../../src/client/games/regatta/protocol";

vi.mock("../../src/client/audio", () => ({
  isAudioMuted: () => false,
  setAudioMuted: vi.fn(),
  unlockAudio: vi.fn(),
  subscribeAudioMuted: () => () => {},
}));
vi.mock("../../src/client/games/regatta/sound", () => ({
  createRegattaSound: () => ({ play: vi.fn(), destroy: vi.fn() }),
}));

const you = {
  id: "p1", seat: 0, name: "Alex", color: "#17345B", connected: true, ready: true, awayAt: null,
};

function assignment(station: RegattaStation, roundId = "round-1"): RegattaAccess {
  return {
    t: "regatta:access", roundId, playerId: you.id, seat: you.seat, rev: 0,
    spectator: false, crew: { crewId: "anchor", icon: "anchor", name: "Anchor", color: you.color },
    station, nextStation: "trim", stationCycle: [station, "trim", "helm"],
    tieBreak: false, participatesFromGate: -1, members: [],
  };
}

function frame(values: Partial<RegattaSharedState> = {}): RegattaSharedState {
  return {
    t: "regatta:s", v: 1, r: "round-1", p: "runway", h: 0, g: -1,
    o: -1, id: "practice", ge: 0, ms: 7_999, c: [], f: [[0, null, 0, 0, 0, 0]],
    ...values,
  };
}

function pad(station: RegattaStation, state = frame()) {
  const send = vi.fn();
  const ui = render(<RegattaController you={you} connected send={send} last={assignment(station)} />);
  const message = (last: RegattaSharedState | RegattaAccess) =>
    ui.rerender(<RegattaController you={you} connected send={send} last={last} />);
  message(state);
  return { send, message, ...ui };
}

beforeEach(() => vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] }));
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Regatta portrait pad", () => {
  it("lets players practice and coalesces repeated edits to the latest choice", () => {
    const { send, message } = pad("trim");
    const push = screen.getByRole("button", { name: /PUSH/ });
    const brace = screen.getByRole("button", { name: /BRACE/ });
    fireEvent.click(push);
    for (let index = 0; index < 60; index++) fireEvent.click(index % 2 ? brace : push);
    const votes = () => send.mock.calls.map(([wire]) => wire).filter((wire) => wire.t === "regatta:vote");

    expect(votes().map((input) => input.choice)).toEqual(["push"]);
    expect(brace.getAttribute("aria-pressed")).toBe("true");
    act(() => { vi.advanceTimersByTime(500); });
    expect(votes().map((input) => input.choice)).toEqual(["push", "brace"]);

    message(frame({ ge: 500, f: [[0, 0, 0, 0, 0, 0]] }));
    expect(brace.textContent).toContain("CONFIRMED");
  });

  it("sends one row attempt per cycle and preserves separate beat receipts", () => {
    const { send, message, container } = pad("row", frame({ ge: 4_500, f: [[0, null, 1, 0, 0, 0]] }));
    const row = screen.getByRole("button", { name: /ROW/ });
    fireEvent.click(row);
    fireEvent.click(row);
    const attempts = () => send.mock.calls.map(([wire]) => wire).filter((wire) => wire.t === "regatta:row");
    expect(attempts().map((input) => input.cycle)).toEqual([0]);

    message(frame({ ge: 6_250, f: [[0, null, 1, 1, 0, 0]] }));
    expect(container.querySelectorAll(".beat.is-hit")).toHaveLength(1);
    fireEvent.click(row);
    message(frame({ ge: 6_440, f: [[0, null, 1, 1, 2, 0]] }));
    expect(attempts().map((input) => input.cycle)).toEqual([0, 1]);
    expect(container.querySelector(".beat.is-hit")).toBeTruthy();
    expect(container.querySelector(".beat.is-miss")).toBeTruthy();
  });

  it("shows the rowing strike and receipt instead of the voting lock", () => {
    const { message, container } = pad("row", frame({ ge: 4_500, f: [[0, null, 1, 0, 0, 0]] }));
    const row = screen.getByRole("button", { name: /ROW/ });
    expect(row.textContent).toContain("STRIKE NOW");
    expect(container.querySelector("footer")?.textContent).not.toContain("LOCKED");
    fireEvent.click(row);
    expect(row.textContent).toContain("PENDING");
    message(frame({ ge: 4_600, f: [[0, null, 1, 1, 0, 0]] }));
    expect(row.textContent).toContain("HIT!");
    expect(row.hasAttribute("disabled")).toBe(true);
  });

  it("restores the confirmed choice when disconnect discards a pending edit", () => {
    const { send, rerender } = pad("trim", frame({ f: [[0, 1, 0, 0, 0, 0]] }));
    fireEvent.click(screen.getByRole("button", { name: /PUSH/ }));
    fireEvent.click(screen.getByRole("button", { name: /BRACE/ }));
    expect(screen.getAllByText("PENDING")).toHaveLength(2);

    rerender(<RegattaController you={you} connected={false} send={send} last={frame({ f: [[0, 1, 0, 0, 0, 0]] })} />);
    act(() => { vi.advanceTimersByTime(500); });
    rerender(<RegattaController you={you} connected send={send} last={frame({ f: [[0, 1, 0, 0, 0, 0]] })} />);
    expect(screen.getByRole("button", { name: /PUSH.*CONFIRMED/ }).getAttribute("aria-pressed")).toBe("true");
    expect(send.mock.calls.map(([wire]) => wire).filter((wire) => wire.t === "regatta:vote")).toHaveLength(1);
  });

  it("disables stale projector controls and ignores frames from a prior race session", () => {
    const { message } = pad("helm");
    expect(screen.getByRole("button", { name: /LEFT/ })).toBeTruthy();
    act(() => { vi.advanceTimersByTime(1_300); });
    expect(screen.getByRole("heading", { name: "WAITING FOR PROJECTOR" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /LEFT/ })).toBeNull();

    message(assignment("helm", "round-2"));
    message(frame());
    expect(screen.queryByRole("button", { name: /LEFT/ })).toBeNull();
    message(frame({ r: "round-2" }));
    expect(screen.getByRole("button", { name: /LEFT/ })).toBeTruthy();
  });
});
