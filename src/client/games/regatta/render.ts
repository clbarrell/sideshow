import { seatLabel } from "../../identity";
import type { RegattaGateLane, RegattaGateView, RegattaCrewView, RegattaRoute, RegattaView } from "./protocol";
import { REGATTA_STATIONS, REGATTA_TIMING } from "./rules";
import { arrow, boat, CREAM, CREW_ART, DEEP_RIVER, dot, flag, GOLD, INK, IVORY, paintPath, routeIcon, stationIcon } from "./race-art";

const W = 1920;
const H = 1080;
const LANE_Y = 360;
const LANE_HEIGHT = 147;
const COURSE_START = 425;
const COURSE_WIDTH = 1005;
const COURSE_STEP = COURSE_WIDTH / 6;
const MOTION = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
const ROUTES = {
  safe: { ink: "#215D46", paper: "#E0E8C7", line: "#769775" },
  rapids: { ink: "#924122", paper: "#F7D4A2", line: "#CE8464" },
  reef: { ink: "#4A4F5C", paper: "#E6DED0", line: "#9B8A80" },
} satisfies Record<RegattaRoute, { ink: string; paper: string; line: string }>;
const STATION_ACTION = { helm: "Choose a channel", row: "Tap once on each buoy", trim: "Choose PUSH or BRACE" };
const MAX_BACKDROP_SCALE = 2;
const raceBackdrops = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D | null>();

export function renderRegatta(c: CanvasRenderingContext2D, width: number, height: number, view: RegattaView) {
  const scale = Math.min(width / W, height / H);
  const x = (width - W * scale) / 2;
  const y = (height - H * scale) / 2;
  const racing = view.gate !== null && (view.phase === "runway" || view.phase === "heat");
  c.save();
  if (x > 0 || y > 0) paper(c, 0, 0, width, height, DEEP_RIVER);
  const paintedBackdrop = racing && drawCachedBackdrop(c, x, y, scale);
  c.translate(x, y);
  c.scale(scale, scale);
  if (!paintedBackdrop) drawBackdrop(c, racing);
  if ((view.phase === "runway" && !view.gate) || view.phase === "rotation") drawRoster(c, view);
  else if (view.phase === "finished") drawFinish(c, view);
  else if (view.phase === "reveal") drawReveal(c, view);
  else drawRace(c, view);
  c.restore();
}

function drawBackdrop(c: CanvasRenderingContext2D, racing: boolean) {
  paper(c, 0, 0, W, H, DEEP_RIVER);
  board(c);
  if (racing) {
    drawRiver(c);
    drawDistanceRule(c);
  }
}

function drawCachedBackdrop(c: CanvasRenderingContext2D, x: number, y: number, scale: number) {
  const target = c.canvas;
  if (!target?.ownerDocument || typeof c.drawImage !== "function" || scale <= 0) return false;
  let layer = raceBackdrops.get(target);
  if (layer === undefined) {
    const surface = target.ownerDocument.createElement("canvas");
    try {
      layer = surface.getContext("2d", { alpha: false });
    } catch {
      layer = null;
    }
    raceBackdrops.set(target, layer);
  }
  if (!layer) return false;

  const pixelScale = Math.min(scale, MAX_BACKDROP_SCALE);
  const width = Math.max(1, Math.round(W * pixelScale));
  const height = Math.max(1, Math.round(H * pixelScale));
  if (layer.canvas.width !== width || layer.canvas.height !== height) {
    layer.canvas.width = width;
    layer.canvas.height = height;
    layer.setTransform(width / W, 0, 0, height / H, 0, 0);
    drawBackdrop(layer, true);
  }
  c.drawImage(layer.canvas, x, y, W * scale, H * scale);
  return true;
}

export function releaseRegattaBackdrop(canvas: HTMLCanvasElement) {
  const layer = raceBackdrops.get(canvas);
  if (layer) {
    layer.canvas.width = 0;
    layer.canvas.height = 0;
  }
  raceBackdrops.delete(canvas);
}

function board(c: CanvasRenderingContext2D) {
  paper(c, 24, 24, W - 48, H - 48, CREAM);
  const border = c.createLinearGradient(0, 24, 0, H - 24);
  border.addColorStop(0, "#FFDB9A");
  border.addColorStop(.33, "#F6E7C5");
  border.addColorStop(.67, "#F6E7C5");
  border.addColorStop(1, "#EAC795");
  c.fillStyle = border;
  c.fillRect(35, 35, W - 70, H - 70);
  c.strokeStyle = INK;
  c.lineWidth = 2;
  c.strokeRect(35, 35, W - 70, H - 70);
  c.strokeStyle = "#AF794C";
  c.strokeRect(44, 44, W - 88, H - 88);
  for (const x of [55, W - 55]) {
    for (const y of [55, H - 55]) {
      dot(c, x, y, 4, "#AF794C");
      dot(c, x - 1, y - 1, 1, IVORY);
    }
  }
}

function drawRace(c: CanvasRenderingContext2D, view: RegattaView) {
  wordmark(c, "Regatta", 69, 80, 43, INK, "left");
  line(c, 264, 66, 264, 94, "#B88B57", 2);
  const gate = view.gate;
  if (!gate) return;
  if (gate.scored) {
    label(c, `HEAT ${view.heatIndex + 1} / ${view.heatCount}`, 287, 80, 24, INK, "left");
    label(c, `GATE ${gate.gateIndex + 1} / ${REGATTA_TIMING.gatesPerHeat}`, 475, 80, 24, INK, "left");
    if (view.heatIndex === view.heatCount - 1) label(c, "DOUBLE HEAT POINTS", 845, 80, 20, "#624B35", "left");
  } else {
    label(c, "PRACTICE GATE · NO POINTS", 287, 80, 24, INK, "left", 336);
  }
  label(c, gate.water === "open" ? "OPEN WATER" : "NARROW WATER", 650, 80, 20, "#624B35", "left");
  drawGateDeck(c, gate);
  view.crews.forEach((crew, index) => drawRiverLane(c, crew, LANE_Y + index * LANE_HEIGHT, gate));
}

function drawGateDeck(c: CanvasRenderingContext2D, gate: RegattaGateView) {
  const elapsed = Math.max(0, Math.min(gate.durationMs, gate.elapsedMs));
  const choosing = elapsed < gate.chooseEndsMs;
  const surging = elapsed >= gate.surgeStartsMs;
  const hitWindow = REGATTA_TIMING.hitWindowMs;
  const activeBeat = gate.beatCentersMs.findIndex((beat) => Math.abs(elapsed - beat) <= hitWindow);
  const go = gate.scored && gate.gateIndex === 0 && elapsed < 650;
  const call = go ? "GO!" : choosing ? "MAKE THE CALL" : surging ? "SURGE!" : activeBeat >= 0 ? "ROW NOW!" : "ROW THE BUOYS";
  const instruction = choosing ? "Helm + Trim, make your choice" : surging ? "Distance gained at this gate" : "Choices locked · one tap per buoy";

  roundBox(c, 68, 117, 422, 217, 8, DEEP_RIVER);
  label(c, call, 88, 154, go ? 47 : 35, activeBeat >= 0 || surging ? GOLD : IVORY, "left", 318);
  label(c, instruction, 88, 196, 20, "#D7E7D9", "left");
  const remaining = Math.ceil((gate.durationMs - elapsed) / 1000);
  const timerFill = choosing ? "#285C69" : "#113E53";
  dot(c, 443, 155, 27, timerFill, "#91BEB7", 2);
  label(c, String(remaining), 443, 155, 32, IVORY);

  const railX = 96;
  const railY = 267;
  const railWidth = 365;
  const at = (time: number) => railX + time / gate.durationMs * railWidth;
  line(c, railX, railY, railX + railWidth, railY, "#668D93", 5);
  line(c, railX, railY, at(elapsed), railY, choosing ? "#CCE1C9" : GOLD, 5);
  line(c, at(gate.chooseEndsMs), railY - 9, at(gate.chooseEndsMs), railY + 9, "#9EC1B9", 2);
  line(c, at(gate.surgeStartsMs), railY - 9, at(gate.surgeStartsMs), railY + 9, "#9EC1B9", 2);
  dot(c, at(elapsed), railY, 5, IVORY);
  gate.beatCentersMs.forEach((beat, index) => {
    const rx = at(beat);
    const passed = elapsed > beat + hitWindow;
    const active = index === activeBeat;
    c.save();
    c.translate(rx, railY);
    if (active && !MOTION?.matches) {
      const pulse = 34 + 5 * (1 - Math.abs(elapsed - beat) / hitWindow);
      dot(c, 0, 0, pulse, "rgba(255,216,121,.16)");
    }
    paintPath(c, "M-23 10Q-29 1 -21 -6L-10 -12L-7 -28H7L10 -12L21 -6Q29 1 23 10L12 18H-12Z", active ? GOLD : passed ? "#A4C6B8" : "#22566D", active ? IVORY : "#A4C6B8", active ? 3 : 2);
    label(c, String(index + 1), 0, -1, 24, active || passed ? INK : IVORY);
    c.restore();
  });
  label(c, "CHOOSE", (railX + at(gate.chooseEndsMs)) / 2, 311, 16, choosing ? IVORY : "#A4C6B8");
  label(c, "TWO ROW BEATS", (at(gate.chooseEndsMs) + at(gate.surgeStartsMs)) / 2, 311, 16, activeBeat >= 0 ? GOLD : IVORY);
  gate.lanes.forEach((lane, index) => drawGateCard(c, lane, 508 + index * 453, 117, choosing));
}

function drawGateCard(c: CanvasRenderingContext2D, lane: RegattaGateLane, x: number, y: number, choosing: boolean) {
  const colors = ROUTES[lane.route];
  const w = 438;
  roundBox(c, x, y, w, 217, 9, choosing ? IVORY : "#F1E1C1", INK, 2.5);
  c.save();
  c.beginPath();
  c.roundRect(x + 1, y + 1, w - 2, 95, [8, 8, 0, 0]);
  c.fillStyle = colors.paper;
  c.fill();
  c.clip();
  c.translate(x + w - 54, y + 42);
  c.scale(2.2, 2.2);
  c.globalAlpha = .36;
  if (lane.route === "reef") {
    paintPath(c, "M-31 44l-7 -19 17 -19 12 5 12 -19 15 12 9 28Z M-24 36L-8 16 3 23 18 8 26 15", colors.line, colors.ink, 1);
  } else {
    paintPath(c, "M-42 21Q-31 8 -17 19T15 20T48 19 M-54 33q16 -14 32 -3t32 0t36 0 M-52 44q16 -14 32 -3t32 0t36 0", null, colors.line, 2.4);
  }
  c.restore();
  line(c, x, y + 96, x + w, y + 96, colors.line, 2);
  arrow(c, x + 34, y + 26, lane.channel, .84, colors.ink);
  label(c, lane.channel.toUpperCase(), x + 54, y + 27, 22, colors.ink, "left");
  routeIcon(c, lane.route, x + 35, y + 65, .98, colors.ink);
  label(c, lane.route.toUpperCase(), x + 64, y + 65, 42, INK, "left");
  const columns = [
    { station: "BRACE", range: lane.brace },
    { station: "PUSH", range: lane.push },
  ];
  columns.forEach(({ station, range }, index) => {
    const cx = x + w * (.25 + .5 * index);
    label(c, station, cx, y + 121, 21, colors.ink);
    label(c, `${range[0]}–${range[1]}`, cx, y + 167, 48, INK);
  });
  line(c, x + w / 2, y + 108, x + w / 2, y + 195, colors.line, 1.5);
}

function drawRiver(c: CanvasRenderingContext2D) {
  paper(c, 68, LANE_Y - 8, 1784, 602, DEEP_RIVER);
  for (let index = 0; index < 4; index++) {
    const y = LANE_Y + LANE_HEIGHT * index;
    const gradient = c.createLinearGradient(0, y, 0, y + LANE_HEIGHT);
    gradient.addColorStop(0, index % 2 ? "#1B6F83" : "#216E86");
    gradient.addColorStop(.62, index % 2 ? "#267D88" : "#2D8495");
    gradient.addColorStop(1, index % 2 ? "#18576D" : "#215F77");
    c.fillStyle = gradient;
    c.fillRect(69, y, 1782, LANE_HEIGHT - 2);
    c.save();
    c.beginPath();
    c.rect(313, y, 1255, LANE_HEIGHT - 1);
    c.clip();
    for (let j = 0; j < 18; j++) {
      const x = 330 + 70 * j + (index % 2) * 30;
      const offset = (j * 29 + index * 13) % 35;
      c.save();
      c.translate(x, y + offset);
      c.scale(.66 + (j % 5) * .14, 1);
      paintPath(c, "M-20 1Q-6 -5 16 0 M-39 6h14 M-31 105q11 4 34 1 M12 106h16", null, "rgba(197,229,206,.36)", 1.8);
      c.restore();
    }
    for (let tick = 0; tick <= 6; tick++) {
      const x = COURSE_START + tick * COURSE_STEP;
      line(c, x, y + 32, x, y + 140, "rgba(222,240,217,.22)", tick === 0 || tick === 6 ? 2 : 1);
      line(c, x, y + LANE_HEIGHT - 17, x, y + LANE_HEIGHT - 4, "rgba(233,239,204,.57)", 2);
    }
    c.restore();
  }

  c.save();
  c.beginPath();
  c.rect(69, LANE_Y - 7, 360, 600);
  c.clip();
  c.translate(324, LANE_Y - 1);
  for (let index = 0; index < 5; index++) {
    paintPath(c, "M-14 0q21 -14 58 -7t46 1 M-16 -1q9 -16 3 -24m-1 12q0 -18 12 -22m-6 26q9 -16 17 -12", null, index % 2 ? "#BDC79E" : "#ABC7AB", 2.5);
    c.translate(0, LANE_HEIGHT);
  }
  c.restore();
  c.save();
  c.translate(COURSE_START, LANE_Y);
  for (let index = 0; index < 4; index++) {
    paintPath(c, "M0 4v28 M-7 36Q0 40 7 36", null, "#EEE0B3", 2.3);
    paintPath(c, "M1 6l20 5 -20 7Z", "#FFE0A2", DEEP_RIVER, 1.8);
    c.translate(0, LANE_HEIGHT);
  }
  c.restore();
}

function drawRiverLane(c: CanvasRenderingContext2D, crew: RegattaCrewView, y: number, gate: RegattaGateView) {
  const elapsed = gate.elapsedMs;
  const surging = elapsed >= gate.surgeStartsMs;
  const surge = surging ? Math.min(1, (elapsed - gate.surgeStartsMs) / 550) : 1;
  const ease = MOTION?.matches ? 1 : 1 - (1 - surge) ** 3;
  const distance = surging && !gate.scored ? crew.lastDelta * ease : crew.distance - (1 - ease) * crew.lastDelta;
  const boatX = COURSE_START + Math.max(0, Math.min(96, distance)) / 96 * COURSE_WIDTH;
  drawCrewPlate(c, crew, y);
  const stumble = surging && (crew.route === "reef" || (crew.route === "rapids" && crew.posture === "push" && crew.rowHits * 2 < crew.rowDenominator));
  const [firstBeat, secondBeat] = gate.beatCentersMs;
  const nearestBeatDistance = Math.min(Math.abs(firstBeat - elapsed), Math.abs(secondBeat - elapsed));
  const caughtBeat = crew.contributions.some((person) => person.station === "row" && person.beats?.some((beat, index) =>
    beat === "hit" && Math.abs(gate.beatCentersMs[index] - elapsed) <= REGATTA_TIMING.hitWindowMs));
  boat(c, crew, boatX, y + 92, 1.12, {
    lift: MOTION?.matches ? 0 : Math.sin(elapsed / 240 + crew.station) * 2.5 - (!stumble && surging ? Math.sin(surge * Math.PI) * 9 : 0),
    roll: MOTION?.matches ? 0 : (stumble ? Math.sin(surge * 10) * (1 - surge) * .32 : Math.sin(elapsed / 350 + crew.station) * .025),
    stroke: MOTION?.matches || !caughtBeat ? 0 : Math.max(0, 1 - nearestBeatDistance / REGATTA_TIMING.hitWindowMs),
    sail: MOTION?.matches ? 0 : (crew.posture === "push" ? .16 : -.08) + (crew.channel === "left" ? -.12 : crew.channel === "right" ? .12 : 0),
    burst: MOTION?.matches || !surging ? 0 : (1 - surge),
    stumble,
  });
  const rankX = boatX < 1390 ? boatX + 115 : boatX - 120;
  if (crew.rank !== null) {
    const change = surging && crew.previousRank !== null ? crew.previousRank - crew.rank : 0;
    roundBox(c, rankX - 32, y + 64, change ? 82 : 64, 38, 4, change > 0 ? GOLD : IVORY, DEEP_RIVER, 2);
    label(c, `#${crew.rank}`, rankX - (change ? 8 : 0), y + 83, 25, INK);
    if (change) arrow(c, rankX + 29, y + 83, change > 0 ? "middle" : "down", .8, INK);
  }
  if (surging) {
    const dx = boatX < 1260 ? boatX + 170 : boatX - 195;
    const textX = boatX < 1260 ? dx : dx - 122;
    roundBox(c, textX, y + 24, 122, 49, 7, stumble ? "#F5D6BB" : GOLD, DEEP_RIVER, 2);
    label(c, `+${crew.lastDelta.toFixed(1)}`, textX + 61, y + 49, 33, INK);
  }
  drawContributions(c, crew, y, surging);
}

function drawCrewPlate(c: CanvasRenderingContext2D, crew: RegattaCrewView, y: number) {
  const art = CREW_ART[crew.icon];
  const channel = ROUTES[crew.route];
  c.save();
  c.translate(80, y + 7);
  paintPath(c, "M0 0H227L244 22V118L227 134H0Z", art.paper, DEEP_RIVER, 3);
  line(c, 14, 63, 220, 63, art.dark, 1);
  flag(c, crew, 49, 32, .78);
  wordmark(c, crew.name, 89, 32, 38, INK, "left");
  arrow(c, 28, 91, crew.channel, .8, INK);
  routeIcon(c, crew.route, 56, 91, .57, channel.ink);
  label(c, `${crew.route.toUpperCase()} · ${crew.posture.toUpperCase()}`, 77, 91, 22, INK, "left", 149);
  if (crew.disagreement.helm || crew.disagreement.trim) {
    const split = crew.disagreement.helm && crew.disagreement.trim ? "HELM + TRIM SPLIT" : crew.disagreement.helm ? "HELM SPLIT" : "TRIM SPLIT";
    label(c, split, 18, 116, 16, art.dark, "left");
  }
  c.restore();
}

function drawContributions(c: CanvasRenderingContext2D, crew: RegattaCrewView, y: number, surging: boolean) {
  roundBox(c, 1556, y + 7, 283, 134, 5, DEEP_RIVER, "#66989B", 1.5);
  label(c, `${crew.points} PTS`, 1571, y + 28, 22, IVORY, "left");
  if (surging) label(c, `${crew.rowHits}/${crew.rowDenominator} STROKES`, 1824, y + 28, 20, GOLD, "right");
  line(c, 1571, y + 45, 1824, y + 45, "#5C8B96", 1);
  REGATTA_STATIONS.forEach((station, index) => {
    const x = 1609 + index * 88;
    const split = station !== "row" && crew.disagreement[station];
    label(c, station.toUpperCase(), x, y + 62, 17, split ? GOLD : "#CCE4D7");
    const members = crew.contributions.filter((person) => person.station === station);
    members.forEach((person, seat) => {
      const px = x + (members.length === 1 ? 0 : seat === 0 ? -20 : 20);
      const priority = person.playerId === crew.tieBreak.helmPlayerId || person.playerId === crew.tieBreak.trimPlayerId;
      const confirmed = person.state === "confirmed" || person.state === "locked" || person.state === "hit";
      const missing = person.state === "miss" || person.state === "absent";
      dot(c, px, y + 94, 15.5, missing ? "#36525E" : confirmed ? "#B8E4C3" : IVORY, priority ? GOLD : "#9DBFBC", priority ? 3 : 1);
      label(c, seatLabel(person.seat), px, y + 94, 18, missing ? IVORY : INK);
      if (priority) {
        c.save();
        c.translate(px, y + 119);
        paintPath(c, "M0 -7l2 4 5 1 -3 3 1 5 -5 -2 -5 2 1 -5 -3 -3 5 -1Z", GOLD);
        c.restore();
      }
      person.beats?.forEach((beat, beatIndex) => {
        const cx = px - 6 + beatIndex * 12;
        if (beat === "hit") dot(c, cx, y + 119, 4, "#B8E4C3");
        else if (beat === "miss") {
          line(c, cx - 3, y + 116, cx + 3, y + 122, "#F0AB9D", 1.5);
          line(c, cx + 3, y + 116, cx - 3, y + 122, "#F0AB9D", 1.5);
        } else {
          dot(c, cx, y + 119, 3, "transparent", "#AAC4C1", 1.5);
        }
      });
    });
  });
}

function drawDistanceRule(c: CanvasRenderingContext2D) {
  label(c, "HEAT DISTANCE", 69, 982, 17, INK, "left");
  line(c, COURSE_START, 977, COURSE_START + COURSE_WIDTH, 977, "#AE8763", 2);
  for (let i = 0; i <= 6; i++) {
    const x = COURSE_START + i * COURSE_STEP;
    line(c, x, 969, x, 985, "#AE8763", 2);
    label(c, String(i * 16), x, 1007, 22, INK);
  }
  label(c, "START", COURSE_START - 65, 1007, 17, INK, "right");
}

function drawRoster(c: CanvasRenderingContext2D, view: RegattaView) {
  const rotation = view.phase === "rotation";
  const countingDown = view.countdownMs <= REGATTA_TIMING.countdownMs;
  const winners = rotation ? heatWinners(view) : [];
  const title = countingDown ? "Hands ready." : rotation ? "Change stations." : "Find your crew.";
  const caption = rotation ? `Heat ${view.heatIndex + 1} · ${winners.map((crew) => crew.name).join(" + ")} ${winners.length > 1 ? "tied for first" : "wins"}`
    : "Match your seat and station to the pennant on your phone.";
  posterTitle(c, title, caption);
  const seconds = Math.max(0, Math.ceil((rotation || countingDown ? view.countdownMs : REGATTA_TIMING.groupingMs - view.nowMs) / 1000));
  roundBox(c, 1418, 104, 425, 91, 7, countingDown ? INK : "#F7DFAC", INK, 2.5);
  label(c, rotation ? "NEXT HEAT" : countingDown ? "RACE STARTS" : "PRACTICE IN", 1444, 149, 28, countingDown ? IVORY : INK, "left");
  label(c, String(seconds), 1814, 148, countingDown ? 68 : 54, countingDown ? GOLD : INK, "right");

  view.crews.forEach((crew, index) => {
    const x = 68 + (index % 2) * 905;
    const y = 232 + Math.floor(index / 2) * 312;
    const art = CREW_ART[crew.icon];
    const result = rotation ? view.reveal?.find((entry) => entry.crewId === crew.crewId) : null;
    roundBox(c, x + 3, y + 6, 879, 285, 9, "#D2AC77");
    roundBox(c, x, y, 879, 285, 9, IVORY, INK, 2);
    c.save();
    c.beginPath();
    c.roundRect(x + 1, y + 1, 877, 114, [8, 8, 0, 0]);
    c.fillStyle = art.paper;
    c.fill();
    c.clip();
    line(c, x + 629, y + 94, x + 864, y + 94, art.dark, 1);
    line(c, x + 656, y + 98, x + 852, y + 98, art.dark, 1);
    boat(c, crew, x + 764, y + 74, .83);
    c.restore();
    flag(c, crew, x + 56, y + 55, 1.18);
    wordmark(c, crew.name, x + 110, y + 50, 53, INK, "left");
    wordmark(c, art.name, x + 113, y + 87, 24, art.dark, "left");
    if (result) {
      label(c, `#${result.rank} · +${result.pointsAwarded} HEAT PTS`, x + 611, y + 46, 25, INK, "right");
      label(c, `${result.totalPoints} PTS TOTAL`, x + 611, y + 82, 20, art.dark, "right");
    }
    line(c, x, y + 115, x + 879, y + 115, INK, 2);
    REGATTA_STATIONS.forEach((station, stationIndex) => {
      const sx = x + 20 + stationIndex * 291;
      const members = crew.members.filter((member) => member.station === station);
      if (stationIndex > 0) line(c, sx - 14, y + 128, sx - 14, y + 271, "#CCB589", 1.5);
      stationIcon(c, station, sx + 18, y + 147, .7, art.dark);
      label(c, station.toUpperCase(), sx + 43, y + 148, 23, art.dark, "left");
      members.forEach((member, memberIndex) => {
        const my = y + 192 + memberIndex * 49;
        roundBox(c, sx + 2, my - 20, 48, 38, 5, member.connected ? art.paper : "#DDCEC1", art.dark, 1.5);
        label(c, seatLabel(member.seat), sx + 26, my, 23, INK);
        label(c, member.name, sx + 59, my, 26, member.connected ? INK : "#685342", "left", 202);
      });
    });
  });

  roundBox(c, 68, 862, 1780, 147, 9, DEEP_RIVER);
  REGATTA_STATIONS.forEach((station, index) => {
    const x = 95 + index * 589;
    if (index !== 0) line(c, x - 13, 885, x - 13, 986, "#65969B", 2);
    dot(c, x + 46, 935, 41, "#215365", "#75A09C", 2);
    stationIcon(c, station, x + 46, 935, 1.45, GOLD);
    label(c, station.toUpperCase(), x + 109, 914, 24, GOLD, "left");
    label(c, STATION_ACTION[station], x + 109, 955, 30, IVORY, "left", 441);
  });
}

function posterTitle(c: CanvasRenderingContext2D, title: string, caption: string) {
  wordmark(c, "Regatta", 72, 80, 39, INK, "left");
  line(c, 255, 81, 1401, 81, "#AF794C", 2);
  wordmark(c, title, 69, 145, 67, INK, "left");
  label(c, caption, 73, 199, 25, INK, "left", 1310);
}

function drawReveal(c: CanvasRenderingContext2D, view: RegattaView) {
  const winners = heatWinners(view);
  const tied = winners.length > 1;
  const winnerName = winners.map((crew) => crew.name).join(" + ");
  posterTitle(c, tied ? "Final heat tie." : "Final heat winner.", winnerName);
  drawAwards(c, winners, winners.length >= 3 ? 475 : 388, winners.length >= 3 ? 1.21 : tied ? 1.55 : 2.2);
  const top = view.reveal?.find((entry) => entry.rank === 1);
  if (top) label(c, `${top.distance.toFixed(1)} HEAT DISTANCE   ·   +${top.pointsAwarded} REGATTA POINTS`, 960, 842, 40, INK);
  label(c, "OVERALL RESULTS NEXT", 960, 915, 24, INK);
}

function drawFinish(c: CanvasRenderingContext2D, view: RegattaView) {
  const sorted = [...view.crews].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  const winners = sorted.filter((crew) => crew.rank === 1);
  posterTitle(c, "Regatta results.", winners.length > 1 ? `${winners.map((crew) => crew.name).join(" + ")} tie for the regatta` : `${winners[0]?.name ?? ""} wins the regatta`);
  drawAwards(c, winners, 248, winners.length > 1 ? 1 : 1.22);
  sorted.forEach((crew, index) => {
    const art = CREW_ART[crew.icon];
    const x = 235;
    const y = 528 + index * 114;
    roundBox(c, x, y, 1450, 96, 8, crew.rank === 1 ? "#F7DFAC" : IVORY, INK, 2);
    flag(c, crew, x + 58, y + 48, .98);
    label(c, `#${crew.rank ?? index + 1}`, x + 134, y + 48, 42, INK, "left");
    wordmark(c, crew.name, x + 231, y + 49, 42, INK, "left");
    wordmark(c, art.name, x + 439, y + 49, 28, art.dark, "left");
    label(c, `${crew.totalDistance.toFixed(1)} DISTANCE`, x + 1120, y + 49, 26, INK, "right");
    label(c, `${crew.points} PTS`, x + 1405, y + 49, 36, INK, "right");
  });
}

function drawAwards(c: CanvasRenderingContext2D, winners: RegattaCrewView[], y: number, scale: number) {
  winners.forEach((crew, index) => {
    const spread = winners.length >= 3 ? 352 : 488;
    const x = 960 + (index - (winners.length - 1) / 2) * spread;
    const art = CREW_ART[crew.icon];
    c.save();
    c.translate(x, y + 97 * scale);
    c.scale(scale, scale);
    paintPath(c, "M-133 -75Q-105 -114 0 -115Q105 -114 133 -75V15Q116 52 0 74Q-116 52 -133 15Z", art.paper, art.dark, 2);
    paintPath(c, "M-120 -70Q-95 -103 0 -105Q95 -103 120 -70V10Q100 47 0 65Q-100 47 -120 10Z", null, art.dark, 1);
    flag(c, crew, -87, -54, .64);
    boat(c, crew, 0, 5, 1);
    c.restore();
  });
}

function heatWinners(view: RegattaView) {
  return view.crews.filter((crew) => view.reveal?.some((entry) => entry.crewId === crew.crewId && entry.rank === 1));
}

function paper(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) {
  c.fillStyle = fill;
  c.fillRect(x, y, w, h);
}

function roundBox(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number, fill: string, stroke?: string, width = 2) {
  c.beginPath();
  c.roundRect(x, y, w, h, radius);
  c.fillStyle = fill;
  c.fill();
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
}

function line(c: CanvasRenderingContext2D, x: number, y: number, x2: number, y2: number, color: string, width: number) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x2, y2);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

function label(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "center", maxWidth?: number) {
  c.fillStyle = color;
  c.font = `800 ${size}px system-ui, sans-serif`;
  c.textAlign = align;
  c.textBaseline = "middle";
  c.fillText(text, x, y, maxWidth);
}

function wordmark(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign) {
  c.fillStyle = color;
  c.font = `italic 700 ${size}px Georgia, serif`;
  c.textAlign = align;
  c.textBaseline = "middle";
  c.fillText(text, x, y);
}
