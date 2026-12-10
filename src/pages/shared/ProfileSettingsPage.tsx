import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Moon, Sun, User } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { useAuth } from '../../hooks/useAuth';
import { apiFetch } from '../../lib/api';
import { formatDisplayEmail } from '../../lib/utils';

const profileSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name must be at least 2 characters'),
  roll_number: z.string().trim().optional(),
  registration_number: z.string().trim().optional(),
  department: z.string().trim().optional(),
});

type ProfileForm = z.infer<typeof profileSchema>;

export function ProfileSettingsPage({ section }: { section: 'profile' | 'settings' }) {
  const { profile, refreshProfile, theme, toggleTheme, isMonitor } = useAuth();
  const [claiming, setClaiming] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      full_name: profile?.full_name || '',
      roll_number: profile?.roll_number || '',
      registration_number: profile?.registration_number || '',
      department: profile?.department || '',
    },
  });

  const updateMutation = useMutation({
    mutationFn: (values: ProfileForm) =>
      apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(values),
      }),
    onSuccess: async () => {
      await refreshProfile();
      toast.success('Profile updated.');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleClaimInvitations = async () => {
    setClaiming(true);
    try {
      const res = await apiFetch<{ claimedCount: number }>('/api/auth/claim-invitations', {
        method: 'POST',
      });
      if (res.claimedCount > 0) {
        toast.success(`Claimed ${res.claimedCount} pending class enrollment(s).`);
      } else {
        toast.info('No pending class invitations found for your email.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to check invitations.');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          {section === 'profile' ? 'My Profile' : 'Profile & Account Settings'}
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage your profile details and interface preferences. Roles are locked by institutional policy.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <User className="h-4 w-4 text-primary" />
            Profile Information
          </CardTitle>
          <CardDescription>
            Account Role:{' '}
            <span className="font-semibold text-foreground capitalize">
              {profile?.role}
              {isMonitor ? ' (Class Monitor)' : ''}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit((v) => updateMutation.mutate(v))} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="prof-email">Email Address (Read-only)</Label>
              <Input
                id="prof-email"
                value={
                  profile?.email?.endsWith('@student.attendledger.local')
                    ? 'No personal email linked (Sign in with Roll Number)'
                    : formatDisplayEmail(profile?.email)
                }
                disabled
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prof-name">Full Name</Label>
              <Input id="prof-name" {...register('full_name')} />
              {errors.full_name && (
                <p className="text-xs text-destructive">{errors.full_name.message}</p>
              )}
            </div>

            {profile?.role === 'student' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-roll">Roll Number</Label>
                  <Input id="prof-roll" {...register('roll_number')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-reg">Registration Number</Label>
                  <Input id="prof-reg" {...register('registration_number')} />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="prof-dept">Department</Label>
              <Input id="prof-dept" {...register('department')} />
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? 'Saving...' : 'Save Profile'}
              </Button>
              {profile?.role === 'student' && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleClaimInvitations}
                  disabled={claiming}
                >
                  {claiming ? 'Checking...' : 'Check Pending Class Invitations'}
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Appearance</CardTitle>
          <CardDescription>Switch between Light and Dark dashboard themes.</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <div className="flex items-center gap-3 text-sm">
            {theme === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            <span>{theme === 'dark' ? 'Dark Mode Active' : 'Light Mode Active'}</span>
          </div>
          <Switch checked={theme === 'dark'} onCheckedChange={toggleTheme} />
        </CardContent>
      </Card>
    </div>
  );
}
