import { useEffect, useRef, useState, type CSSProperties } from "react";
import { isAudioMuted, setAudioMuted, subscribeAudioMuted, unlockAudio } from "../../audio";
import type { ControllerProps } from "../registry";
import { isRegattaHostMessage, type RegattaAccess, type RegattaChannel, type RegattaPosture, type RegattaSharedCrew, type RegattaSharedState, type RegattaStation } from "./protocol";
import { createRegattaSound, type RegattaSound } from "./sound";
import { REGATTA_TIMING } from "./rules";
import { seatLabel } from "../../identity";
import "./controller.css";

type Choice = RegattaChannel | RegattaPosture;
const PHONE_ORIENTATION = "(orientation: landscape) and (max-height: 600px)";
const VOTE_INTERVAL_MS = 500;
const PROJECTOR_TIMEOUT_MS = 1_200;

export default function RegattaController({ you, send, last, connected }: ControllerProps) {
  const [access, setAccess] = useState<RegattaAccess | null>(null);
  const [shared, setShared] = useState<RegattaSharedState | null>(null);
  const [clock, setClock] = useState(() => performance.now());
  const [muted, setMuted] = useState(isAudioMuted);
  const [landscape, setLandscape] = useState(() => typeof matchMedia === "function" && matchMedia(PHONE_ORIENTATION).matches);
  const [pendingVote, setPendingVote] = useState<number | null>(null);
  const [pendingRows, setPendingRows] = useState<readonly [boolean, boolean]>([false, false]);
  const sequence = useRef(0);
  const sound = useRef<RegattaSound | null>(null);
  const latestAccess = useRef<RegattaAccess | null>(null);
  const latestShared = useRef<RegattaSharedState | null>(null);
  const receivedAt = useRef(0);
  const rowPending = useRef<[boolean, boolean]>([false, false]);
  const queuedVote = useRef<{ gate: string; roundId: string; choice: Choice } | null>(null);
  const voteTimer = useRef(0);
  const nextVoteAt = useRef(0);
  const canAct = useRef(false);
  const previousVote = useRef<number | null>(null);

  useEffect(() => subscribeAudioMuted(setMuted), []);
  useEffect(() => {
    sound.current = createRegattaSound("phone");
    const timer = window.setInterval(() => setClock(performance.now()), 100);
    const query = typeof matchMedia === "function" ? matchMedia(PHONE_ORIENTATION) : null;
    const update = () => setLandscape(Boolean(query?.matches));
    query?.addEventListener("change", update);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(voteTimer.current);
      query?.removeEventListener("change", update);
      sound.current?.destroy();
      sound.current = null;
    };
  }, []);

  useEffect(() => {
    if (!isRegattaHostMessage(last)) return;
    if (last.t === "regatta:access") {
      if (last.playerId !== you.id) return;
      const restarted = latestAccess.current?.roundId !== last.roundId;
      sequence.current = restarted ? last.rev : Math.max(sequence.current, last.rev);
      if (restarted) {
        latestShared.current = null;
        setShared(null);
      }
      latestAccess.current = last;
      setAccess(last);
      return;
    }
    if (last.r !== latestAccess.current?.roundId) return;
    receivedAt.current = performance.now();
    latestShared.current = last;
    setClock(receivedAt.current);
    setShared(last);
  }, [last, you.id]);

  useEffect(() => {
    if (connected) send({ t: "regatta:sync", seq: ++sequence.current });
  }, [connected, send]);

  const station = access?.stationCycle[shared?.h ?? 0] ?? "helm";
  const feedback = shared?.f.find(([seat]) => seat === access?.seat);
  const ownVote = feedback?.[1] ?? null;
  const locked = feedback?.[2] === 1;
  const elapsed = gateElapsed(shared, receivedAt.current, clock);
  const beat = activeBeat(elapsed);
  const beatResults: readonly [number, number] = [feedback?.[3] ?? 0, feedback?.[4] ?? 0];
  const rowResult = beat === null ? 0 : beatResults[beat];
  const sharedRound = shared?.r;
  const gate = shared?.id;
  const live = Boolean(shared && clock - receivedAt.current < PROJECTOR_TIMEOUT_MS);
  const actingPhase = shared?.p === "heat" || (shared?.p === "runway" && Boolean(gate));
  const gateReady = Boolean(access && sharedRound === access.roundId && gate && actingPhase && shared.o >= access.participatesFromGate);
  const controlsOpen = connected && live && gateReady && !landscape;
  canAct.current = controlsOpen;

  useEffect(() => {
    rowPending.current = [false, false];
    setPendingRows([false, false]);
    previousVote.current = null;
    setPendingVote(null);
  }, [gate, sharedRound]);

  useEffect(() => {
    if (!controlsOpen) setPendingVote(null);
    return () => {
      window.clearTimeout(voteTimer.current);
      voteTimer.current = 0;
      queuedVote.current = null;
    };
  }, [gate, sharedRound, controlsOpen]);

  useEffect(() => {
    if (!feedback || !controlsOpen) return;
    if (ownVote !== previousVote.current && ownVote !== null) sound.current?.play("vote");
    previousVote.current = ownVote;
    if (locked || ownVote === pendingVote) setPendingVote(null);
    const accepted = [feedback[3], feedback[4]] as const;
    let changed = false;
    accepted.forEach((result, index) => {
      if (!result || !rowPending.current[index]) return;
      rowPending.current[index] = false;
      changed = true;
      sound.current?.play(result === 1 ? "hit" : "miss");
      gentleHaptic(result === 1 ? 18 : [10, 30, 10]);
    });
    if (changed) setPendingRows([...rowPending.current]);
  }, [feedback, controlsOpen, locked, ownVote, pendingVote]);

  const flushVote = () => {
    voteTimer.current = 0;
    const choice = queuedVote.current;
    queuedVote.current = null;
    const frame = latestShared.current;
    const now = performance.now();
    if (!choice || !frame || !canAct.current || frame.r !== choice.roundId || frame.id !== choice.gate) return;
    if (gateElapsed(frame, receivedAt.current, now) >= REGATTA_TIMING.chooseMs) return;
    nextVoteAt.current = now + VOTE_INTERVAL_MS;
    send({ t: "regatta:vote", roundId: frame.r, heat: frame.h, gate: frame.g, seq: ++sequence.current, choice: choice.choice });
  };

  const vote = (choice: Choice) => {
    if (!shared || !gate || !controlsOpen || locked || elapsed >= REGATTA_TIMING.chooseMs) return;
    unlockAudio();
    gentleHaptic(10);
    setPendingVote(voteOrdinal(choice));
    queuedVote.current = { gate, roundId: shared.r, choice };
    if (voteTimer.current) return;
    const delay = nextVoteAt.current - performance.now();
    if (delay <= 0) flushVote();
    else voteTimer.current = window.setTimeout(flushVote, delay);
  };

  const row = () => {
    if (!shared || !controlsOpen) return;
    const cycle = activeBeat(gateElapsed(shared, receivedAt.current, performance.now()));
    if (cycle === null || beatResults[cycle] || rowPending.current[cycle]) return;
    unlockAudio();
    gentleHaptic(10);
    rowPending.current[cycle] = true;
    setPendingRows([...rowPending.current]);
    send({ t: "regatta:row", roundId: shared.r, heat: shared.h, gate: shared.g, cycle, seq: ++sequence.current });
  };

  if (!access || !shared || shared.r !== access.roundId) return (
    <main className="regatta-phone regatta-loading" role="status">
      <strong>{connected ? "Finding your crew…" : "Reconnecting…"}</strong>
      <span>Keep this screen open.</span>
    </main>
  );
  const crew = access.crew;
  const crewResult = shared.c.find(([id]) => id === crew.crewId);
  const state = phaseCopy(shared, station, connected, live, gateReady, elapsed, crew.name, crewResult);
  const shownChoice = locked ? ownVote : pendingVote ?? ownVote;
  const inactive = !connected || !live || !actingPhase || !gateReady;
  const content = landscape
    ? <section className="regatta-look-up"><h1>Turn your phone upright</h1><p>Keep one thumb on your control and watch the projector.</p></section>
    : inactive
      ? <LookUp crew={crew} shared={shared} station={station} copy={state} />
      : station === "helm"
        ? <Helm choice={shownChoice} locked={locked} pending={pendingVote !== null} disabled={locked || elapsed >= REGATTA_TIMING.chooseMs} onVote={vote} />
        : station === "trim"
          ? <Trim choice={shownChoice} locked={locked} pending={pendingVote !== null} disabled={locked || elapsed >= REGATTA_TIMING.chooseMs} onVote={vote} />
          : <Row elapsed={elapsed} results={beatResults} cycle={beat} pending={beat === null ? false : pendingRows[beat]} disabled={beat === null || rowResult !== 0 || pendingRows[beat]} onRow={row} />;

  return (
    <main className={`regatta-phone role-${station}${inactive || landscape ? " is-looking-up" : ""}`} style={{ "--crew": crew.color } as CSSProperties}>
      <header className="regatta-header">
        <CrewMark icon={crew.icon} />
        <div><span>{crew.name.toUpperCase()} · SEAT {seatLabel(access.seat)}</span><strong>{station.toUpperCase()}</strong></div>
        <button className="regatta-sound" type="button" aria-label={muted ? "Turn sound on" : "Mute sound"} onClick={() => { unlockAudio(); setAudioMuted(!muted); }}>{muted ? "♩" : "♪"}</button>
      </header>
      {!inactive && !landscape && <section className="regatta-status" aria-live="polite">
        <strong>{state.title}</strong><span>{state.detail}</span>
        {controlsOpen && feedback?.[5] === 1 && <em>★ Your vote breaks a tie this gate</em>}
      </section>}
      {content}
      <footer><span>{gate === "practice" ? "PRACTICE" : gate ? `HEAT ${shared.h + 1} · GATE ${shared.g + 1}` : "REGATTA"}</span><b>{station === "row" ? "" : locked ? "LOCKED" : pendingVote !== null ? "PENDING" : ownVote !== null ? "CONFIRMED" : ""}</b></footer>
    </main>
  );
}

function Helm({ choice, locked, pending, disabled, onVote }: { choice: number | null; locked: boolean; pending: boolean; disabled: boolean; onVote: (choice: RegattaChannel) => void }) {
  const options: readonly [RegattaChannel, string, string][] = [["left", "←", "LEFT"], ["middle", "↑", "MIDDLE"], ["right", "→", "RIGHT"]];
  return <section className="regatta-control regatta-helm" aria-label="Choose a channel">{options.map(([value, arrow, label], index) => <button key={value} type="button" className={choice === index ? "is-picked" : ""} disabled={disabled} aria-pressed={choice === index} onClick={() => onVote(value)}><i aria-hidden="true">{arrow}</i><strong>{label}</strong><small>{locked ? "LOCKED" : choice === index ? pending ? "PENDING" : "CONFIRMED" : "CHANNEL"}</small></button>)}</section>;
}

function Trim({ choice, locked, pending, disabled, onVote }: { choice: number | null; locked: boolean; pending: boolean; disabled: boolean; onVote: (choice: RegattaPosture) => void }) {
  return <section className="regatta-control regatta-trim" aria-label="Choose sail posture">
    <button type="button" className={choice === 1 ? "is-picked push" : "push"} disabled={disabled} aria-pressed={choice === 1} onClick={() => onVote("push")}><SailMark posture="push" /><strong>PUSH</strong><small>{locked ? "LOCKED" : choice === 1 ? pending ? "PENDING" : "CONFIRMED" : "FAST · RISKY"}</small></button>
    <button type="button" className={choice === 0 ? "is-picked brace" : "brace"} disabled={disabled} aria-pressed={choice === 0} onClick={() => onVote("brace")}><SailMark posture="brace" /><strong>BRACE</strong><small>{locked ? "LOCKED" : choice === 0 ? pending ? "PENDING" : "CONFIRMED" : "SAFE · STEADY"}</small></button>
  </section>;
}

function Row({ elapsed, results, cycle, pending, disabled, onRow }: { elapsed: number; results: readonly [number, number]; cycle: 0 | 1 | null; pending: boolean; disabled: boolean; onRow: () => void }) {
  const result = cycle === null ? 0 : results[cycle];
  const beatOne = beatClass(elapsed, REGATTA_TIMING.beatCentersMs[0], results[0], cycle === 0);
  const beatTwo = beatClass(elapsed, REGATTA_TIMING.beatCentersMs[1], results[1], cycle === 1);
  const label = rowStatus(elapsed, cycle, result, pending);
  return (
    <section className="regatta-row-control">
      <div className="regatta-beat-rail" aria-label="Two shared rowing beats">
        <div className="regatta-rail-track" aria-hidden="true">
          {REGATTA_TIMING.beatCentersMs.map((center) => <span key={center} className="regatta-beat-window" style={{ left: `${(center - REGATTA_TIMING.hitWindowMs) / REGATTA_TIMING.gateMs * 100}%`, width: `${REGATTA_TIMING.hitWindowMs * 2 / REGATTA_TIMING.gateMs * 100}%` }} />)}
          <i className={beatOne} style={{ left: `${REGATTA_TIMING.beatCentersMs[0] / REGATTA_TIMING.gateMs * 100}%` }}>{results[0] === 1 ? "✓" : results[0] === 2 ? "×" : "1"}</i>
          <i className={beatTwo} style={{ left: `${REGATTA_TIMING.beatCentersMs[1] / REGATTA_TIMING.gateMs * 100}%` }}>{results[1] === 1 ? "✓" : results[1] === 2 ? "×" : "2"}</i>
          <span className="regatta-rail-pointer" style={{ left: `${Math.min(100, elapsed / REGATTA_TIMING.gateMs * 100)}%` }} />
        </div>
        <div className="regatta-rail-labels"><span>GATE START</span><span>BEATS 1 &amp; 2</span><span>SURGE</span></div>
        <span className="regatta-sr-only">{beatLabel(1, results[0])}, {beatLabel(2, results[1])}</span>
      </div>
      <button type="button" className={result === 1 ? "is-hit" : result === 2 ? "is-miss" : label === "STRIKE NOW" ? "is-strike" : ""} disabled={disabled} onClick={onRow}>
        <svg className="regatta-oars" viewBox="0 0 160 70" aria-hidden="true"><path d="M30 12 130 58M130 12 30 58"/><path d="m20 6 22 7-8 16-16-15zm120 0-22 7 8 16 16-15z"/></svg><span>{label}</span><strong>ROW</strong><small>{cycle === null ? "WATCH THE BOARD" : "ONE TAP THIS BEAT"}</small>
      </button>
    </section>
  );
}

function rowStatus(elapsed: number, cycle: 0 | 1 | null, result: number, pending: boolean) {
  if (result === 1) return "HIT!";
  if (result === 2) return "MISS";
  if (pending) return "PENDING";
  if (cycle === null) return elapsed < REGATTA_TIMING.chooseMs ? "WAIT FOR LOCK" : "SURGE!";
  const center = REGATTA_TIMING.beatCentersMs[cycle];
  if (Math.abs(elapsed - center) <= REGATTA_TIMING.hitWindowMs) return "STRIKE NOW";
  return elapsed < center ? "WAIT FOR THE BUOY" : "BEAT CLOSED";
}

function beatLabel(number: number, result: number) {
  return `Beat ${number}${result === 1 ? " hit" : result === 2 ? " missed" : ""}`;
}

function LookUp({ crew, shared, station, copy }: { crew: NonNullable<RegattaAccess["crew"]>; shared: RegattaSharedState; station: RegattaStation; copy: { title: string; detail: string } }) {
  return <section className="regatta-look-up"><CrewMark icon={crew.icon} /><span>LOOK UP</span><h1>{copy.title}</h1><p>{copy.detail}</p>{(shared.p === "runway" || shared.p === "rotation") && <div className="regatta-example"><b>{station === "helm" ? "←  ↑  →" : station === "row" ? "● · ●" : "PUSH / BRACE"}</b></div>}</section>;
}

function CrewMark({ icon }: { icon: "anchor" | "sun" | "gull" | "kite" }) {
  return <span className={`regatta-mark mark-${icon}`} aria-hidden="true"><svg viewBox="0 0 48 48">
    {icon === "anchor" && <><circle cx="24" cy="10" r="4"/><path d="M24 14v24M16 20h16M10 29c1 7 6 10 14 10s13-3 14-10M7 31l3-4 4 3M34 30l4-3 3 4"/></>}
    {icon === "sun" && <><circle cx="24" cy="24" r="8"/><path d="M24 4v6M24 38v6M4 24h6M38 24h6M10 10l4 4M34 34l4 4M38 10l-4 4M14 34l-4 4"/></>}
    {icon === "gull" && <><path d="M5 21c8-6 14-4 19 3 5-7 11-9 19-3-7-1-13 2-19 9-6-7-12-10-19-9Z"/><path d="M10 35c5-3 9-3 14 0 5-3 9-3 14 0"/></>}
    {icon === "kite" && <><path d="m24 5 14 17-14 13-14-13L24 5Zm0 0v30M10 22h28M24 35c-2 4 2 5-1 9M20 40l6 2"/></>}
  </svg></span>;
}

function SailMark({ posture }: { posture: "push" | "brace" }) {
  return <svg className="regatta-phone-sail" viewBox="0 0 80 68" aria-hidden="true"><path d="M18 59h48M35 57V8"/><path className="sail-cloth" d={posture === "push" ? "M39 10 65 47 39 47Z" : "M31 12 12 46 31 46Z"}/><path d="M16 59c4 6 9 7 24 7s20-1 24-7"/></svg>;
}
function gateElapsed(shared: RegattaSharedState | null, received: number, now: number) {
  return shared?.id ? Math.min(REGATTA_TIMING.gateMs, shared.ge + Math.max(0, now - received)) : 0;
}

function activeBeat(elapsed: number): 0 | 1 | null {
  const [[first, second], [, surge]] = REGATTA_TIMING.attemptCyclesMs;
  if (elapsed >= first && elapsed < second) return 0;
  if (elapsed >= second && elapsed < surge) return 1;
  return null;
}

function voteOrdinal(choice: Choice) {
  if (choice === "left" || choice === "brace") return 0;
  return choice === "right" ? 2 : 1;
}

function beatClass(elapsed: number, center: number, result: number, current: boolean) {
  const windowOpen = Math.abs(elapsed - center) <= REGATTA_TIMING.hitWindowMs;
  return `beat${current ? " is-current" : ""}${result === 1 ? " is-hit" : result === 2 ? " is-miss" : ""}${windowOpen ? " is-window" : ""}`;
}

function phaseCopy(shared: RegattaSharedState, station: RegattaStation, connected: boolean, live: boolean, gateReady: boolean, elapsed: number, crew: string, result?: RegattaSharedCrew) {
  if (!connected) return { title: "RECONNECTING", detail: "We’ll sync you for the next gate." };
  if (!live) return { title: "WAITING FOR PROJECTOR", detail: "Controls will return when the race resumes." };
  if (shared.p === "runway" && !shared.id) return shared.ms <= 3000
    ? { title: "HANDS READY", detail: "Watch the projector for GO." }
    : { title: "FIND YOUR CREW", detail: example(station) };
  if (shared.p === "rotation") return { title: "NEW STATION", detail: example(station) };
  if (shared.p === "reveal") return { title: "FINAL HEAT RESULT", detail: "Watch the crew flags on the board." };
  if (shared.p === "finished" && result?.[5]) return {
    title: `${crew.toUpperCase()} · PLACE ${result[5]}`, detail: `${result[4]} regatta points`,
  };
  if (!gateReady) return { title: "JOINING NEXT GATE", detail: "Watch this one finish, then you’re back in." };
  if (elapsed < REGATTA_TIMING.chooseMs) return {
    title: station === "row" ? "WATCH THE BUOYS" : "MAKE YOUR CALL", detail: example(station),
  };
  if (elapsed < REGATTA_TIMING.surgeMs) return station === "row"
    ? { title: "ROW THE BUOYS", detail: "Tap once in each beat window." }
    : { title: "CHOICES LOCKED", detail: "Cheer for your rowers." };
  return { title: "SURGE!", detail: "Watch your boat move on the board." };
}

function example(station: RegattaStation) { return station === "helm" ? "Choose LEFT, MIDDLE, or RIGHT." : station === "row" ? "Tap ROW on each big beat." : "PUSH for speed or BRACE for safety."; }
function gentleHaptic(pattern: number | number[]) { try { navigator.vibrate?.(pattern); } catch { /* Optional on every phone. */ } }
