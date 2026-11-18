import { describe, expect, it } from 'vitest';
import { parseDeadline } from '../deadline.ts';
import { excerptOf, toMarkdown } from '../lib.ts';

describe('atogo deadlines', () => {
  const warnings: string[] = [];
  const parse = (s: string) => parseDeadline(s, (m) => warnings.push(m))?.toISOString() ?? null;

  it('maps open-ended and known formats to end of day UTC', () => {
    expect(parse('Ouvert')).toBeNull();
    expect(parse('  ouvert ')).toBeNull();
    expect(parse('2026-12-15')).toBe('2026-12-15T23:59:59.000Z');
    expect(parse('15/12/2026')).toBe('2026-12-15T23:59:59.000Z');
    expect(parse('1er décembre 2026')).toBe('2026-12-01T23:59:59.000Z');
    expect(parse('15 Août 2026')).toBe('2026-08-15T23:59:59.000Z');
    expect(warnings).toEqual([]);
  });

  it('logs anything else and treats it as open-ended', () => {
    expect(parse('fin du mois')).toBeNull();
    expect(parse('32/13/2026')).toBeNull();
    expect(warnings).toHaveLength(2);
  });
});

describe('text conversion', () => {
  it('turns textarea HTML into Markdown paragraphs and builds an excerpt', () => {
    expect(toMarkdown('<p>Un</p><p>Deux<br>trois</p>')).toBe('Un\n\nDeux\ntrois');
    expect(toMarkdown('')).toBeNull();
    expect(excerptOf('## Titre\n\n**gras** texte', 10)).toBe('Titre gra…');
  });
});
