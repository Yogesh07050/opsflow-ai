import { describe, expect, it } from "vitest";

import { extractInvitationToken } from "./invitations";

describe("extractInvitationToken", () => {
  const token = "tok_abcdefghijklmnopqrstuvwxyz0123456789";

  it("extracts the token from a full invitation link", () => {
    expect(extractInvitationToken(`https://ops.example.com/invitations/${token}`)).toBe(token);
    expect(extractInvitationToken(`  http://localhost:8088/invitations/${token}?utm=1 `)).toBe(token);
  });

  it("accepts a bare token", () => {
    expect(extractInvitationToken(token)).toBe(token);
  });

  it("rejects blanks and unrelated text", () => {
    expect(extractInvitationToken("")).toBeNull();
    expect(extractInvitationToken("   ")).toBeNull();
    expect(extractInvitationToken("hello world")).toBeNull();
    expect(extractInvitationToken("short")).toBeNull();
  });
});
