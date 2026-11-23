import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, LogOut, Mail, ShieldCheck, Smartphone } from 'lucide-react';
import { createContext, type FormEvent, type ReactNode, useContext, useState } from 'react';
import { ApiError, api, IS_DEMO, type Me, setCsrfToken } from './api.ts';
import { Brand } from './brand.tsx';
import { Button, ErrorBox, Field, Input, Secret } from './ui.tsx';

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
  if (me.isPending) return <Splash />;
  if (me.error)
    return (
      <AuthShell title="Service indisponible" subtitle="L'API ne répond pas pour le moment.">
        <ErrorBox error={me.error} />
      </AuthShell>
    );
  if (!me.data) return <LoginPage />;
  if (me.data.totpSetupRequired) return <TotpSetupPage email={me.data.email} />;
  return <MeContext.Provider value={me.data}>{children}</MeContext.Provider>;
}

const Splash = () => (
  <div className="flex min-h-screen items-center justify-center bg-navy-900">
    <div className="animate-scale-in">
      <Brand />
    </div>
  </div>
);

/**
 * Sign-in layout: one centred card on an office photo (public/login-bg.webp, from Pexels;
 * replace that file to change the picture), under a light navy veil so the text stays readable.
 */
function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main
      className="relative flex min-h-screen items-center justify-center bg-navy-900 bg-cover bg-center px-4 py-12"
      style={{ backgroundImage: `url(${import.meta.env.BASE_URL}login-bg.webp)` }}
    >
      <div className="absolute inset-0 bg-gradient-to-b from-navy-950/40 via-navy-950/25 to-navy-950/50" />
      <div className="relative w-full max-w-md animate-fade-up">
        <div className="mb-6 flex justify-center">
          <div className="rounded-2xl bg-navy-950/55 px-4 py-2.5 shadow-lg ring-1 ring-white/10 backdrop-blur-md">
            <Brand />
          </div>
        </div>
        <div className="rounded-2xl bg-white p-8 shadow-2xl shadow-navy-950/30">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
        <p className="mx-auto mt-6 flex w-fit items-center justify-center gap-2 rounded-full whitespace-nowrap bg-navy-950/55 px-4 py-1.5 text-xs text-white/90 ring-1 ring-white/10 backdrop-blur-md">
          <ShieldCheck className="size-4" aria-hidden />
          Connexion chiffrée · double authentification
        </p>
      </div>
    </main>
  );
}

function LoginPage() {
  const qc = useQueryClient();
  const [email, setEmail] = useState(IS_DEMO ? 'demo@oseor.tg' : '');
  const [password, setPassword] = useState(IS_DEMO ? 'demo' : '');
  const [showPw, setShowPw] = useState(false);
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
    <AuthShell
      title="Connexion"
      subtitle={
        IS_DEMO ? 'Version de démonstration : cliquez sur « Se connecter ».' : "Accédez à l'administration Bon Plan."
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <Field label="Adresse e-mail">
          <Input
            icon={Mail}
            type="email"
            autoComplete="username"
            placeholder="prenom.nom@oseor.tg"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="py-3"
          />
        </Field>
        <Field label="Mot de passe">
          <div className="relative">
            <Input
              icon={Lock}
              type={showPw ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="py-3 pr-11"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              className="absolute top-1/2 right-3 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition hover:text-slate-700"
              aria-label={showPw ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            >
              {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>
        {needTotp && (
          <div className="animate-fade-up">
            <Field label="Code de vérification" hint="Code à 6 chiffres de votre application d'authentification.">
              <Input
                icon={Smartphone}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                required
                autoFocus
                value={totp}
                onChange={(e) => setTotp(e.target.value)}
                className="py-3 tracking-[0.4em]"
              />
            </Field>
          </div>
        )}
        {showError && <ErrorBox error={login.error} />}
        <Button type="submit" className="group w-full py-3 text-base" disabled={login.isPending}>
          {login.isPending ? 'Connexion…' : 'Se connecter'}
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
        </Button>
      </form>
    </AuthShell>
  );
}

/** Shown only when the server requires 2FA (ADMIN_TOTP_REQUIRED) and this account has none yet. */
function TotpSetupPage({ email }: { email: string }) {
  return (
    <AuthShell
      title="Double authentification"
      subtitle={`Obligatoire pour les super administrateurs. Compte : ${email}`}
    >
      <div className="space-y-5 text-sm">
        <TotpEnrolment />
        <LogoutButton />
      </div>
    </AuthShell>
  );
}

/** Generate a key, add it to an authenticator app, confirm with a first code. Refreshes `me` when done. */
export function TotpEnrolment({ submitLabel = 'Activer et continuer' }: { submitLabel?: string }) {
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
    <div className="space-y-5 text-sm">
      <ol className="space-y-3">
        {[
          'Générez une clé et ajoutez-la dans votre application (Google Authenticator, 1Password, Aegis…).',
          'Saisissez le premier code à 6 chiffres affiché par l’application.',
        ].map((t, i) => (
          <li key={t} className="flex gap-3 text-slate-600">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700 ring-1 ring-brand-100">
              {i + 1}
            </span>
            {t}
          </li>
        ))}
      </ol>
      {!setup.data ? (
        <Button icon={KeyRound} onClick={() => setup.mutate()} disabled={setup.isPending} className="w-full py-3">
          Générer la clé
        </Button>
      ) : (
        <div className="space-y-4 animate-fade-up">
          <Secret value={setup.data.secret} note="Clé à saisir manuellement dans votre application." />
          <p className="text-xs break-all text-slate-400">{setup.data.otpauthUrl}</p>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              enable.mutate();
            }}
          >
            <Field label="Premier code affiché par l'application">
              <Input
                icon={Smartphone}
                inputMode="numeric"
                pattern="\d{6}"
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="py-3 tracking-[0.4em]"
              />
            </Field>
            <Button type="submit" disabled={enable.isPending} className="w-full py-3">
              {submitLabel} <ArrowRight className="size-4" aria-hidden />
            </Button>
          </form>
        </div>
      )}
      <ErrorBox error={setup.error ?? enable.error} />
    </div>
  );
}

export function LogoutButton() {
  const qc = useQueryClient();
  const logout = useMutation({
    mutationFn: () => api('POST', '/auth/logout'),
    onSettled: () => qc.setQueryData(['me'], null),
  });
  return (
    <Button variant="ghost" icon={LogOut} onClick={() => logout.mutate()}>
      Se déconnecter
    </Button>
  );
}
