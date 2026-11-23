import { describe, expect, it } from 'vitest';
import { excerptOf, toMarkdown } from '../lib.ts';

describe('text conversion', () => {
  it('turns textarea HTML into Markdown paragraphs and builds an excerpt', () => {
    expect(toMarkdown('<p>Un</p><p>Deux<br>trois</p>')).toBe('Un\n\nDeux\ntrois');
    expect(toMarkdown('')).toBeNull();
    expect(excerptOf('## Titre\n\n**gras** texte', 10)).toBe('Titre gra…');
  });
});
