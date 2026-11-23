import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api.ts';
import { TotpEnrolment, useMe } from '../auth.tsx';
import { Badge, Button, Card, ErrorBox, Field, Input, PageTitle } from '../ui.tsx';

export function SecurityPage() {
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
        <TwoFactorCard />
      </div>
    </>
  );
}

/** 2FA is optional (unless the server requires it): enrol from here, or turn it off with the password. */
function TwoFactorCard() {
  const me = useMe();
  const qc = useQueryClient();
  const [enrolling, setEnrolling] = useState(false);
  const [disabling, setDisabling] = useState(false);
  const [password, setPassword] = useState('');
  const disable = useMutation({
    mutationFn: () => api('POST', '/auth/totp/disable', { password }),
    onSuccess: () => {
      setPassword('');
      setDisabling(false);
      qc.invalidateQueries({ queryKey: ['me'] });
    },
  });

  return (
    <Card title="Double authentification">
      <div className="space-y-4 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          {me.totpEnabled ? <Badge color="green">Active</Badge> : <Badge>Inactive</Badge>}
          <span className="text-slate-600">
            {me.totpRequired
              ? 'Obligatoire pour les super administrateurs.'
              : 'Facultative : un code à 6 chiffres vous sera demandé à chaque connexion si vous l’activez.'}
          </span>
        </p>

        {!me.totpEnabled &&
          (enrolling ? (
            <TotpEnrolment submitLabel="Activer" />
          ) : (
            <Button onClick={() => setEnrolling(true)}>Activer la double authentification</Button>
          ))}

        {me.totpEnabled &&
          !me.totpRequired &&
          (disabling ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                disable.mutate();
              }}
            >
              <Field label="Confirmez avec votre mot de passe">
                <Input
                  type="password"
                  autoComplete="current-password"
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="danger" disabled={disable.isPending}>
                  Désactiver
                </Button>
                <Button type="button" variant="ghost" onClick={() => setDisabling(false)}>
                  Annuler
                </Button>
              </div>
              <ErrorBox error={disable.error} />
            </form>
          ) : (
            <Button variant="secondary" onClick={() => setDisabling(true)}>
              Désactiver la double authentification
            </Button>
          ))}

        <p className="text-slate-600">
          Appareil perdu ? Un super administrateur peut réinitialiser votre 2FA depuis la page Utilisateurs.
        </p>
      </div>
    </Card>
  );
}
