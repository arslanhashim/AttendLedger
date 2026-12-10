import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { GraduationCap } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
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
    email: z.string().trim().email('Valid email address is required'),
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
    resolver: zodResolver(registerSchema),
    defaultValues: {
      role: 'student',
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
    const normalizedEmail = values.email.trim().toLowerCase();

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

      const regBody = (await regResp.json()) as { error?: string };
      if (!regResp.ok) {
        const msg = regBody.error || 'Unable to register account.';
        setRegisterError(msg);
        toast.error(msg);
        return;
      }

      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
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

      toast.success('Account created and signed in.');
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
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <GraduationCap className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Create Your Account</h1>
          <p className="text-sm text-muted-foreground">
            Register as a university instructor or student. Pending class invitations are claimed automatically by email.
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
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="full_name">Full Name</Label>
                  <Input id="full_name" placeholder="Dr. Ayesha Khan" {...register('full_name')} />
                  {errors.full_name && (
                    <p className="text-xs text-destructive">{errors.full_name.message}</p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="email">University Email</Label>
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

                {selectedRole === 'student' && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="roll_number">University Roll Number</Label>
                      <Input
                        id="roll_number"
                        placeholder="CS-2024-014"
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
                {submitting ? 'Creating Account...' : 'Create Account'}
              </Button>
            </form>

            <div className="mt-5 pt-4 border-t border-border text-center text-sm text-muted-foreground">
              Already registered?{' '}
              <Link to="/login" className="font-medium text-primary hover:underline">
                Sign in
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
