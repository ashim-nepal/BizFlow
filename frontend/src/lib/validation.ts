import { z } from "zod";

/**
 * Shared form validation schemas aligned with the backend constraints
 * (T-340). Keep field limits in sync with `backend/app/schemas/*_In` models.
 */

export const emailSchema = z.email({ message: "Enter a valid email address" });

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(128, "Password is too long");

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, "Enter your full name")
  .max(255, "Name is too long");

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password").max(128),
});

export const registerSchema = z
  .object({
    full_name: fullNameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((values) => values.password === values.confirm, {
    message: "Passwords don't match",
    path: ["confirm"],
  });

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1, "Reset token is required"),
    new_password: passwordSchema,
    confirm: z.string(),
  })
  .refine((values) => values.new_password === values.confirm, {
    message: "Passwords don't match",
    path: ["confirm"],
  });

export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password").max(128),
    new_password: passwordSchema,
    confirm: z.string(),
  })
  .refine((values) => values.new_password === values.confirm, {
    message: "Passwords don't match",
    path: ["confirm"],
  })
  .refine((values) => values.current_password !== values.new_password, {
    message: "New password must differ from the current one",
    path: ["new_password"],
  });

/** Invite acceptance (T-313) — full_name/password required for new accounts. */
export const inviteAcceptSchema = z.object({
  full_name: fullNameSchema,
  password: passwordSchema,
  confirm: z.string(),
}).refine((values) => values.password === values.confirm, {
  message: "Passwords don't match",
  path: ["confirm"],
});

/** Customer create/edit (T-321) — mirrors CustomerCreateIn/CustomerPatchIn. */
export const customerSchema = z.object({
  name: z.string().trim().min(1, "Enter a customer name").max(255, "Name is too long"),
  email: z.union([emailSchema, z.literal("")]).optional().or(z.literal("")),
  phone: z.string().max(50).optional().or(z.literal("")),
  company: z.string().max(255).optional().or(z.literal("")),
  notes: z.string().max(4000).optional().or(z.literal("")),
});

/** Project create/edit (T-323) — mirrors ProjectCreateIn/ProjectUpdateIn. */
export const projectSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters").max(255, "Name is too long"),
  description: z.string().max(4000).optional().or(z.literal("")),
  status: z.enum(["planned", "in_progress", "on_hold", "completed", "cancelled"]),
  customer_id: z.string().optional(),
  start_date: z.string().optional(),
  due_date: z.string().optional(),
});

/** Task create (T-324) — mirrors TaskCreateIn. */
export const taskSchema = z.object({
  title: z.string().trim().min(2, "Use at least 2 characters").max(255, "Title is too long"),
  description: z.string().max(4000).optional().or(z.literal("")),
  project_id: z.string().optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  due_date: z.string().optional(),
});

/** Invitation create (T-326) — mirrors InvitationCreateIn. */
export const invitationSchema = z.object({
  email: emailSchema,
  role: z.enum(["admin", "member"]),
  message: z.string().max(500).optional().or(z.literal("")),
});

/** Account deletion confirmation (T-328) — mirrors AccountDeleteIn. */
export const deleteAccountSchema = z.object({
  confirm_email: z.union([emailSchema, z.literal("")]).or(z.literal("")),
});

export type LoginValues = z.infer<typeof loginSchema>;
export type RegisterValues = z.infer<typeof registerSchema>;
export type InviteAcceptValues = z.infer<typeof inviteAcceptSchema>;
export type CustomerValues = z.infer<typeof customerSchema>;
export type ProjectValues = z.infer<typeof projectSchema>;
export type TaskValues = z.infer<typeof taskSchema>;
export type InvitationValues = z.infer<typeof invitationSchema>;
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;
