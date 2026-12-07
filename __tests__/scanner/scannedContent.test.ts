import { scannedContent } from '../../src/ui/screens/ScanScreen';

describe('scannedContent', () => {
  it('lit la contenance dans la base produits, dans l’unité de la fiche', () => {
    expect(scannedContent({ netValue: 8, netUnit: 'L' }, 'L')).toBe(8);
    expect(scannedContent({ netValue: 1500, netUnit: 'mL' }, 'L')).toBe(1.5);
    expect(scannedContent({ netValue: 500, netUnit: 'g' }, 'kg')).toBe(0.5);
  });

  it('sinon, la lit dans l’étiquette ou le nom', () => {
    expect(scannedContent({ name: 'Cristaline bonbonne 8L' }, 'L')).toBe(8);
    expect(scannedContent({ quantityLabel: '6 x 1,5 l' }, 'L')).toBe(1.5);
    expect(scannedContent({ quantityLabel: '75 cl' }, 'mL')).toBe(750);
  });

  it('ignore une unité incompatible ou absente', () => {
    expect(scannedContent({ name: 'Riz 1 kg' }, 'L')).toBeNull();
    expect(scannedContent({ name: 'Eau de source' }, 'L')).toBeNull();
    expect(scannedContent({ name: 'Piles 8L' }, 'unit')).toBeNull();
  });
});
