import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, GraduationCap, Mail, Moon, Sun } from 'lucide-react';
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

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginForm = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { refreshProfile, theme, toggleTheme } = useAuth();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [authErrorMsg, setAuthErrorMsg] = useState<string | null>(null);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginForm) => {
    if (!supabase) {
      toast.error('Supabase client is not configured.');
      return;
    }

    setSubmitting(true);
    setAuthErrorMsg(null);
    setUnconfirmedEmail(null);

    const normalizedEmail = values.email.trim().toLowerCase();

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password: values.password,
      });

      if (error || !data.user) {
        const msg = error?.message || 'Invalid email or password.';
        setAuthErrorMsg(msg);
        if (msg.toLowerCase().includes('email not confirmed')) {
          setUnconfirmedEmail(normalizedEmail);
        }
        toast.error(msg);
        return;
      }

      const profileRes = await refreshProfile();
      if (!profileRes.ok) {
        const errText = profileRes.error || 'Unable to load your profile after sign in.';
        setAuthErrorMsg(errText);
        toast.error(errText);
        return;
      }

      toast.success('Signed in successfully.');
      navigate('/');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in request failed.';
      setAuthErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!supabase || !unconfirmedEmail) return;
    setResending(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: unconfirmedEmail,
      });
      if (error) {
        toast.error(error.message);
      } else {
        toast.success('Confirmation email sent. Check your inbox or spam folder.');
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col justify-center items-center p-4">
      <div className="absolute top-4 right-4">
        <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>

      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <GraduationCap className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">AttendLedger</h1>
          <p className="text-sm text-muted-foreground">
            Smart Classroom Attendance Management System
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Sign in to your account</CardTitle>
            <CardDescription>
              Use your university email and password to access your dashboard.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {authErrorMsg && (
              <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">{authErrorMsg}</p>
                    {unconfirmedEmail && (
                      <p className="text-foreground/80">
                        This earlier account has not been email-confirmed in Supabase yet. To sign in immediately without hitting Supabase&apos;s email rate limit, either confirm the user in Supabase Dashboard (Authentication → Users) or create a new account on the Register page (which auto-confirms securely via the server).
                      </p>
                    )}
                  </div>
                </div>
                {unconfirmedEmail && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleResendConfirmation}
                    disabled={resending}
                    className="h-8 text-xs"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    {resending ? 'Sending...' : 'Resend Confirmation Email'}
                  </Button>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">Email address</Label>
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

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <Input
                  id="password"
                  type="password"
                  placeholder="Enter your password"
                  {...register('password')}
                />
                {errors.password && (
                  <p className="text-xs text-destructive">{errors.password.message}</p>
                )}
              </div>

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? 'Signing in...' : 'Sign In'}
              </Button>
            </form>

            <div className="mt-5 pt-4 border-t border-border text-center text-sm text-muted-foreground">
              Need an account?{' '}
              <Link to="/register" className="font-medium text-primary hover:underline">
                Register as Teacher or Student
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
