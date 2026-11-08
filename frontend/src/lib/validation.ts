import { z } from "zod";

/** Mirrors the backend password policy (10+ chars, at least one letter and one digit). */
export const PASSWORD_RULES = {
  minLength: 10,
  message: "Use at least 10 characters with a letter and a number",
};

export const loginSchema = z.object({
  email: z.email("Enter a valid e-mail address"),
  password: z.string().min(1, "Password is required"),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const registerSchema = z
  .object({
    full_name: z.string().trim().min(1, "Enter your name").max(200),
    email: z.email("Enter a valid e-mail address"),
    password: z
      .string()
      .min(PASSWORD_RULES.minLength, PASSWORD_RULES.message)
      .max(128, "Password is too long")
      .regex(/[A-Za-z]/, PASSWORD_RULES.message)
      .regex(/\d/, PASSWORD_RULES.message),
    confirm_password: z.string(),
  })
  .refine((values) => values.password === values.confirm_password, {
    path: ["confirm_password"],
    message: "Passwords do not match",
  });
export type RegisterValues = z.infer<typeof registerSchema>;

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters").max(200, "Keep it under 200 characters"),
});
export type CreateOrganizationValues = z.infer<typeof createOrganizationSchema>;

export const inviteSchema = z.object({
  email: z.email("Enter a valid e-mail address"),
  role: z.enum(["OWNER", "ADMIN", "MANAGER", "EMPLOYEE"]),
});
export type InviteValues = z.infer<typeof inviteSchema>;
