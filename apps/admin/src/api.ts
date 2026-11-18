/** Thin client for /v1/admin: same-origin session cookie + CSRF header on every mutation. */
import type { Admin } from '@kapi/bonplan-contracts';

let csrfToken = '';
export const setCsrfToken = (t: string) => {
  csrfToken = t;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly errors: { path: string; message: string }[];
  constructor(
    status: number,
    problem: { detail?: string; code?: string; errors?: { path: string; message: string }[] },
  ) {
    super(problem.detail ?? `Erreur ${status}`);
    this.status = status;
    this.code = problem.code;
    this.errors = problem.errors ?? [];
  }
}

export async function api<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const isForm = body instanceof FormData;
  const headers: Record<string, string> = {};
  if (body !== undefined && !isForm) headers['content-type'] = 'application/json';
  if (method !== 'GET') headers['x-csrf-token'] = csrfToken;
  const res = await fetch(`/v1/admin${path}`, {
    method,
    credentials: 'same-origin',
    headers,
    body: isForm ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  return (await res.json()) as T;
}

export type Me = Admin.Me;
export type Site = Admin.AdminSite;
export type Section = Admin.AdminSection;
export type ModuleInfo = Admin.AdminModule;
export type User = Admin.AdminUser;
export type ApiKey = Admin.AdminApiKey;
export type Promotion = Admin.AdminPromotion;
export type Asset = Admin.AdminAsset;
export type Article = Admin.AdminArticle;
export type Tender = Admin.AdminTender;

export const statusLabels: Record<string, string> = {
  draft: 'Brouillon',
  in_review: 'En relecture',
  published: 'Publiée',
  archived: 'Archivée',
};

export const phaseLabels: Record<string, string> = {
  open: 'Ouvert',
  evaluating: 'En évaluation',
  closed: 'Clôturé',
  awarded: 'Attribué',
  cancelled: 'Annulé',
};

/** ISO → value for <input type="datetime-local"> (local time). */
export function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
