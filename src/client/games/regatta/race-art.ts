import type { RegattaCrewView, RegattaRoute, RegattaStation } from "./protocol";

export const INK = "#102C43";
export const CREAM = "#F6E7C5";
export const IVORY = "#FFF5DB";
export const GOLD = "#FFD879";
export const DEEP_RIVER = "#07384D";

export const CREW_ART = {
  anchor: { hull: "M-79 6 Q-81 1 -74 0 L72 -1 Q81 0 77 10 L69 18 Q64 36 40 36 L-47 35 Q-64 32 -69 19Z", paint: "#7CA9BD", paper: "#DBE5E0", dark: "#17345B", sail: "M4 -72 Q25 -67 55 -63 L48 -28 Q25 -35 4 -30Z", name: "The Blue Bath" },
  sun: { hull: "M-77 2 Q-35 10 25 3 L81 -3 L66 27 Q63 32 51 34 L-55 34 Q-67 25 -77 2Z", paint: "#DA9444", paper: "#F7DF9C", dark: "#785016", sail: "M4 -74 Q30 -65 66 -41 Q32 -33 4 -29Z", name: "The Orange Crate" },
  gull: { hull: "M-77 3 Q-70 -5 -50 -6 L70 -5 Q78 -5 76 5 L65 26 Q61 34 43 34 L-47 32 Q-61 31 -67 19Z", paint: "#60BCB2", paper: "#D6EBCE", dark: "#196268", sail: "M4 -75 Q34 -79 50 -59 Q60 -45 48 -32 Q31 -35 4 -26Z", name: "The Tin Gull" },
  kite: { hull: "M-81 10 L-63 2 L-37 6 L-9 1 L23 4 L49 0 L78 3 L87 9 L62 29 Q-2 42 -66 29Z", paint: "#E4805D", paper: "#F3D4BD", dark: "#873946", sail: "M4 -75 L56 -53 L20 -26 L4 -38Z", name: "The Paper Dart" },
} as const;

const FLAGS: Record<RegattaCrewView["flagShape"], string> = {
  swallowtail: "M-30 -28 Q1 -26 34 -27 L17 -2 L33 21 Q0 25 -30 25Z",
  pennant: "M-30 -31 Q7 -20 34 -1 Q5 14 -30 26Z",
  rounded: "M-30 -27 Q28 -31 35 -3 Q40 24 -30 27Z",
  notched: "M-30 -28 L10 -26 37 -4 15 22 -30 28Z",
};

const paths = new Map<string, Path2D>();

/** Paint fixed pieces of the same cut-paper artwork without parsing paths each frame. */
export function paintPath(c: CanvasRenderingContext2D, data: string, fill: string | null, stroke?: string, width = 3) {
  let path = paths.get(data);
  if (!path) {
    path = new Path2D(data);
    paths.set(data, path);
  }
  if (fill) {
    c.fillStyle = fill;
    c.fill(path);
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.lineJoin = "round";
    c.lineCap = "round";
    c.stroke(path);
  }
}

export function dot(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string, width = 2) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
}

export function emblem(c: CanvasRenderingContext2D, icon: RegattaCrewView["icon"], x: number, y: number, size: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(size / 15, size / 15);
  if (icon === "sun") {
    dot(c, 0, 0, 6, color);
    paintPath(c, "M-15 0h4 M11 0h4 M0 -15v4 M0 11v4 M-10 -10l2 2 M10 -10l-2 2 M10 10l-2 -2 M-10 10l2 -2", null, color, 2.5);
  } else if (icon === "anchor") {
    dot(c, 0, -10, 3, "transparent", color, 2.5);
    paintPath(c, "M0 -7V12 M-5 -1H5 M-13 3q3 10 13 10q10 0 13 -10 M-13 3l5 3 M13 3l-5 3", null, color, 2.7);
  } else if (icon === "gull") {
    paintPath(c, "M-15 1q7 -12 15 0q8 -12 15 0 M0 1v4", null, color, 3);
  } else {
    paintPath(c, "M0 -15L11 -3 0 10 -11 -3Z", color);
    paintPath(c, "M0 8q-6 5 0 8q4 2 6 -1", null, color, 2);
  }
  c.restore();
}

export function flag(c: CanvasRenderingContext2D, crew: RegattaCrewView, x: number, y: number, scale = 1) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  paintPath(c, FLAGS[crew.flagShape], crew.color, INK);
  paintPath(c, "M-26 -22v41", null, "rgba(255,245,219,.6)", 2);
  emblem(c, crew.icon, -4, -2, 15, crew.icon === "sun" ? INK : IVORY);
  c.restore();
}

export function routeIcon(c: CanvasRenderingContext2D, route: RegattaRoute, x: number, y: number, scale: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  if (route === "safe") {
    dot(c, 0, 0, 16, "transparent", color, 4);
    dot(c, 0, 0, 5.5, color);
  } else if (route === "rapids") {
    paintPath(c, "M-17 -8q6 -8 17 -2t17 -2 M-17 1q6 -8 17 -2t17 -2 M-17 10q6 -8 17 -2t17 -2", null, color, 4);
  } else {
    paintPath(c, "M-13 -13L13 13 M13 -13L-13 13", null, color, 5);
  }
  c.restore();
}

export function stationIcon(c: CanvasRenderingContext2D, station: RegattaStation, x: number, y: number, scale: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  if (station === "helm") {
    dot(c, 0, 0, 13, "transparent", color, 3);
    dot(c, 0, 0, 3.5, color);
    paintPath(c, "M0 -19V19 M-17 -10L17 10 M-17 10L17 -10", null, color, 2.5);
  } else if (station === "row") {
    paintPath(c, "M-14 14L4 -4 M2 -7L10 -17Q14 -19 17 -15L7 -3Z", color, color, 3);
    paintPath(c, "M-17 -5q5 -4 9 0 M4 11q5 -4 10 0", null, color, 2);
  } else {
    paintPath(c, "M-8 -17v33 M-6 -16L13 9H-6", "transparent", color, 3);
    paintPath(c, "M-16 16h32", null, color, 3);
  }
  c.restore();
}

export function arrow(c: CanvasRenderingContext2D, x: number, y: number, direction: "left" | "middle" | "right" | "down", scale: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.rotate(direction === "middle" ? -Math.PI / 2 : direction === "left" ? Math.PI : direction === "down" ? Math.PI / 2 : 0);
  paintPath(c, "M-10 0H10 M3 -7l7 7l-7 7", null, color, 3.5);
  c.restore();
}

function drawSkipper(c: CanvasRenderingContext2D, icon: RegattaCrewView["icon"], x: number, y: number, color: string, darkerSkin: boolean) {
  c.save();
  c.translate(x, y);
  paintPath(c, "M-13 14Q-10 2 0 2Q11 4 15 15L14 26H-12Z", color, INK, 3);
  paintPath(c, "M-2 12q8 6 17 1", null, "#F4DB9F", 3);
  paintPath(c, "M-6 -13Q7 -19 12 -6L12 -1 17 1 12 4Q10 12 1 11Q-8 9 -9 0Z", darkerSkin ? "#AD6748" : "#EDB478", INK, 2.5);
  dot(c, 8, -4, 1.5, INK);
  if (icon === "sun") {
    paintPath(c, "M-16 -9l6 -4 2 -8 14 -2 8 10 6 1 -2 4Z", "#FAD470", INK, 2.5);
  } else if (icon === "anchor") {
    paintPath(c, "M-12 -8q-4 -18 10 -18q14 -1 15 14l6 3 -2 3Z", IVORY, INK, 2.5);
    paintPath(c, "M-11 -9H12", null, "#295074", 3);
  } else if (icon === "gull") {
    paintPath(c, "M-11 -7q-7 -16 11 -20q15 1 13 14l9 1 -3 5 -12 -3Z", "#CC4D42", INK, 2.5);
    paintPath(c, "M-6 10l-20 3 7 7 18 -6Z", "#F6D382", INK, 2);
  } else {
    paintPath(c, "M-12 -7q-4 -17 8 -17 l5 3 8 -3 5 13Z", "#492A30", INK, 2.5);
    paintPath(c, "M-12 -10l25 -4 2 5 -26 5 -10 9 4 -10 -8 1Z", "#F0CA66", INK, 2);
  }
  c.restore();
}

function drawHullDetails(c: CanvasRenderingContext2D, art: (typeof CREW_ART)[keyof typeof CREW_ART], icon: RegattaCrewView["icon"]) {
  if (icon === "anchor") {
    paintPath(c, "M-67 12q7 15 22 16h84q14 0 26 -14 M-60 28l-3 10m107 -7l-1 8", null, art.dark, 4);
    paintPath(c, "M-62 16h131 M-68 1v-13q0 -7 7 -7h7v8", null, "#F7E7C1", 4);
  } else if (icon === "sun") {
    paintPath(c, "M-69 12h139 M-62 24h125 M-54 10l12 23m86 -26l-7 26", null, art.dark, 3);
    emblem(c, "sun", 5, 18, 9, "#FFF1AC");
  } else if (icon === "gull") {
    paintPath(c, "M-64 12h128 M-58 22q55 7 115 -1 M-73 1q-6 -18 -15 -7q-3 7 10 14", null, art.dark, 3);
    for (let x = -45; x <= 45; x += 18) dot(c, x, 16, 2.7, IVORY);
  } else {
    paintPath(c, "M-69 14H69 M-51 10l4 18m13 -15l3 18m13 -20l2 21m14 -22l1 23m15 -23l-1 22m15 -22l-3 19m15 -19l-4 16", null, art.dark, 2.5);
    paintPath(c, "M-58 6l15 24M53 3L41 32", null, "#F5D777", 5);
  }
}

interface BoatPose {
  lift: number;
  roll: number;
  stroke: number;
  sail: number;
  burst: number;
  stumble: boolean;
}

export const STILL_BOAT: BoatPose = { lift: 0, roll: 0, stroke: 0, sail: 0, burst: 0, stumble: false };

export function boat(c: CanvasRenderingContext2D, crew: RegattaCrewView, x: number, y: number, scale: number, pose = STILL_BOAT) {
  const art = CREW_ART[crew.icon];
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  paintPath(c, "M-106 28q42 -11 90 -4q54 5 98 -4q-11 24 -87 25q-78 1 -107 -7l19 -4Z", "rgba(2,30,45,.32)");
  paintPath(c, "M-112 22q59 -13 90 1q32 9 91 -3 M-94 35q36 -6 58 -1m66 2q34 -3 48 -13", null, "#A4D7CF", 2.5);
  if (pose.burst > 0) {
    c.globalAlpha = pose.burst;
    paintPath(c, pose.stumble ? "M-100 15q10 -34 24 -24q-9 15 -3 27 M61 16q13 -26 30 -24q-11 9 -6 25" : "M-75 19q-28 -9 -57 -2m52 5q-39 5 -56 16m68 -6q-12 5 -35 9", null, "#E8F4D7", 5);
    for (let i = 0; i < 6; i++) {
      const spread = (1 - pose.burst) * 22;
      dot(c, -84 - i * 8 - spread, 9 - (i % 3) * 9 + spread / 3, 2 + pose.burst * (i % 2 + 1), IVORY);
    }
    c.globalAlpha = 1;
  }
  c.translate(0, pose.lift);
  c.rotate(pose.roll);
  c.scale(1 + pose.burst * .05, 1 - pose.burst * .06);
  c.save();
  c.translate(53, -7);
  c.rotate(-.22 - pose.stroke * .44);
  paintPath(c, "M-21 0h34m-1 -3l21 -4q6 7 0 14l-21 -3Z", "#C58C51", INK, 2.6);
  c.restore();
  drawSkipper(c, crew.icon, 49, -19, crew.color, crew.icon === "gull" || crew.icon === "sun");
  drawSkipper(c, crew.icon, -36, -21, art.dark, crew.icon === "anchor" || crew.icon === "kite");
  paintPath(c, art.hull, art.paint, INK, 4);
  drawHullDetails(c, art, crew.icon);
  paintPath(c, "M-74 3q75 7 151 -3", null, IVORY, 4);
  c.save();
  c.rotate(pose.sail);
  paintPath(c, "M1 5L-3 -79", null, INK, 5);
  paintPath(c, "M1 2L-2 -76", null, "#DCBB75", 2);
  paintPath(c, art.sail, crew.color, INK, 3.5);
  if (crew.icon === "kite") {
    paintPath(c, "M56 -53q18 5 11 16q-6 12 7 14l9 -3 M66 -45l8 -7 -1 11 M67 -30l-7 -2 3 9", null, "#F6CD61", 3);
  }
  emblem(c, crew.icon, 24, -50, 12, crew.icon === "sun" ? INK : IVORY);
  c.restore();
  c.save();
  c.translate(-26, 12);
  c.rotate(.24 + pose.stroke * .32);
  paintPath(c, "M-22 0H37 M34 -4L58 -8Q65 0 58 8L35 5Z", "#DEB068", INK, 3);
  paintPath(c, "M41 -1h17", null, "#FFF0BB", 2);
  c.restore();
  c.restore();
}
