import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api.ts';
import { useMe } from '../auth.tsx';
import { Badge, Button, Card, ErrorBox, Field, Input, PageTitle } from '../ui.tsx';

export function SecurityPage() {
  const me = useMe();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const change = useMutation({
    mutationFn: () => api('POST', '/auth/password', { currentPassword, newPassword }),
    onSuccess: () => {
      setCurrent('');
      setNew('');
    },
  });
  return (
    <>
      <PageTitle subtitle="Mot de passe et double authentification.">Mon compte</PageTitle>
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Changer de mot de passe">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              change.mutate();
            }}
          >
            <Field label="Mot de passe actuel">
              <Input
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </Field>
            <Field label="Nouveau mot de passe" hint="12 caractères minimum. Vos autres sessions seront fermées.">
              <Input
                type="password"
                autoComplete="new-password"
                minLength={12}
                required
                value={newPassword}
                onChange={(e) => setNew(e.target.value)}
              />
            </Field>
            <Button type="submit" disabled={change.isPending}>
              Enregistrer
            </Button>
            {change.isSuccess && <Badge color="green">Mot de passe changé</Badge>}
            <ErrorBox error={change.error} />
          </form>
        </Card>
        <Card title="Double authentification">
          <p className="text-sm">
            {me.totpEnabled ? (
              <Badge color="green">Active</Badge>
            ) : (
              <>
                <Badge>Inactive</Badge>{' '}
                <span className="text-slate-600">Obligatoire pour les super administrateurs.</span>
              </>
            )}
          </p>
          <p className="mt-3 text-sm text-slate-600">
            Appareil perdu ? Un super administrateur peut réinitialiser votre 2FA depuis la page Utilisateurs.
          </p>
        </Card>
      </div>
    </>
  );
}
