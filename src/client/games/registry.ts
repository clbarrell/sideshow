import type { ComponentType } from "react";
import type { Player, RoundResult } from "../../shared/protocol";
import { REGATTA } from "../../shared/catalogue";
import { manifest as kart } from "./kart/manifest";
import { manifest as lastMarble } from "./last-marble/manifest";
import { manifest as joust } from "./joust/manifest";
import { manifest as split } from "./split/manifest";
import { manifest as logRunner } from "./log-runner/manifest";
import { manifest as cutAndShut } from "./cut-and-shut/manifest";
import { manifest as theGun } from "./the-gun/manifest";
import { manifest as getaway } from "./getaway/manifest";
import { manifest as drag } from "./drag/manifest";
import { manifest as borderline } from "./borderline/manifest";

export interface GameManifest {
  id: string;
  name: string;
  tagline: string;
  minPlayers: number;
  maxPlayers: number;
  /** Optional exact roster sizes for games that require balanced team shapes. */
  playerCounts?: readonly number[];
  largeParty?: true;
  /** Shown on the lobby card so people know what their thumbs are in for. */
  controls: string;
}

export function supportsPlayerCount(manifest: GameManifest, count: number) {
  return count >= manifest.minPlayers
    && count <= manifest.maxPlayers
    && (!manifest.playerCounts || manifest.playerCounts.includes(count));
}

export function playerCountLabel(manifest: GameManifest) {
  if (!manifest.playerCounts?.length) return `${manifest.minPlayers}–${manifest.maxPlayers} players`;
  const counts = manifest.playerCounts;
  if (counts.length === 1) return `${counts[0]} ${counts[0] === 1 ? "player" : "players"}`;
  return `${counts.slice(0, -1).join(", ")} or ${counts.at(-1)} players`;
}

export interface HostContext {
  players: Player[];
  seed: number;
  width: number;
  height: number;
  /** Send opaque data to one phone, or all of them if `to` is omitted. */
  send: (d: unknown, to?: string) => void;
}

/**
 * Everything a game must implement to run on the big screen.
 * The host owns the simulation; the DO only routes input to it.
 */
export interface GameHost {
  onJoin?(p: Player): void;
  onLeave?(id: string): void;
  /** Connectivity may flicker without removing the player's durable seat. */
  onConnectionChange?(id: string, connected: boolean): void;
  /** An input frame from a phone. Shape is entirely the game's business. */
  onInput(playerId: string, d: unknown): void;
  tick(dt: number): void;
  render(c: CanvasRenderingContext2D, w: number, h: number): void;
  resize?(w: number, h: number): void;
  isOver(): boolean;
  results(): RoundResult[];
  destroy?(): void;
}

export interface ControllerProps {
  you: Player;
  send: (d: unknown) => void;
  connected: boolean;
  /** Messages from the host, if the game sends any. */
  last: unknown;
}

interface GameEntry {
  manifest: GameManifest;
  loadHost: () => Promise<{ createHost: (ctx: HostContext) => GameHost }>;
  loadController: () => Promise<{ default: ComponentType<ControllerProps> }>;
}

// Manifests load eagerly (the lobby needs them). Host + controller code is
// split out so adding a game doesn't grow the shell bundle.
export const GAMES: Record<string, GameEntry> = {
  kart: {
    manifest: kart,
    loadHost: () => import("./kart/host"),
    loadController: () => import("./kart/controller"),
  },
  "last-marble": {
    manifest: lastMarble,
    loadHost: () => import("./last-marble/host"),
    loadController: () => import("./last-marble/controller"),
  },
  joust: {
    manifest: joust,
    loadHost: () => import("./joust/host"),
    loadController: () => import("./joust/controller"),
  },
  split: {
    manifest: split,
    loadHost: () => import("./split/host"),
    loadController: () => import("./split/controller"),
  },
  "log-runner": {
    manifest: logRunner,
    loadHost: () => import("./log-runner/host"),
    loadController: () => import("./log-runner/controller"),
  },
  "cut-and-shut": {
    manifest: cutAndShut,
    loadHost: () => import("./cut-and-shut/host"),
    loadController: () => import("./cut-and-shut/controller"),
  },
  "the-gun": {
    manifest: theGun,
    loadHost: () => import("./the-gun/host"),
    loadController: () => import("./the-gun/controller"),
  },
  getaway: {
    manifest: getaway,
    loadHost: () => import("./getaway/host"),
    loadController: () => import("./getaway/controller"),
  },
  drag: {
    manifest: drag,
    loadHost: () => import("./drag/host"),
    loadController: () => import("./drag/controller"),
  },
  borderline: {
    manifest: borderline,
    loadHost: () => import("./borderline/host"),
    loadController: () => import("./borderline/controller"),
  },
  regatta: {
    manifest: REGATTA,
    loadHost: () => import("./regatta/host"),
    loadController: () => import("./regatta/controller"),
  },
};

export const GAME_LIST = Object.values(GAMES).map((g) => g.manifest);
