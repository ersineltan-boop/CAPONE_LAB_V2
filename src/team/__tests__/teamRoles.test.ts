import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { isNewTeamMemberRole } from "../../../supabase/functions/_shared/teamRoles";
import TeamMemberForm from "../TeamMemberForm";
import { isTeamRole } from "../teamClient";

describe("team member roles", () => {
  it("offers the three enrollment roles and defaults to Personel", () => {
    const form = renderToStaticMarkup(createElement(TeamMemberForm, { onCreate: vi.fn(), onBack: vi.fn() }));

    expect(form.match(/<option[^>]*>[^<]*<\/option>/g)).toEqual([
      '<option value="partner">Ortak</option>',
      '<option value="employee" selected="">Personel</option>',
      '<option value="manufacturer">Üretici</option>',
    ]);
  });

  it("recognizes manufacturers as members and rejects enrollment as owner", () => {
    expect(isNewTeamMemberRole("manufacturer")).toBe(true);
    expect(isTeamRole("manufacturer")).toBe(true);
    expect(isTeamRole("owner")).toBe(true);
    expect(isNewTeamMemberRole("owner")).toBe(false);
    expect(isNewTeamMemberRole("other")).toBe(false);
  });
});
