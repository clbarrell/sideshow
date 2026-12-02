/** Data-only catalogue entries safe to import from both the Worker and client. */
export const REGATTA = {
  id: "regatta",
  name: "Regatta",
  tagline: "Four crews race homemade boats through one very loud river course.",
  minPlayers: 12,
  maxPlayers: 24,
  controls: "Portrait. Helm chooses a channel, Row hits the beat, and Trim chooses PUSH or BRACE.",
  largeParty: true,
} as const;

export const LARGE_PARTY_GAMES = [REGATTA] as const;

export function largePartyGame(gameId: string) {
  return LARGE_PARTY_GAMES.find((game) => game.id === gameId);
}
