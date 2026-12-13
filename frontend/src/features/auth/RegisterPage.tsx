import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Lock, Mail, User } from "lucide-react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { AuthShell } from "@/features/auth/AuthShell";
import { useRegister } from "@/features/auth/hooks";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";

const registerSchema = z
  .object({
    full_name: z.string().min(2, "Enter your full name").max(255, "Name is too long"),
    email: z.email({ message: "Enter a valid email address" }),
    password: z
      .string()
      .min(8, "Use at least 8 characters")
      .max(128, "Password is too long"),
    confirm: z.string(),
  })
  .refine((values) => values.password === values.confirm, {
    message: "Passwords don't match",
    path: ["confirm"],
  });

type RegisterValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  usePageTitle("Create account — BizFlow");
  const navigate = useNavigate();
  const registerMutation = useRegister();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { full_name: "", email: "", password: "", confirm: "" },
  });

  const onSubmit = async (values: RegisterValues) => {
    try {
      await registerMutation.mutateAsync({
        email: values.email,
        full_name: values.full_name,
        password: values.password,
      });
      navigate("/", { replace: true });
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  };

  return (
    <AuthShell>
      <Card className="p-6 sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Create your account</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          Set up your BizFlow workspace in under a minute.
        </p>

        {errors.root?.message && (
          <div className="mt-4">
            <Alert variant="error" onDismiss={() => setError("root", { message: "" })}>
              {errors.root.message}
            </Alert>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-4">
          <Input
            {...register("full_name")}
            label="Full name"
            autoComplete="name"
            placeholder="Ada Lovelace"
            icon={<User className="size-4" aria-hidden />}
            error={errors.full_name?.message}
            autoFocus
          />
          <Input
            {...register("email")}
            label="Email address"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@company.com"
            icon={<Mail className="size-4" aria-hidden />}
            error={errors.email?.message}
          />
          <PasswordInput
            {...register("password")}
            label="Password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            icon={<Lock className="size-4" aria-hidden />}
            error={errors.password?.message}
            hint="Minimum 8 characters."
          />
          <PasswordInput
            {...register("confirm")}
            label="Confirm password"
            autoComplete="new-password"
            placeholder="Repeat your password"
            icon={<Lock className="size-4" aria-hidden />}
            error={errors.confirm?.message}
          />

          <Button
            type="submit"
            size="lg"
            className="w-full"
            loading={registerMutation.isPending}
            icon={<ArrowRight className="size-4" aria-hidden />}
            iconPosition="right"
          >
            Create account
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-500">
          Already have an account?{" "}
          <Link to="/login" className="font-semibold text-brand-600 hover:text-brand-700">
            Sign in
          </Link>
        </p>
      </Card>
    </AuthShell>
  );
}

export default RegisterPage;
