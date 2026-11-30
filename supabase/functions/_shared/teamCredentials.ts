const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{2,31}$/;
export const MIN_INITIAL_TEAM_PASSWORD_LENGTH = 8;

export function normalizeTeamUsername(value: string): string | null {
  const username = value.trim();
  return USERNAME_PATTERN.test(username) ? username.toLowerCase() : null;
}

export function teamLoginAddress(username: string): string {
  return `${username}@accounts.capone.invalid`;
}

function isTeamPassword(value: string, minimumLength: number): boolean {
  return [...value].length >= minimumLength && new TextEncoder().encode(value).length <= 72;
}

export function isInitialTeamPassword(value: string): boolean {
  return isTeamPassword(value, MIN_INITIAL_TEAM_PASSWORD_LENGTH);
}

export function isNewTeamPassword(value: string): boolean {
  return isTeamPassword(value, 12);
}
