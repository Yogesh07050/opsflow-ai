import { describe, expect, it } from "vitest";

import { PASSWORD_RULES, inviteSchema, loginSchema, registerSchema } from "./validation";

describe("loginSchema", () => {
  it("requires a valid e-mail and a password", () => {
    const result = loginSchema.safeParse({ email: "nope", password: "" });
    expect(result.success).toBe(false);
    const paths = result.success ? [] : result.error.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["email", "password"]));
  });
});

describe("registerSchema", () => {
  const valid = {
    full_name: "Alex Morgan",
    email: "alex@example.com",
    password: "Str0ng-Passw0rd",
    confirm_password: "Str0ng-Passw0rd",
  };

  it("accepts a valid registration", () => {
    expect(registerSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects short passwords with the policy message", () => {
    const result = registerSchema.safeParse({ ...valid, password: "short1", confirm_password: "short1" });
    expect(result.success).toBe(false);
    expect(result.success ? [] : result.error.issues.map((i) => i.message)).toContain(PASSWORD_RULES.message);
  });

  it("rejects passwords without digits", () => {
    const result = registerSchema.safeParse({ ...valid, password: "onlylettershere", confirm_password: "onlylettershere" });
    expect(result.success).toBe(false);
  });

  it("rejects mismatching confirmation", () => {
    const result = registerSchema.safeParse({ ...valid, confirm_password: "Different-123" });
    expect(result.success).toBe(false);
    const issue = result.success ? undefined : result.error.issues[0];
    expect(issue?.path).toEqual(["confirm_password"]);
    expect(issue?.message).toBe("Passwords do not match");
  });

  it("trims and requires a name", () => {
    expect(registerSchema.safeParse({ ...valid, full_name: "   " }).success).toBe(false);
  });
});

describe("inviteSchema", () => {
  it("accepts known roles only", () => {
    expect(inviteSchema.safeParse({ email: "a@example.com", role: "MANAGER" }).success).toBe(true);
    expect(inviteSchema.safeParse({ email: "a@example.com", role: "SUPERUSER" }).success).toBe(false);
  });
});
