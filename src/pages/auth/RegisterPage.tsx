import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { BrandLogo } from '../../components/BrandLogo';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';

const registerSchema = z
  .object({
    role: z.enum(['student', 'teacher']),
    full_name: z.string().trim().min(2, 'Full name must be at least 2 characters'),
    email: z
      .string()
      .trim()
      .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
        message: 'Enter a valid email address',
      })
      .optional()
      .default(''),
    roll_number: z.string().trim().optional(),
    registration_number: z.string().trim().optional(),
    department: z.string().trim().optional(),
    password: z.string().min(6, 'Password must be at least 6 characters'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })
  .refine(
    (data) => data.role !== 'teacher' || (data.email && data.email.trim().length > 0),
    {
      message: 'University email is required for teacher accounts',
      path: ['email'],
    }
  )
  .refine(
    (data) => data.role !== 'student' || (data.roll_number && data.roll_number.length >= 1),
    {
      message: 'University roll number is required for student accounts',
      path: ['roll_number'],
    }
  );

type RegisterForm = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  const {
    register,
    watch,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema) as never,
    defaultValues: {
      role: 'student',
      email: '',
    },
  });

  const selectedRole = watch('role');

  const onSubmit = async (values: RegisterForm) => {
    if (!supabase) {
      toast.error('Supabase client is not configured.');
      return;
    }

    setSubmitting(true);
    setRegisterError(null);
    const normalizedEmail = (values.email || '').trim().toLowerCase();

    try {
      const regResp = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: values.role,
          full_name: values.full_name,
          email: normalizedEmail,
          password: values.password,
          roll_number: values.role === 'student' ? values.roll_number : null,
          registration_number:
            values.role === 'student' ? values.registration_number || null : null,
          department: values.department || null,
        }),
      });

      const regBody = (await regResp.json()) as {
        error?: string;
        authEmail?: string;
        activated?: boolean;
      };
      if (!regResp.ok || !regBody.authEmail) {
        const msg = regBody.error || 'Unable to register account.';
        setRegisterError(msg);
        toast.error(msg);
        return;
      }

      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: regBody.authEmail,
        password: values.password,
      });

      if (signInErr) {
        setRegisterError(signInErr.message);
        toast.error(signInErr.message);
        return;
      }

      const res = await refreshProfile();
      if (!res.ok) {
        setRegisterError(res.error || 'Account created, but profile failed to load.');
        toast.error(res.error || 'Account created, but profile failed to load.');
        return;
      }

      toast.success(
        regBody.activated
          ? 'Roll number activated and signed in.'
          : 'Account created and signed in.'
      );
      navigate('/');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      setRegisterError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col justify-center items-center p-4 py-10">
      <div className="w-full max-w-lg space-y-6">
        <div className="flex flex-col items-center text-center space-y-2.5">
          <BrandLogo size="lg" />
          <h1 className="text-2xl font-bold tracking-tight">Create or Activate Account</h1>
          <p className="text-sm text-muted-foreground">
            Students activate with their Roll Number and Full Name; teachers register with email.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Registration Details</CardTitle>
            <CardDescription>
              Select your academic role. Roles cannot be altered after registration.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {registerError && (
              <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                {registerError}
              </div>
            )}
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Account Role</Label>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-secondary">
                  <button
                    type="button"
                    onClick={() => setValue('role', 'student')}
                    className={`py-2 px-3 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                      selectedRole === 'student'
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Student
                  </button>
                  <button
                    type="button"
                    onClick={() => setValue('role', 'teacher')}
                    className={`py-2 px-3 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                      selectedRole === 'teacher'
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Teacher / Faculty
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {selectedRole === 'student' && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="roll_number">University Roll Number *</Label>
                      <Input
                        id="roll_number"
                        placeholder="BSITS24BSR01"
                        {...register('roll_number')}
                      />
                      {errors.roll_number && (
                        <p className="text-xs text-destructive">{errors.roll_number.message}</p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="registration_number">Registration No. (Optional)</Label>
                      <Input
                        id="registration_number"
                        placeholder="REG-2024-8821"
                        {...register('registration_number')}
                      />
                    </div>
                  </>
                )}

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="full_name">
                    Full Name {selectedRole === 'student' ? '(match class roster if pre-enrolled) *' : '*'}
                  </Label>
                  <Input
                    id="full_name"
                    placeholder={selectedRole === 'student' ? 'Asad Sanwal' : 'Dr. Ayesha Khan'}
                    {...register('full_name')}
                  />
                  {errors.full_name && (
                    <p className="text-xs text-destructive">{errors.full_name.message}</p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="email">
                    {selectedRole === 'teacher' ? 'University Email *' : 'Email (Optional)'}
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="name@university.edu"
                    {...register('email')}
                  />
                  {errors.email && (
                    <p className="text-xs text-destructive">{errors.email.message}</p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="department">Department (Optional)</Label>
                  <Input
                    id="department"
                    placeholder="Computer Science & Engineering"
                    {...register('department')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <Input id="password" type="password" {...register('password')} />
                  {errors.password && (
                    <p className="text-xs text-destructive">{errors.password.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="confirmPassword">Confirm Password</Label>
                  <Input id="confirmPassword" type="password" {...register('confirmPassword')} />
                  {errors.confirmPassword && (
                    <p className="text-xs text-destructive">{errors.confirmPassword.message}</p>
                  )}
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? 'Creating Account...' : selectedRole === 'student' ? 'Create / Activate Student Account' : 'Create Teacher Account'}
              </Button>
            </form>

            <div className="mt-5 pt-4 border-t border-border text-center text-sm text-muted-foreground">
              Already have a password?{' '}
              <Link to="/login" className="font-medium text-primary hover:underline">
                Sign in with Roll Number or Email
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
