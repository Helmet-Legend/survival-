import { langFromLocale, setLang, tr } from '../../src/i18n';
import { EN } from '../../src/i18n/en';

afterEach(() => setLang('fr'));

describe('tr', () => {
  it('leaves French untouched', () => {
    expect(tr('Réglages')).toBe('Réglages');
  });

  it('translates exact texts and keeps outer spaces', () => {
    setLang('en');
    expect(tr('Verrouiller maintenant')).toBe('Lock now');
    expect(tr(' Verrouiller maintenant ')).toBe(' Lock now ');
  });

  it('fills templates and translates nested values', () => {
    setLang('en');
    expect(tr('Ma position : 48.85, 2.35')).toBe('My position: 48.85, 2.35');
    expect(tr('Prix de « Riz » : saisissez un montant en euros.')).toBe(
      'Price of “Rice”: enter an amount in euros.',
    );
  });

  it('handles irregular plurals', () => {
    setLang('en');
    expect(tr('1 boîte')).toBe('1 box');
    expect(tr('3 boîtes')).toBe('3 boxes');
  });

  it('keeps unknown texts (user input) as typed', () => {
    setLang('en');
    expect(tr('Bocal de confiture de Mamie')).toBe(
      'Bocal de confiture de Mamie',
    );
  });

  it('dictionary templates use only placeholders present in French', () => {
    for (const [fr, en] of Object.entries(EN)) {
      const inFr = new Set(fr.match(/\{\d+\}/g) ?? []);
      for (const ph of en.match(/\{\d+\}/g) ?? []) {
        expect([fr, ph, inFr.has(ph)]).toEqual([fr, ph, true]);
      }
    }
  });
});

describe('langFromLocale', () => {
  it('picks French only for a French phone', () => {
    expect(langFromLocale('fr-FR')).toBe('fr');
    expect(langFromLocale('fr_BE')).toBe('fr');
    expect(langFromLocale('en-US')).toBe('en');
    expect(langFromLocale('de-DE')).toBe('en');
    expect(langFromLocale(null)).toBe('en');
  });
});
