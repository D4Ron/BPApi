/** French labels and icons for audit-log actions (dashboard feed and audit page). */
import {
  Bug,
  Clock,
  Globe,
  Image,
  KeyRound,
  LayoutList,
  LogIn,
  type LucideIcon,
  Megaphone,
  Newspaper,
  Puzzle,
  ShieldCheck,
  ShieldOff,
  UserCog,
  Webhook,
} from 'lucide-react';

export type Tone = 'brand' | 'green' | 'amber' | 'slate' | 'red' | 'navy';

export const AUDIT_ACTIONS: Record<string, [string, LucideIcon, Tone]> = {
  'auth.login': ['Connexion', LogIn, 'slate'],
  'auth.totp_enabled': ['Double authentification activée', ShieldCheck, 'green'],
  'auth.totp_disabled': ['Double authentification désactivée', ShieldOff, 'amber'],
  'auth.password_changed': ['Mot de passe changé', KeyRound, 'slate'],
  'promotion.create': ['Promotion créée', Megaphone, 'brand'],
  'promotion.update': ['Promotion modifiée', Megaphone, 'brand'],
  'promotion.delete': ['Promotion supprimée', Megaphone, 'red'],
  'article.create': ['Article créé', Newspaper, 'brand'],
  'article.update': ['Article modifié', Newspaper, 'brand'],
  'article.delete': ['Article supprimé', Newspaper, 'red'],
  'article.ingest': ['Article reçu par l’API', Newspaper, 'amber'],
  'article.ingest_update': ['Article mis à jour par l’API', Newspaper, 'amber'],
  'article.ingest_archive': ['Article archivé par l’API', Newspaper, 'slate'],
  'article.approve': ['Article approuvé', ShieldCheck, 'green'],
  'article.reject': ['Article rejeté', ShieldCheck, 'red'],
  'asset.upload': ['Fichier téléversé', Image, 'brand'],
  'asset.ingest': ['Image reçue par l’API', Image, 'amber'],
  'asset.rejected_infected': ['Fichier refusé par l’antivirus', Bug, 'red'],
  'site.create': ['Site créé', Globe, 'brand'],
  'site.update': ['Site modifié', Globe, 'brand'],
  'site.webhook_secret_rotated': ['Secret de webhook régénéré', Webhook, 'amber'],
  'section.create': ['Section créée', LayoutList, 'brand'],
  'section.update': ['Section modifiée', LayoutList, 'brand'],
  'section.delete': ['Section supprimée', LayoutList, 'red'],
  'module.enable': ['Module activé', Puzzle, 'green'],
  'module.disable': ['Module désactivé', Puzzle, 'red'],
  'module.settings': ['Réglages de module modifiés', Puzzle, 'brand'],
  'api_key.create': ['Clé API créée', KeyRound, 'brand'],
  'api_key.revoke': ['Clé API révoquée', KeyRound, 'red'],
  'user.create': ['Utilisateur créé', UserCog, 'brand'],
  'user.update': ['Utilisateur modifié', UserCog, 'brand'],
  'user.totp_reset': ['2FA réinitialisée', UserCog, 'amber'],
};

export const auditAction = (action: string): [string, LucideIcon, Tone] =>
  AUDIT_ACTIONS[action] ?? [action, Clock, 'slate'];
