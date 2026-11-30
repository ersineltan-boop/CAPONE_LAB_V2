export const NEW_TEAM_MEMBER_ROLES = ["partner", "employee", "manufacturer"] as const;

export type NewTeamMemberRole = (typeof NEW_TEAM_MEMBER_ROLES)[number];

export function isNewTeamMemberRole(value: unknown): value is NewTeamMemberRole {
  return NEW_TEAM_MEMBER_ROLES.some((role) => role === value);
}
