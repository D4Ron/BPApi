import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, type FormEvent, type ReactNode, useContext, useState } from 'react';
import { ApiError, api, type Me, setCsrfToken } from './api.ts';
import { Button, Card, ErrorBox, Field, Input, Loading, Secret } from './ui.tsx';

const MeContext = createContext<Me | null>(null);
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error('useMe outside AuthGate');
  return me;
}

async function fetchMe(): Promise<Me | null> {
  try {
    const me = await api<Me>('GET', '/auth/me');
    setCsrfToken(me.csrfToken);
    return me;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
}

export function AuthGate({ children }: { children: ReactNode }) {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe, staleTime: 60_000 });
  if (me.isPending)
    return (
      <Centered>
        <Loading />
      </Centered>
    );
  if (me.error)
    return (
      <Centered>
        <ErrorBox error={me.error} />
      </Centered>
    );
  if (!me.data) return <LoginPage />;
  if (me.data.totpSetupRequired) return <TotpSetupPage email={me.data.email} />;
  return <MeContext.Provider value={me.data}>{children}</MeContext.Provider>;
}

const Centered = ({ children }: { children: ReactNode }) => (
  <main className="flex min-h-screen items-center justify-center p-4">
    <div className="w-full max-w-sm">{children}</div>
  </main>
);

function LoginPage() {
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needTotp, setNeedTotp] = useState(false);
  const login = useMutation({
    mutationFn: () => api<Me>('POST', '/auth/login', { email, password, ...(needTotp ? { totp } : {}) }),
    onSuccess: (me) => {
      setCsrfToken(me.csrfToken);
      qc.setQueryData(['me'], me);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'totp_required') setNeedTotp(true);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate();
  };
  const showError = login.error && !(login.error instanceof ApiError && login.error.code === 'totp_required');
  return (
    <Centered>
      <Card title="Bon Plan · Administration">
        <form onSubmit={submit} className="space-y-4">
          <Field label="E-mail">
            <Input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Mot de passe">
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {needTotp && (
            <Field label="Code de vérification" hint="Code à 6 chiffres de votre application d'authentification.">
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                required
                autoFocus
                value={totp}
                onChange={(e) => setTotp(e.target.value)}
              />
            </Field>
          )}
          {showError && <ErrorBox error={login.error} />}
          <Button type="submit" className="w-full" disabled={login.isPending}>
            Se connecter
          </Button>
        </form>
      </Card>
    </Centered>
  );
}

function TotpSetupPage({ email }: { email: string }) {
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const setup = useMutation({
    mutationFn: () => api<{ secret: string; otpauthUrl: string }>('POST', '/auth/totp/setup'),
  });
  const enable = useMutation({
    mutationFn: () => api('POST', '/auth/totp/enable', { code }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });
  return (
    <Centered>
      <Card title="Double authentification obligatoire">
        <div className="space-y-4 text-sm">
          <p>
            Les super administrateurs doivent activer la double authentification (TOTP) avant de continuer. Compte :{' '}
            <strong>{email}</strong>.
          </p>
          {!setup.data ? (
            <Button onClick={() => setup.mutate()} disabled={setup.isPending}>
              Générer la clé
            </Button>
          ) : (
            <>
              <Secret
                value={setup.data.secret}
                note="Ajoutez cette clé dans votre application (Google Authenticator, 1Password, Aegis…), saisie manuelle."
              />
              <p className="break-all text-xs text-slate-500">{setup.data.otpauthUrl}</p>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  enable.mutate();
                }}
              >
                <Field label="Premier code affiché par l'application">
                  <Input
                    inputMode="numeric"
                    pattern="\d{6}"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </Field>
                <Button type="submit" disabled={enable.isPending}>
                  Activer
                </Button>
              </form>
            </>
          )}
          <ErrorBox error={setup.error ?? enable.error} />
          <LogoutButton />
        </div>
      </Card>
    </Centered>
  );
}

export function LogoutButton() {
  const qc = useQueryClient();
  const logout = useMutation({
    mutationFn: () => api('POST', '/auth/logout'),
    onSettled: () => qc.setQueryData(['me'], null),
  });
  return (
    <Button variant="ghost" onClick={() => logout.mutate()}>
      Se déconnecter
    </Button>
  );
}
