import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Moon, Sun } from 'lucide-react';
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

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your Roll Number or Email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginForm = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { refreshProfile, theme, toggleTheme } = useAuth();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [authErrorMsg, setAuthErrorMsg] = useState<string | null>(null);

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

    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: values.identifier.trim(),
          password: values.password,
        }),
      });

      const body = (await resp.json()) as {
        error?: string;
        session?: { access_token: string; refresh_token: string };
      };

      if (!resp.ok || !body.session) {
        const msg = body.error || 'Invalid roll number/email or password.';
        setAuthErrorMsg(msg);
        toast.error(msg);
        return;
      }

      const { error: sessionErr } = await supabase.auth.setSession({
        access_token: body.session.access_token,
        refresh_token: body.session.refresh_token,
      });

      if (sessionErr) {
        setAuthErrorMsg(sessionErr.message);
        toast.error(sessionErr.message);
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

  return (
    <div className="min-h-screen bg-background flex flex-col justify-center items-center p-4">
      <div className="absolute top-4 right-4">
        <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>

      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center space-y-2.5">
          <BrandLogo size="lg" />
          <h1 className="text-2xl font-bold tracking-tight">AttendLedger</h1>
          <p className="text-sm text-muted-foreground">
            Classroom Attendance &amp; Register System
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Sign in to your account</CardTitle>
            <CardDescription>
              Students sign in with their Roll Number (or email); teachers sign in with university email.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {authErrorMsg && (
              <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <p className="font-semibold">{authErrorMsg}</p>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="identifier">Roll Number or Email</Label>
                <Input
                  id="identifier"
                  type="text"
                  placeholder="BSITS24BSR01 or name@university.edu"
                  {...register('identifier')}
                />
                {errors.identifier && (
                  <p className="text-xs text-destructive">{errors.identifier.message}</p>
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
              Need an account or activating your Roll Number?{' '}
              <Link to="/register" className="font-medium text-primary hover:underline">
                Register / Activate
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
