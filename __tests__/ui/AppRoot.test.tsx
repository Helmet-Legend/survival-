/**
 * Tests d'intégration de l'interface : l'application complète est rendue
 * sur le vrai moteur SQLite (node:sqlite) ; seuls les modules natifs
 * (SQLCipher, Keychain, Argon2 natif) sont simulés.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import React from 'react';
import {
  AppState,
  Clipboard,
  Linking,
  Share,
  type AppStateStatus,
} from 'react-native';

import { BUNDLED_GUIDES, GUIDE_FOLDERS } from '../../src/content/guides';
import { VaultKeyManager } from '../../src/crypto/VaultKeyManager';
import {
  ArmoryRepository,
  BoxRepository,
  InventoryRepository,
  seedDecoyInventory,
} from '../../src/inventory';
import { addDays, localToday } from '../../src/lib/dates';
import { linkBarcode } from '../../src/scanner/products';
import { whileAway, type PhotoSource } from '../../src/photo/photoSource';
import { randomBytes } from 'crypto';

import { prepareDatabase } from '../../src/db/connection';
import { hostInvite } from '../../src/sync';
import { setLang } from '../../src/i18n';
import { AppRoot } from '../../src/ui/AppRoot';
import { pressBack } from '../../src/ui/useBackHandler';
import * as QrModule from '../../src/ui/components/QrCode';
import { NodeSqliteDb } from '../db/sqlite';
import { FakeWifi } from '../sync/fakeNetwork';
import { createVault, type VaultContent } from '../../src/vault';
import {
  JsArgon2,
  MemoryStore,
  SeededRandom,
  TEST_ARGON2_PARAMS,
} from '../crypto/fakes';
import { SqliteFakeDriver, type SqliteVaultDb } from '../db/sqlite';

jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

const MASTER = '482915';
const DURESS = '730264';

const content: VaultContent = {
  guides: BUNDLED_GUIDES,
  seedDecoy: db => seedDecoyInventory(db, { random: new SeededRandom(3) }),
};

function makeManager() {
  const store = new MemoryStore();
  const manager = new VaultKeyManager<SqliteVaultDb>({
    argon2: new JsArgon2(),
    random: new SeededRandom(11),
    store,
    driver: new SqliteFakeDriver(),
    argon2Params: TEST_ARGON2_PARAMS,
  });
  return { manager, store };
}

/** Coffre existant avec un petit inventaire réel. */
async function existingVault() {
  const ctx = makeManager();
  const db = await createVault(ctx.manager, content, {
    masterPin: MASTER,
    duressPin: DURESS,
  });
  const repo = new InventoryRepository(db);
  await repo.createItem(
    { name: 'Eau en bidons', category: 'water', unit: 'L', isCritical: true },
    { quantity: 30 },
  );
  await repo.createItem(
    { name: 'Riz', category: 'food', unit: 'kg', caloriesPerUnit: 3600 },
    { quantity: 10 }, // 36 000 kcal : 18 jours, l'eau reste limitante
  );
  db.close();
  return ctx;
}

async function typePin(pin: string) {
  for (const digit of pin) {
    await fireEvent.press(screen.getByLabelText(`Chiffre ${digit}`));
  }
  await fireEvent.press(screen.getByLabelText('Valider'));
}

/** Ouvre la section « Plus de détails » d'une fiche, si elle est repliée. */
async function openDetails() {
  const more = screen.queryByLabelText('Plus de détails');
  if (more) {
    await fireEvent.press(more);
  }
}

/** Choisit une valeur d'un champ à choix (pastilles ou liste déroulante). */
async function pick(field: string, option: string) {
  const escaped = field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const dropdown = screen.queryByLabelText(new RegExp(`^${escaped} : `));
  if (dropdown) {
    await fireEvent.press(dropdown);
    await fireEvent.press(await screen.findByRole('radio', { name: option }));
    return;
  }
  if (screen.queryByLabelText(field) === null) {
    await openDetails();
  }
  await fireEvent.press(
    within(screen.getByLabelText(field)).getByRole('radio', { name: option }),
  );
}

/** Choisit l'unité de la quantité. */
async function unit(option: string) {
  await pick('Unité (Quantité)', option);
}

async function unlockWith(pin: string) {
  await screen.findByText('Saisissez votre code');
  await typePin(pin);
}

/** Capture le gestionnaire AppState enregistré par l'application. */
function captureAppState() {
  const handlers: Array<(state: AppStateStatus) => void> = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, handler) => {
    handlers.push(handler as (state: AppStateStatus) => void);
    return { remove: jest.fn() } as never;
  });
  const emit = (state: AppStateStatus) =>
    act(() => handlers.forEach(h => h(state)));
  /** Sans act(), pour un appel déjà englobé (ex. pendant un fireEvent). */
  emit.raw = (state: AppStateStatus) => handlers.forEach(h => h(state));
  return emit;
}

afterEach(() => {
  jest.restoreAllMocks();
});

// Le premier rendu charge toute l'application : sur une machine d'intégration
// chargée, il peut dépasser les 5 s par défaut (0,8 s en local).
jest.setTimeout(30000);

describe('premier lancement', () => {
  it('crée le coffre avec code maître et code de contrainte', async () => {
    const { manager } = makeManager();
    await render(<AppRoot manager={manager} content={content} />);

    await fireEvent.press(await screen.findByText('Choisir mon code'));
    await typePin(MASTER);
    expect(screen.getByText('Saisissez à nouveau le code maître')).toBeTruthy();
    await typePin(MASTER);
    await fireEvent.press(
      await screen.findByText('Définir un code de contrainte'),
    );
    await typePin(DURESS);
    await typePin(DURESS);

    expect(await screen.findByText('Autonomie du foyer')).toBeTruthy();
    expect((await manager.getStatus()).kind).toBe('ready');
  });

  it('permet de réessayer si la création du coffre échoue', async () => {
    const { manager } = makeManager();
    let failures = 1;
    const flaky: VaultContent = {
      ...content,
      seedDecoy: async db => {
        if (failures-- > 0) {
          throw new Error('Échec simulé');
        }
        await content.seedDecoy?.(db);
      },
    };
    await render(<AppRoot manager={manager} content={flaky} />);
    await fireEvent.press(await screen.findByText('Choisir mon code'));
    await typePin(MASTER);
    await typePin(MASTER);
    await fireEvent.press(
      await screen.findByText('Définir un code de contrainte'),
    );
    await typePin(DURESS);
    await typePin(DURESS);
    expect(await screen.findByText('Échec simulé')).toBeTruthy();
    expect((await manager.getStatus()).kind).toBe('uninitialized');

    await fireEvent.press(screen.getByText('Définir un code de contrainte'));
    await typePin(DURESS);
    await typePin(DURESS);
    expect(await screen.findByText('Autonomie du foyer')).toBeTruthy();
    expect((await manager.getStatus()).kind).toBe('ready');
  });

  it('recommence si la confirmation diffère', async () => {
    const { manager } = makeManager();
    await render(<AppRoot manager={manager} content={content} />);
    await fireEvent.press(await screen.findByText('Choisir mon code'));
    await typePin(MASTER);
    await typePin('999999');
    expect(
      screen.getByText('Les deux saisies ne correspondent pas. Recommencez.'),
    ).toBeTruthy();
    expect(
      screen.getByText('Choisissez votre code maître (6 chiffres ou plus)'),
    ).toBeTruthy();
  });

  it('refuse un code trop court', async () => {
    const { manager } = makeManager();
    await render(<AppRoot manager={manager} content={content} />);
    await fireEvent.press(await screen.findByText('Choisir mon code'));
    await typePin('1234');
    expect(
      screen.getByText('Le code doit contenir au moins 6 caractères'),
    ).toBeTruthy();
  });

  it('permet de remettre le code de contrainte à plus tard', async () => {
    const { manager } = makeManager();
    await render(<AppRoot manager={manager} content={content} />);
    await fireEvent.press(await screen.findByText('Choisir mon code'));
    await typePin(MASTER);
    await typePin(MASTER);
    await fireEvent.press(await screen.findByText('Plus tard'));
    expect(await screen.findByText('Autonomie du foyer')).toBeTruthy();
  });
});

describe('déverrouillage', () => {
  it('ouvre le vrai coffre avec le code maître', async () => {
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await unlockWith(MASTER);

    expect(await screen.findByText('Autonomie du foyer')).toBeTruthy();
    // 30 L pour 1 personne à 3 L/j.
    expect(screen.getByLabelText('10 jours')).toBeTruthy();
  });

  it('ouvre le leurre avec le code de contrainte, sans différence visible', async () => {
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await unlockWith(DURESS);
    await screen.findByText('Autonomie du foyer');

    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Eau' }));
    expect(await screen.findByText('Eau minérale')).toBeTruthy();
    expect(screen.queryByText('Eau en bidons')).toBeNull();
    expect(screen.queryByText(/contrainte|leurre/i)).toBeNull();
  });

  it('refuse un faux code puis bloque après cinq essais', async () => {
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await unlockWith('111112');
    expect(await screen.findByText('Code incorrect')).toBeTruthy();

    for (let i = 0; i < 4; i++) {
      await typePin('111112');
    }
    expect(
      await screen.findByText(/Trop d’essais\. Réessayez dans \d+ s\./),
    ).toBeTruthy();
    expect(screen.getByLabelText('Chiffre 4')).toBeDisabled();
  });

  it('reprend un blocage en cours au démarrage', async () => {
    const { manager } = await existingVault();
    for (let i = 0; i < 5; i++) {
      await manager.unlock('111112').catch(() => undefined);
    }
    await render(<AppRoot manager={manager} content={content} />);
    expect(await screen.findByText(/Trop d’essais/)).toBeTruthy();
  });
});

describe('cycle de vie', () => {
  it('verrouille après 40 secondes en arrière-plan', async () => {
    const emit = captureAppState();
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    const now = jest.spyOn(Date, 'now');
    const start = 1_800_000_000_000;

    await emit('inactive');
    expect(screen.getByTestId('privacy-cover')).toBeTruthy();

    // Retour au bout de 30 secondes : toujours ouvert.
    now.mockReturnValue(start);
    await emit('background');
    now.mockReturnValue(start + 30_000);
    await emit('active');
    expect(screen.getByText('Autonomie du foyer')).toBeTruthy();
    expect(screen.queryByTestId('privacy-cover')).toBeNull();

    // Au-delà de 40 secondes : verrouillé au retour.
    await emit('background');
    now.mockReturnValue(start + 30_000 + 41_000);
    await emit('active');
    expect(
      await screen.findByText(
        'Coffre verrouillé : plus de 40 secondes hors de Fenrir.',
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId('privacy-cover')).toBeNull();
    now.mockRestore();
  });

  it('verrouille seul après 40 secondes, même sans retour', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const emit = captureAppState();
      const { manager } = await existingVault();
      await render(<AppRoot manager={manager} content={content} />);
      await unlockWith(MASTER);
      await screen.findByText('Autonomie du foyer');
      await emit('background');
      await act(() => jest.advanceTimersByTime(39_000));
      expect(screen.queryByText('Saisissez votre code')).toBeNull();
      await act(() => jest.advanceTimersByTime(2_000));
      expect(await screen.findByText('Saisissez votre code')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('verrouille sur demande', async () => {
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await unlockWith(MASTER);
    await fireEvent.press(await screen.findByLabelText('Verrouiller'));
    expect(await screen.findByText('Saisissez votre code')).toBeTruthy();
  });

  it('garde le coffre ouvert 2 minutes pendant un appel lancé depuis l’Urgence', async () => {
    const emit = captureAppState();
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await unlockWith(MASTER);
    await fireEvent.press(
      await screen.findByLabelText('SOS : ouvrir l’écran Urgence'),
    );
    expect(
      screen.getByText(/Il se verrouille après 2 minutes hors de Fenrir/),
    ).toBeTruthy();
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const now = jest.spyOn(Date, 'now');
    const start = 1_800_000_000_000;

    // Retour au bout d'une minute : toujours ouvert, sur l'écran Urgence.
    now.mockReturnValue(start);
    await fireEvent.press(
      screen.getByLabelText('Appeler le 112, Urgences (toute l’Europe)'),
    );
    await emit('background');
    now.mockReturnValue(start + 60_000);
    await emit('active');
    expect(screen.getByLabelText('Appeler le 15, SAMU')).toBeTruthy();
    expect(screen.queryByText('Saisissez votre code')).toBeNull();

    // Au-delà de 2 minutes : verrouillé au retour.
    await fireEvent.press(screen.getByLabelText('Appeler le 15, SAMU'));
    await emit('background');
    now.mockReturnValue(start + 60_000 + 121_000);
    await emit('active');
    expect(
      await screen.findByText(
        'Coffre verrouillé : plus de 2 minutes hors de Fenrir.',
      ),
    ).toBeTruthy();

    // Sortie ordinaire, sans appel : 40 secondes seulement.
    open.mockRestore();
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    now.mockReturnValue(start + 400_000);
    await emit('background');
    now.mockReturnValue(start + 400_000 + 60_000);
    await emit('active');
    expect(
      await screen.findByText(
        'Coffre verrouillé : plus de 40 secondes hors de Fenrir.',
      ),
    ).toBeTruthy();
    now.mockRestore();
  });

  it('montre une bulle d’aide une fois par écran, et la rouvre sur demande', async () => {
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await unlockWith(MASTER);
    expect(
      await screen.findByText(/^Combien de jours votre foyer tient/),
    ).toBeTruthy();
    // Déjà ouverte : pas de « ? » dans l'en-tête.
    expect(screen.queryByLabelText('Afficher l’aide de cet écran')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Compris : fermer l’aide'));
    expect(screen.queryByText(/^Combien de jours votre foyer/)).toBeNull();

    // Chaque écran a la sienne.
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    expect(
      await screen.findByText(/^Tout ce que vous avez, rangé par catégorie/),
    ).toBeTruthy();

    // Retour à l'accueil : la bulle vue ne revient pas, « ? » la rouvre.
    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    await fireEvent.press(
      await screen.findByLabelText('Afficher l’aide de cet écran'),
    );
    expect(
      await screen.findByText(/^Combien de jours votre foyer/),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Compris : fermer l’aide'));

    // Gardé dans le coffre après un verrouillage.
    await fireEvent.press(screen.getByLabelText('Verrouiller'));
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    expect(screen.queryByText(/^Combien de jours votre foyer/)).toBeNull();

    // Les Réglages les font toutes revenir.
    await fireEvent.press(screen.getByLabelText('Réglages'));
    await fireEvent.press(await screen.findByText('Revoir les bulles d’aide'));
    expect(
      await screen.findByText(
        'Les bulles réapparaîtront à l’ouverture de chaque écran.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    expect(
      await screen.findByText(/^Combien de jours votre foyer/),
    ).toBeTruthy();
  });

  it('affiche la batterie du téléphone sur l’accueil et ses conseils', async () => {
    const { manager } = await existingVault();
    await render(
      <AppRoot
        manager={manager}
        content={content}
        battery={{
          available: true,
          read: async () => ({ level: 15, charging: false }),
        }}
      />,
    );
    await unlockWith(MASTER);
    expect(await screen.findByText('Téléphone · 15 %')).toBeTruthy();
    expect(screen.getByText('Faible : économisez la batterie')).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText(
        'Batterie du téléphone : 15 %, Faible : économisez la batterie. Voir les conseils',
      ),
    );
    expect(await screen.findByText('Pour économiser')).toBeTruthy();
    expect(screen.getByText('Pour recharger · dans vos stocks')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Fermer'));
    await waitFor(() =>
      expect(screen.queryByText('Pour économiser')).toBeNull(),
    );
  });

  it('masque la batterie quand le téléphone ne la donne pas', async () => {
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    expect(screen.queryByText(/^Téléphone · /)).toBeNull();
  });

  it('ouvre l’Urgence sans code depuis l’écran de verrouillage', async () => {
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await screen.findByText('Saisissez votre code');
    await fireEvent.press(screen.getByText('Urgence sans code'));
    expect(await screen.findByText(/Aucune donnée du coffre/)).toBeTruthy();
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await fireEvent.press(
      screen.getByLabelText('Appeler le 112, Urgences (toute l’Europe)'),
    );
    expect(open).toHaveBeenCalledWith('tel:112');
    open.mockRestore();
    // Rien du coffre : ni plan familial, ni kit, ni alertes, ni bulle d'aide.
    expect(screen.queryByText('À quoi sert cet écran ?')).toBeNull();
    expect(screen.queryByText('Plan familial')).toBeNull();
    expect(screen.queryByLabelText('Ouvrir le kit et matériel')).toBeNull();
    // Les fiches réflexes se lisent sans coffre.
    await fireEvent.press(screen.getByText('Arrêt cardiaque'));
    expect(
      await screen.findByText('Arrêt cardiaque : massage et défibrillateur'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Retour à l’urgence'));
    await fireEvent.press(await screen.findByLabelText('Retour au code'));
    expect(await screen.findByText('Saisissez votre code')).toBeTruthy();
  });

  it('autorise les captures d’écran depuis les réglages', async () => {
    const ctx = await existingVault();
    let allowed = false;
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        screenCapture={{
          available: true,
          isAllowed: async () => allowed,
          setAllowed: async value => {
            allowed = value;
          },
        }}
      />,
    );
    await unlockWith(MASTER);
    await fireEvent.press(await screen.findByLabelText('Réglages'));
    const toggle = await screen.findByLabelText(
      'Autoriser les captures d’écran',
    );
    expect(toggle.props.value).toBe(false);
    expect(screen.getByText(/l’écran apparaît noir/)).toBeTruthy();

    await fireEvent(toggle, 'valueChange', true);
    expect(allowed).toBe(true);
    expect(await screen.findByText(/Captures autorisées/)).toBeTruthy();
  });

  it('ouvre l’écran Urgence : appels, position GPS, SMS et fiches', async () => {
    const ctx = await existingVault();
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        location={{
          available: true,
          getPosition: async () => ({
            latitude: 45.83265,
            longitude: 6.86518,
            accuracy: 8,
            stale: false,
          }),
        }}
      />,
    );
    await unlockWith(MASTER);
    await fireEvent.press(
      await screen.findByLabelText('SOS : ouvrir l’écran Urgence'),
    );
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

    await fireEvent.press(
      screen.getByLabelText('Appeler le 112, Urgences (toute l’Europe)'),
    );
    expect(open).toHaveBeenCalledWith('tel:112');

    await fireEvent.press(screen.getByText('Localiser (GPS)'));
    expect(await screen.findByText('32T LR 34199 77670')).toBeTruthy();
    expect(screen.getByText('Précision ± 8 m')).toBeTruthy();
    await fireEvent.press(screen.getByText('Envoyer ma position par SMS'));
    const url = String(open.mock.calls[1][0]);
    expect(url.startsWith('sms:?body=')).toBe(true);
    expect(decodeURIComponent(url)).toContain(
      'Ma position : 45.83265, 6.86518 (± 8 m). MGRS 32T LR 34199 77670.',
    );

    // Plan familial : préparé depuis l'écran Urgence, puis joignable.
    await fireEvent.press(screen.getByText('Préparer le plan familial'));
    await fireEvent.press(await screen.findByText('Ajouter un contact'));
    await fireEvent.changeText(screen.getByLabelText('Nom'), 'Paul');
    await fireEvent.changeText(
      screen.getByLabelText('Téléphone'),
      '06 12 34 56 78',
    );
    await fireEvent(
      screen.getByLabelText('Contact 1 hors zone'),
      'valueChange',
      true,
    );
    await fireEvent.changeText(
      screen.getByLabelText('Près du domicile'),
      'Parking de l’école',
    );
    await fireEvent.press(screen.getByText('Enregistrer le plan'));
    expect(await screen.findByText('Plan familial enregistré.')).toBeTruthy();
    const share = jest.spyOn(Share, 'share').mockResolvedValue({
      action: Share.sharedAction,
      activityType: undefined,
    });
    await fireEvent.press(screen.getByText('Partager le plan'));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const shared = share.mock.calls[0][0] as { message: string };
    expect(shared.message).toContain('- Paul : 06 12 34 56 78 · hors zone');
    expect(shared.message).toContain('Près du domicile : Parking de l’école');
    share.mockRestore();
    await fireEvent.press(screen.getByLabelText('Retour à l’urgence'));
    expect(await screen.findByText('Parking de l’école')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Appeler Paul'));
    expect(open).toHaveBeenLastCalledWith('tel:0612345678');

    await fireEvent.press(screen.getByText('Arrêt cardiaque'));
    expect(
      (await screen.findAllByText(/massage cardiaque|compressions/i)).length,
    ).toBeGreaterThan(0);
    open.mockRestore();
  });

  it('rappelle de sauvegarder après 30 jours et oublie le rappel ensuite', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, {
      masterPin: MASTER,
      duressPin: DURESS,
    });
    await new InventoryRepository(db).createItem(
      { name: 'Riz', category: 'food', unit: 'kg', caloriesPerUnit: 3600 },
      { quantity: 10 },
    );
    await db.execute(
      `UPDATE inventory_items SET created_at = '${addDays(
        localToday(),
        -40,
      )}T08:00:00.000Z'`,
    );
    db.close();
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        files={{
          available: true,
          saveText: async () => true,
          openText: async () => null,
        }}
        backupCrypto={{
          engine: new JsArgon2(),
          random: new SeededRandom(7),
          params: TEST_ARGON2_PARAMS,
        }}
      />,
    );
    await unlockWith(MASTER);
    await fireEvent.press(
      await screen.findByLabelText(
        'Pensez à sauvegarder votre coffre. Ouvrir la sauvegarde',
      ),
    );
    expect(
      await screen.findByText('Aucune sauvegarde pour l’instant.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Exporter une sauvegarde'));
    for (const label of [
      'Mot de passe de la sauvegarde',
      'Confirmer le mot de passe',
    ]) {
      await fireEvent.changeText(
        screen.getByLabelText(label),
        'phrase secrète',
      );
    }
    await fireEvent.press(screen.getByText('Chiffrer et enregistrer'));
    expect(
      await screen.findByText('Dernière sauvegarde : aujourd’hui'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Retour à l’accueil'));
    await screen.findByText('Autonomie du foyer');
    expect(screen.queryByText('Pensez à sauvegarder votre coffre')).toBeNull();
  });

  it('exporte une sauvegarde chiffrée puis la restaure', async () => {
    const ctx = await existingVault();
    const file: { saved: { name: string; text: string } | null } = {
      saved: null,
    };
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        files={{
          available: true,
          saveText: async (name, _mime, text) => {
            file.saved = { name, text };
            return true;
          },
          openText: async () => file.saved?.text ?? null,
        }}
        backupCrypto={{
          engine: new JsArgon2(),
          random: new SeededRandom(7),
          params: TEST_ARGON2_PARAMS,
        }}
      />,
    );
    await unlockWith(MASTER);
    await fireEvent.press(await screen.findByLabelText('Réglages'));
    await fireEvent.press(await screen.findByText('Exporter une sauvegarde'));
    await fireEvent.changeText(
      screen.getByLabelText('Mot de passe de la sauvegarde'),
      'court',
    );
    await fireEvent.press(screen.getByText('Chiffrer et enregistrer'));
    expect(await screen.findByText('Au moins 8 caractères')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Mot de passe de la sauvegarde'),
      'phrase secrète',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Confirmer le mot de passe'),
      'phrase secrète',
    );
    await fireEvent.press(screen.getByText('Chiffrer et enregistrer'));
    expect(await screen.findByText(/Sauvegarde enregistrée/)).toBeTruthy();
    expect(file.saved?.name).toMatch(
      /^fenrir-sauvegarde-\d{4}-\d{2}-\d{2}\.fenrir$/,
    );
    expect(file.saved?.text).not.toContain('Riz');

    // Le stock change, puis la sauvegarde est restaurée.
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Nourriture' }),
    );
    await fireEvent.press(await screen.findByLabelText('Riz, 10 kg'));
    await fireEvent.press(await screen.findByLabelText('Supprimer « Riz »'));
    await fireEvent.press(screen.getByLabelText('Oui, supprimer'));
    expect(await screen.findByText('« Riz » supprimé.')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Réglages'));
    await fireEvent.press(await screen.findByText('Restaurer une sauvegarde'));
    expect(await screen.findByText(/remplace tout le contenu/)).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Mot de passe de la sauvegarde'),
      'mauvais mot de passe',
    );
    await fireEvent.press(screen.getByText('Restaurer'));
    expect(await screen.findByText(/Mot de passe incorrect/)).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Mot de passe de la sauvegarde'),
      'phrase secrète',
    );
    await fireEvent.press(screen.getByText('Restaurer'));
    expect(await screen.findByText(/restaurée/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Nourriture' }),
    );
    expect(await screen.findByLabelText('Riz, 10 kg')).toBeTruthy();
  });

  it('active les rappels neutres et les met à jour au verrouillage', async () => {
    const ctx = await existingVault();
    const calls: Array<readonly number[] | 'cancel'> = [];
    let granted = false;
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        reminders={{
          available: true,
          requestPermission: async () => granted,
          schedule: async times => {
            calls.push(times);
          },
          cancelAll: async () => {
            calls.push('cancel');
          },
        }}
      />,
    );
    await unlockWith(MASTER);
    // Désactivés par défaut : l'ouverture du coffre n'en programme aucun.
    await waitFor(() => expect(calls).toEqual(['cancel']));
    await fireEvent.press(await screen.findByLabelText('Réglages'));
    const toggle = await screen.findByLabelText('Rappels de péremption');
    expect(toggle.props.value).toBe(false);
    expect(screen.getByText(/sans nom\s+d’article/)).toBeTruthy();

    // Autorisation refusée : rien n'est activé.
    await fireEvent(toggle, 'valueChange', true);
    expect(await screen.findByText(/Notifications refusées/)).toBeTruthy();
    expect(calls).toEqual(['cancel']);

    granted = true;
    await fireEvent(
      screen.getByLabelText('Rappels de péremption'),
      'valueChange',
      true,
    );
    // Aucune péremption datée : seul le rappel de sauvegarde est prévu.
    expect(
      await screen.findByText(/^1 rappel prévu, le prochain le/),
    ).toBeTruthy();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toHaveLength(1);

    await fireEvent.press(screen.getByLabelText('Verrouiller'));
    expect(await screen.findByText('Saisissez votre code')).toBeTruthy();
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]).toEqual(calls[1]);
  });

  it('masque le réglage des captures hors Android', async () => {
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await unlockWith(MASTER);
    await fireEvent.press(await screen.findByLabelText('Réglages'));
    await screen.findByText('Verrouiller maintenant');
    expect(
      screen.queryByLabelText('Autoriser les captures d’écran'),
    ).toBeNull();
  });

  it('réessaie sans rien effacer quand l’état du coffre se relit', async () => {
    const { manager, store } = await existingVault();
    const saved = store.value;
    store.value = '{corrompu';
    await render(<AppRoot manager={manager} content={content} />);
    expect(
      await screen.findByText('Le coffre ne peut pas être ouvert'),
    ).toBeTruthy();
    // Trousseau de nouveau lisible (erreur passagère) : le coffre est intact.
    store.value = saved;
    await fireEvent.press(screen.getByText('Réessayer'));
    expect(await screen.findByText('Saisissez votre code')).toBeTruthy();
    await unlockWith(MASTER);
    expect(await screen.findByText('Autonomie du foyer')).toBeTruthy();
  });

  it('propose d’effacer un coffre illisible', async () => {
    const { manager, store } = await existingVault();
    store.value = '{corrompu';
    await render(<AppRoot manager={manager} content={content} />);
    expect(
      await screen.findByText('Le coffre ne peut pas être ouvert'),
    ).toBeTruthy();

    await fireEvent.press(screen.getByText('Effacer le coffre…'));
    await fireEvent.press(screen.getByText('Effacer et recommencer'));
    expect(await screen.findByText('Créer votre coffre')).toBeTruthy();
  });
});

describe('signal SOS lumineux', () => {
  it('fait clignoter la lampe en SOS, puis l’éteint en quittant l’écran', async () => {
    const calls: Array<number[] | 'stop'> = [];
    const torch = {
      available: true,
      start: async (pattern: readonly number[]) => {
        calls.push([...pattern]);
      },
      stop: async () => {
        calls.push('stop');
      },
    };
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} torch={torch} />);
    await unlockWith(MASTER);
    await fireEvent.press(
      await screen.findByLabelText('SOS : ouvrir l’écran Urgence'),
    );
    await fireEvent.press(
      await screen.findByLabelText('Faire clignoter la lampe en SOS'),
    );
    expect(await screen.findByText('Arrêter le signal SOS')).toBeTruthy();
    expect(calls).toHaveLength(1);
    expect((calls[0] as number[]).slice(0, 2)).toEqual([250, 250]);

    await fireEvent.press(
      screen.getByLabelText('Arrêter le signal SOS de la lampe'),
    );
    expect(await screen.findByText('Signal SOS lumineux')).toBeTruthy();
    expect(calls).toEqual([calls[0], 'stop']);

    // Rallumé puis écran quitté : la lampe s'éteint d'elle-même.
    await fireEvent.press(
      screen.getByLabelText('Faire clignoter la lampe en SOS'),
    );
    await fireEvent.press(screen.getByLabelText('Verrouiller'));
    await screen.findByText('Saisissez votre code');
    expect(calls[calls.length - 1]).toBe('stop');
  });

  it('dit pourquoi la lampe ne s’allume pas', async () => {
    const torch = {
      available: true,
      start: async () => {
        throw new Error(
          'Lampe indisponible : l’appareil photo est peut-être utilisé.',
        );
      },
      stop: async () => undefined,
    };
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} torch={torch} />);
    await unlockWith(MASTER);
    await fireEvent.press(
      await screen.findByLabelText('SOS : ouvrir l’écran Urgence'),
    );
    await fireEvent.press(
      await screen.findByLabelText('Faire clignoter la lampe en SOS'),
    );
    expect(
      await screen.findByText(/appareil photo est peut-être utilisé/),
    ).toBeTruthy();
    expect(screen.getByText('Signal SOS lumineux')).toBeTruthy();
  });

  it('cache le bouton sans lampe', async () => {
    const { manager } = await existingVault();
    await render(<AppRoot manager={manager} content={content} />);
    await unlockWith(MASTER);
    await fireEvent.press(
      await screen.findByLabelText('SOS : ouvrir l’écran Urgence'),
    );
    await screen.findByText('Urgence');
    expect(screen.queryByText('Signal SOS lumineux')).toBeNull();
  });
});

describe('écrans', () => {
  async function openApp(
    extra: Partial<
      Pick<
        Parameters<typeof AppRoot>[0],
        'scanSource' | 'productFetch' | 'files' | 'alertFetch' | 'network'
      >
    > = {},
  ) {
    const ctx = await existingVault();
    await render(
      <AppRoot manager={ctx.manager} content={content} {...extra} />,
    );
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    return ctx;
  }

  it('rejoint un foyer en collant le code et affiche l’état du partage', async () => {
    const wifi = new FakeWifi();
    const owner = new NodeSqliteDb();
    await prepareDatabase(owner);
    await new InventoryRepository(owner).createItem(
      {
        name: 'Conserves de thon',
        category: 'food',
        unit: 'unit',
        caloriesPerUnit: 200,
      },
      { quantity: 4 },
    );
    const hosting = await hostInvite(
      { db: owner, random: { bytes: n => new Uint8Array(randomBytes(n)) } },
      wifi.phone('192.168.1.20'),
      { weapons: false, photos: false },
    );
    await openApp({ network: wifi.phone('192.168.1.21') });

    await fireEvent.press(screen.getByLabelText('Réglages'));
    await fireEvent.press(
      await screen.findByLabelText(
        'Ouvrir le partage du foyer avec un autre téléphone',
      ),
    );
    await fireEvent.press(
      await screen.findByLabelText(
        'Je rejoins un foyer. Scannez le code affiché par l’autre téléphone.',
      ),
    );
    await fireEvent.changeText(
      await screen.findByLabelText('Ou collez le code'),
      hosting.text,
    );
    await fireEvent.press(screen.getByLabelText('Rejoindre'));
    expect(await screen.findByText('Téléphones associés')).toBeTruthy();
    expect((await hosting.done).paired).toBe(true);
    // Le stock de l'autre téléphone est arrivé, le nôtre est parti.
    expect(
      (await new InventoryRepository(owner).listItems()).map(i => i.name),
    ).toEqual(expect.arrayContaining(['Conserves de thon', 'Riz']));

    await fireEvent.press(screen.getByLabelText('Terminé'));
    expect(await screen.findByText('Téléphone associé')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    expect(
      await screen.findByLabelText(
        /^Partage du foyer : synchronisé à l’instant/,
      ),
    ).toBeTruthy();
  });

  it('active les alertes et annonce une vigilance orange sur l’accueil', async () => {
    const calls: string[] = [];
    await openApp({
      alertFetch: async url => {
        calls.push(url);
        const body = url.includes('meteoalarm')
          ? {
              warnings: [
                {
                  alert: {
                    info: [
                      {
                        language: 'fr-FR',
                        parameter: [
                          { valueName: 'awareness_level', value: '3; orange' },
                          {
                            valueName: 'awareness_type',
                            value: '12; flooding',
                          },
                        ],
                        area: [{ areaDesc: 'Gard' }],
                        instruction: 'Évitez les abords des cours d’eau.',
                        expires: '2099-01-01T00:00:00+00:00',
                      },
                    ],
                  },
                },
              ],
            }
          : url.includes('ecogaz')
          ? { results: [] }
          : [];
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify(body),
        };
      },
    });
    // Désactivées par défaut : aucun bandeau, aucun téléchargement.
    expect(screen.queryByText('ALERTE EN COURS')).toBeNull();
    expect(calls).toEqual([]);

    await fireEvent.press(screen.getByLabelText('Réglages'));
    await fireEvent.press(
      await screen.findByLabelText(
        'Ouvrir les alertes : vigilances, rappels, ruptures',
      ),
    );
    await fireEvent(
      await screen.findByLabelText('Recevoir les alertes en ligne'),
      'valueChange',
      true,
    );
    await fireEvent.changeText(
      await screen.findByLabelText('Départements suivis'),
      '30',
    );
    await fireEvent(
      screen.getByLabelText('Départements suivis'),
      'submitEditing',
    );
    expect(await screen.findByText('Vigilance orange crues')).toBeTruthy();
    expect(screen.getByText('Évitez les abords des cours d’eau.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    expect(await screen.findByText('ALERTE EN COURS')).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText(
        /^Vigilance orange crues, Gard\. Ouvrir les alertes$/,
      ),
    );
    expect(await screen.findByLabelText('Retour à l’accueil')).toBeTruthy();
    expect(screen.getByText('Vigilance orange crues')).toBeTruthy();
  });

  it('fait l’inventaire d’une boîte depuis le stock et l’ouvre par son QR', async () => {
    const out: { saved?: [string, string]; printed?: string } = {};
    let label = '';
    await openApp({
      files: {
        available: true,
        saveText: async (name, _mime, html) => {
          out.saved = [name, html];
          return true;
        },
        openText: async () => null,
        printHtml: async (_job, html) => {
          out.printed = html;
        },
      },
      scanSource: {
        available: true,
        scan: async () => null,
        scanQr: async () => label,
      },
    });
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByLabelText('Boîtes : 0 boîte'));
    expect(screen.getByText('Aucune boîte.')).toBeTruthy();

    await fireEvent.press(screen.getByText('Nouvelle boîte'));
    expect(await screen.findByText('Cette boîte est vide.')).toBeTruthy();
    expect(screen.getByText('Boîte N° 1')).toBeTruthy();

    // Coché : tout le riz disponible ; puis 4 kg seulement dans cette boîte.
    await fireEvent.press(screen.getByText('Choisir le contenu'));
    await fireEvent.press(
      await screen.findByRole('checkbox', { name: 'Riz dans la boîte' }),
    );
    expect(screen.getByText('0 kg hors de cette boîte')).toBeTruthy();
    const qty = screen.getByLabelText('Riz : quantité dans la boîte');
    await fireEvent.changeText(qty, '4');
    await fireEvent(qty, 'endEditing');
    expect(screen.getByText('6 kg hors de cette boîte')).toBeTruthy();
    await fireEvent.press(screen.getByText('Valider'));
    expect(
      await screen.findByText('Contenu de la boîte N° 1 enregistré.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Riz, 4 kg')).toBeTruthy();
    expect(screen.getByText('4 kg · sans péremption')).toBeTruthy();

    const qr = jest.spyOn(QrModule, 'QrCode');
    await fireEvent.press(screen.getByText('Étiquette'));
    expect(
      await screen.findByLabelText('Étiquette QR de la boîte N° 1'),
    ).toBeTruthy();
    label = qr.mock.calls[qr.mock.calls.length - 1][0].text;
    qr.mockRestore();
    expect(label).toMatch(/^fenrir:boite:/);
    await fireEvent.press(screen.getByText('Enregistrer l’étiquette'));
    expect(
      await screen.findByText(
        'Étiquette enregistrée : ouvrez-la sur l’ordinateur pour l’imprimer.',
      ),
    ).toBeTruthy();
    expect(out.saved?.[0]).toBe('etiquette-boite-1.html');
    await fireEvent.press(screen.getByText('Imprimer'));
    // Le numéro, rien du contenu.
    for (const html of [out.saved?.[1], out.printed]) {
      expect(html).toContain('N° 1');
      expect(html).not.toContain('Riz');
    }

    await fireEvent.press(screen.getByLabelText('Toutes les boîtes'));
    expect(await screen.findByLabelText('Boîte N° 1 : 1 article')).toBeTruthy();
    await fireEvent.press(screen.getByText('Scanner une boîte'));
    expect(await screen.findByText('Étiquette lue.')).toBeTruthy();
    expect(screen.getByLabelText('Riz, 4 kg')).toBeTruthy();

    // Le stock du foyer est inchangé.
    await fireEvent.press(screen.getByLabelText('Toutes les boîtes'));
    await fireEvent.press(screen.getByRole('button', { name: 'Tous' }));
    expect(
      await screen.findByLabelText('Nourriture : 36 000 kcal, 1 article'),
    ).toBeTruthy();
  });

  it('ouvre une boîte depuis le scanner et depuis les lots d’un article', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, {
      masterPin: MASTER,
      duressPin: DURESS,
    });
    const repo = new InventoryRepository(db);
    const rice = await repo.createItem(
      { name: 'Riz', category: 'food', unit: 'kg', caloriesPerUnit: 3600 },
      { quantity: 10 },
    );
    const boxes = new BoxRepository(db, { newId: () => 'boite-test' });
    await boxes.create();
    await boxes.put('boite-test', rice.id, 4);
    db.close();
    const scanSource = {
      available: true,
      scan: async () => [
        { code: 'fenrir:boite:boite-test', box: 'boite-test' },
      ],
    };
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        scanSource={scanSource}
      />,
    );
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByLabelText('Scanner des codes-barres'),
    );
    await fireEvent.press(await screen.findByText('Scanner un article'));
    // L'étiquette ouvre directement la boîte.
    expect(await screen.findByText('Étiquette lue.')).toBeTruthy();
    expect(screen.getByText('Boîte N° 1')).toBeTruthy();
    expect(screen.getByLabelText('Riz, 4 kg')).toBeTruthy();

    // Depuis la fiche du riz : où sont ses lots.
    await fireEvent.press(screen.getByRole('button', { name: 'Nourriture' }));
    await fireEvent.press(await screen.findByLabelText('Riz, 10 kg'));
    expect(await screen.findByText('Dont 4 dans la boîte N° 1.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Ouvrir la boîte N° 1'));
    expect(await screen.findByLabelText('Riz, 4 kg')).toBeTruthy();
    expect(screen.getByText('Toutes les boîtes')).toBeTruthy();
  });

  it('retient la contenance saisie au scanner pour les prochains scans', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, {
      masterPin: MASTER,
      duressPin: DURESS,
    });
    const water = await new InventoryRepository(db).createItem(
      { name: 'Eau de source', category: 'water', unit: 'L' },
      { quantity: 16 },
    );
    await linkBarcode(db, '3254381055501', water.id);
    db.close();
    const scanSource = {
      available: true,
      scan: async () => [{ code: '3254381055501' }],
    };
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        scanSource={scanSource}
      />,
    );
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByLabelText('Scanner des codes-barres'),
    );
    await fireEvent.press(await screen.findByText('Scanner un article'));
    expect(
      await screen.findByText(/^Quantité totale pour cet article/),
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Total ajouté (L)'), '8');
    await fireEvent.press(
      screen.getByLabelText('Ajouter au stock : Eau de source'),
    );
    expect(await screen.findByText(/complété : \+8 L/)).toBeTruthy();
    // Deuxième scan : la contenance est connue, le total est prérempli.
    await fireEvent.press(screen.getByText('Scanner un article'));
    expect(await screen.findByText(/^1 × 8 L = 8 L\./)).toBeTruthy();
  });

  it('ajoute tout le panier d’un coup, rangé dans la boîte retenue', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, {
      masterPin: MASTER,
      duressPin: DURESS,
    });
    const repo = new InventoryRepository(db);
    const beans = await repo.createItem(
      {
        name: 'Haricots',
        category: 'food',
        unit: 'unit',
        caloriesPerUnit: 300,
      },
      { quantity: 1 },
    );
    const tuna = await repo.createItem(
      { name: 'Thon', category: 'food', unit: 'unit', caloriesPerUnit: 200 },
      { quantity: 1 },
    );
    await linkBarcode(db, '3017620422003', beans.id);
    await linkBarcode(db, '96385074', tuna.id);
    const boxes = new BoxRepository(db, { newId: () => 'boite-test' });
    await boxes.create();
    db.close();
    const scanSource = {
      available: true,
      scan: async () => [
        { code: '3017620422003' },
        { code: '3017620422003' },
        { code: '96385074' },
      ],
    };
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        scanSource={scanSource}
      />,
    );
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByLabelText('Scanner des codes-barres'),
    );
    await fireEvent.press(
      await screen.findByLabelText('Scanner plusieurs articles à la suite'),
    );
    expect(await screen.findByText('Panier · 2')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Boîte N° 1' }));
    // La date saisie sur une ligne est reprise par « Tout ajouter ».
    const dates = screen.getAllByLabelText('Péremption');
    await fireEvent.changeText(dates[0], '31122029');
    await fireEvent.press(screen.getByText('Tout ajouter au stock (2)'));
    expect(
      await screen.findByText('2 articles ajoutés au stock (boîte N° 1).'),
    ).toBeTruthy();
    expect(screen.queryByText(/^Panier · /)).toBeNull();

    // Les lots ajoutés sont dans la boîte, la boîte reste choisie.
    await fireEvent.press(screen.getByText('Scanner un article'));
    expect(
      await screen.findByRole('button', { name: 'Boîte N° 1', selected: true }),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Retour aux stocks'));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Boîtes' }),
    );
    await fireEvent.press(await screen.findByText('Boîte N° 1'));
    expect(await screen.findByLabelText('Haricots, 2 pièce(s)')).toBeTruthy();
    expect(screen.getByLabelText('Thon, 1 pièce(s)')).toBeTruthy();
  });

  it('réunit kit 72 h et matériel, coche à la main, exporte et imprime', async () => {
    const out: { csv?: string; html?: string } = {};
    await openApp({
      files: {
        available: true,
        saveText: async (_name, _mime, text) => {
          out.csv = text;
          return true;
        },
        openText: async () => null,
        printHtml: async (_job, html) => {
          out.html = html;
        },
      },
    });
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir le kit et matériel'),
    );
    // 30 L pour 1 personne à 3 L par jour : 10 jours d'eau, 18 de vivres.
    expect(await screen.findByText('10 j sur 3')).toBeTruthy();
    expect(screen.getByText('18 j sur 3')).toBeTruthy();
    await fireEvent.press(screen.getByText('7 jours'));
    expect(await screen.findByText('10 j sur 7')).toBeTruthy();
    await fireEvent.press(screen.getByText('72 h'));

    const cash = await screen.findByRole('checkbox', {
      name: 'Argent liquide',
    });
    expect(cash.props.accessibilityState.checked).toBe(false);
    await fireEvent.press(cash);
    expect(await screen.findByText('Coché à la main')).toBeTruthy();

    // Famille complète : repliée ; un appui l'ouvre.
    expect(screen.getByLabelText(/^Eau, \d+ sur \d+$/)).toBeTruthy();

    await fireEvent.press(
      screen.getByLabelText('Exporter la liste en tableur (Excel)'),
    );
    expect(await screen.findByText('Liste exportée en tableur.')).toBeTruthy();
    expect(out.csv).toContain('Argent liquide;Je l’ai;');
    expect(out.csv).toContain(
      'Eau;Réserve d’eau potable;Dans le stock;10 j sur 3;',
    );

    await fireEvent.press(
      screen.getByLabelText('Imprimer la liste ou l’enregistrer en PDF'),
    );
    expect(out.html).toContain('<h1>Kit et matériel</h1>');

    // Sans arme enregistrée, le volet armes s’affiche à la demande.
    expect(screen.queryByText('Coffre-fort ou armoire forte')).toBeNull();
    await fireEvent.press(screen.getByText('Volet armes'));
    expect(
      await screen.findByText('Coffre-fort ou armoire forte'),
    ).toBeTruthy();

    // Essentiel 72 h : le kit officiel seulement.
    // La puce vient avant les badges des lignes.
    await fireEvent.press(screen.getAllByText('Essentiel 72 h')[0]);
    expect(screen.queryByText('Boussole')).toBeNull();
    expect(screen.getByText('Radio à piles ou à manivelle')).toBeTruthy();

    // « À prévoir » masque ce qui est déjà là.
    await fireEvent.press(screen.getByText(/^À prévoir \(\d+\)$/));
    expect(screen.queryByText('Argent liquide')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Ajouter : Boussole'));
    expect(await screen.findByDisplayValue('Boussole')).toBeTruthy();
  });

  it('ouvre le kit depuis Préparer et ajoute un manque', async () => {
    await openApp();
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir le kit et matériel'),
    );
    await fireEvent.press(
      await screen.findByText('À prévoir', { exact: false }),
    );
    await fireEvent.press(
      screen.getByLabelText('Ajouter : Radio à piles ou à manivelle'),
    );
    expect(await screen.findByDisplayValue('Radio à piles')).toBeTruthy();
  });

  it('montre les hypothèses du calcul et simule des scénarios', async () => {
    await openApp();
    expect(
      screen.getByText(
        /Jours de chaque réserve · 3 L et 2 000 kcal par personne/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        /^Énergie stockée : 0 Wh utiles, Capacités non renseignées/,
      ),
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('Détail du calcul : ouvrir le plan d’action'),
    );
    expect(await screen.findByText('Scénarios de consommation')).toBeTruthy();
    expect(
      screen.getByText(/Autonomie du foyer dans ce scénario : 10 j/),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Canicule'));
    // 30 L à 4,5 L par jour : 6 jours.
    expect(
      await screen.findByText(/Autonomie du foyer dans ce scénario : 6 j/),
    ).toBeTruthy();
    expect(screen.getByText('4,5 L / jour')).toBeTruthy();
  });

  it('calcule les besoins en eau par usage et les besoins électriques', async () => {
    await openApp();
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir les calculateurs'),
    );
    expect(await screen.findByText('Eau du foyer')).toBeTruthy();
    // 1 personne, 3 L de boisson, objectif de 14 jours : 42 L, 30 L en stock.
    expect(screen.getByText('42 L')).toBeTruthy();
    expect(screen.getByText('12 L')).toBeTruthy();
    await fireEvent.press(
      screen.getByText('Repères Sphère : 2,5 L · 3 L · 2 L'),
    );
    // 2,5 + 3 + 2 = 7,5 L par jour, 105 L pour 14 jours.
    expect(await screen.findByText('7,5 L')).toBeTruthy();
    expect(screen.getByText('105 L')).toBeTruthy();
    expect(screen.getByText('75 L')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Appareil'), 'Lampe LED');
    await fireEvent.changeText(screen.getByLabelText('Puissance (W)'), '5');
    await fireEvent.press(screen.getByText('Ajouter l’appareil'));
    expect(await screen.findByText(/Durée invalide/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Heures par jour'), '4');
    await fireEvent.press(screen.getByText('Ajouter l’appareil'));
    expect(await screen.findByText('Lampe LED')).toBeTruthy();
    expect(screen.getByText('20 Wh')).toBeTruthy();
    // 20 Wh × 1,2 ÷ 0,8 = 30 Wh.
    expect(screen.getByText('30 Wh')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Retirer Lampe LED'));
    expect(
      await screen.findByText('Aucun appareil pour l’instant.'),
    ).toBeTruthy();
  });

  it('préremplit le nombre et la contenance d’une eau scannée', async () => {
    const WATER = '3274080005003';
    const reads: string[][] = [[WATER, WATER]];
    const scanSource = {
      available: true,
      scan: jest.fn(async () => reads.shift()?.map(code => ({ code })) ?? null),
    };
    const productFetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        status: 1,
        product: {
          product_name_fr: 'Eau de source',
          brands: 'Cristaline',
          quantity: '8 L',
          product_quantity: 8,
          product_quantity_unit: 'l',
          categories_tags: ['en:beverages', 'en:waters'],
        },
      }),
    }));
    await openApp({ scanSource, productFetch });
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByLabelText('Scanner des codes-barres'),
    );
    await fireEvent.press(
      await screen.findByLabelText('Scanner plusieurs articles à la suite'),
    );
    await fireEvent.press(await screen.findByText('Autoriser la recherche'));
    expect(await screen.findByText('Eau de source')).toBeTruthy();
    await fireEvent.press(screen.getByText('Créer la fiche préremplie'));
    expect(
      await screen.findByDisplayValue('Eau de source (Cristaline)'),
    ).toBeTruthy();
    // 2 lectures × 8 L ; la potabilité reste à choisir.
    expect(screen.getByDisplayValue('2')).toBeTruthy();
    expect(screen.getByDisplayValue('8')).toBeTruthy();
    expect(screen.getByText('16 L')).toBeTruthy();
  });

  it('scanne en série, reconnaît en ligne et complète le stock', async () => {
    const LENTILS = '3017620422003';
    const UNKNOWN = '96385074';
    const reads: string[][] = [
      [LENTILS, LENTILS, UNKNOWN],
      [LENTILS],
      [LENTILS, LENTILS],
    ];
    const scanSource = {
      available: true,
      scan: jest.fn(async () => reads.shift()?.map(code => ({ code })) ?? null),
    };
    const requested: string[] = [];
    const productFetch = jest.fn(async (url: string) => {
      requested.push(url);
      const found = url.includes(LENTILS);
      return {
        ok: found,
        status: found ? 200 : 404,
        json: async () => ({
          status: 1,
          product: {
            product_name_fr: 'Lentilles cuisinées',
            brands: 'Cassegrain',
            quantity: '400 g',
            product_quantity: 400,
            product_quantity_unit: 'g',
            nutriments: { 'energy-kcal_100g': 99 },
          },
        }),
      };
    });
    await openApp({ scanSource, productFetch });
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByLabelText('Scanner des codes-barres'),
    );
    await fireEvent.press(
      await screen.findByLabelText('Scanner plusieurs articles à la suite'),
    );
    expect(
      await screen.findByText('3 lectures ajoutées au panier.'),
    ).toBeTruthy();
    // Rien n'est envoyé avant l'accord.
    expect(productFetch).not.toHaveBeenCalled();
    expect(screen.getByText('Panier · 2')).toBeTruthy();
    await fireEvent.press(screen.getByText('Autoriser la recherche'));
    expect(await screen.findByText('Lentilles cuisinées')).toBeTruthy();
    expect(
      screen.getByText('Inconnu des bases en ligne : fiche à compléter.'),
    ).toBeTruthy();
    expect(requested.every(u => /product\/\d+\.json/.test(u))).toBe(true);

    await fireEvent.press(screen.getByText('Créer la fiche préremplie'));
    expect(
      await screen.findByDisplayValue('Lentilles cuisinées (Cassegrain)'),
    ).toBeTruthy();
    expect(screen.getByDisplayValue('99')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    // Retour au scanner : le produit a quitté le panier.
    expect(await screen.findByText('Panier · 1')).toBeTruthy();

    // Le même code est désormais reconnu sans réseau.
    await fireEvent.press(screen.getByText('Scanner un article'));
    expect(
      await screen.findByLabelText(
        'Ajouter au stock : Lentilles cuisinées (Cassegrain)',
      ),
    ).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Péremption'),
      '31/12/2028',
    );
    await fireEvent.press(
      screen.getByLabelText(
        'Ajouter au stock : Lentilles cuisinées (Cassegrain)',
      ),
    );
    expect(
      await screen.findByText(
        'Stock de « Lentilles cuisinées (Cassegrain) » complété : +1 pièce.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Panier · 1')).toBeTruthy();

    // Retrait : 2 fiches créées + 1 ajoutée = 3 en stock, 2 lectures retirées.
    await fireEvent.press(screen.getByText('Retirer du stock'));
    await fireEvent.press(screen.getByText('Scanner en série'));
    expect(await screen.findByText('À retirer · 1')).toBeTruthy();
    expect(screen.getByText(/^En stock : 3 pièces/)).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText(
        'Retirer du stock : Lentilles cuisinées (Cassegrain)',
      ),
    );
    expect(
      await screen.findByText(
        'Retrait de « Lentilles cuisinées (Cassegrain) » : 2 pièces. Reste 1.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/^À retirer/)).toBeNull();

    // Code jamais associé : rien n'est retiré.
    await fireEvent.changeText(screen.getByLabelText('Code-barres'), UNKNOWN);
    await fireEvent.press(screen.getByText('Retirer : valider le code'));
    expect(await screen.findByText(/^Inconnu de vos stocks/)).toBeTruthy();
  });

  it('range un code inconnu dans la catégorie choisie', async () => {
    await openApp({
      scanSource: { available: false, scan: async () => null },
      productFetch: async () => ({
        ok: false,
        status: 404,
        json: async () => ({}),
      }),
    });
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByLabelText('Scanner des codes-barres'),
    );
    await fireEvent.changeText(
      await screen.findByLabelText('Code-barres'),
      '96385074',
    );
    await fireEvent.press(screen.getByText('Ajouter le code'));
    await fireEvent.press(await screen.findByText('Rester hors ligne'));
    await fireEvent.press(await screen.findByText('Hygiène'));
    await fireEvent.press(screen.getByText('Créer une fiche à compléter'));
    expect(await screen.findByText('Ajouter de l’hygiène')).toBeTruthy();
  });

  it('passe tout l’écran en lumière rouge et s’en souvient', async () => {
    await openApp();
    expect(screen.queryByTestId('red-light')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Réglages'));
    await fireEvent(
      await screen.findByLabelText('Mode lumière rouge'),
      'valueChange',
      true,
    );
    expect(await screen.findByTestId('red-light')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Verrouiller'));
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    expect(screen.getByTestId('red-light')).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('SOS : ouvrir l’écran Urgence'),
    );
    await fireEvent.press(await screen.findByText('Quitter la lumière rouge'));
    expect(screen.queryByTestId('red-light')).toBeNull();
  });

  it('retire une unité en un geste et règle l’eau à 2 L', async () => {
    await openApp();
    expect(
      screen.getByLabelText(/^Eau disponible : 30 L, 10 j d’autonomie/),
    ).toBeTruthy();
    expect(screen.queryByLabelText(/périmé. Ouvrir le stock/)).toBeNull();
    // La case « eau » déplie le détail : potable, à filtrer, filtre.
    await fireEvent.press(
      screen.getByLabelText(/^Eau disponible : 30 L, 10 j d’autonomie/),
    );
    expect(await screen.findByText('Eau potable')).toBeTruthy();
    expect(screen.getByText('Voir l’eau dans Stocks')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Réglages'));
    await fireEvent.press(await screen.findByText('Mon foyer et hypothèses'));
    await fireEvent.press(await screen.findByText('2 L'));
    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    expect(
      await screen.findByLabelText(/^Eau disponible : 30 L, 15 j d’autonomie/),
    ).toBeTruthy();

    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Nourriture' }),
    );
    await fireEvent.press(await screen.findByLabelText('Retirer 1 kg de Riz'));
    expect(await screen.findByText('Riz : 1 kg retiré. Reste 9.')).toBeTruthy();
    expect(screen.getByLabelText('Riz, 9 kg')).toBeTruthy();

    // Toucher par erreur : « Annuler » remet le kilo.
    await fireEvent.press(screen.getByRole('button', { name: 'Annuler' }));
    expect(
      await screen.findByText('Riz : retrait annulé. Reste 10.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Riz, 10 kg')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Annuler' })).toBeNull();
  });

  it('simule une crise jour par jour sur le stock réel', async () => {
    await openApp();
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir le simulateur de crise'),
    );
    // Coupure de courant de 5 jours : 30 L à 3 L par jour suffisent.
    expect(await screen.findAllByText(/tient les 5 jours/)).toHaveLength(2);
    expect(
      screen.getByText(/Énergie : aucune batterie de capacité connue/),
    ).toBeTruthy();
    expect(screen.getByText(/^Jour 5 · /)).toBeTruthy();

    await fireEvent.press(screen.getByText('Confinement'));
    await fireEvent.press(await screen.findByText('21 jours'));
    // Eau : 10 jours couverts, 11 jours × 3 L manquent.
    expect(
      await screen.findByText(/manque dès le jour 11 · 33 L à prévoir/),
    ).toBeTruthy();
    expect(screen.getByText(/^Jour 21 · /)).toBeTruthy();

    await fireEvent.press(screen.getByText('Se mettre à l’abri'));
    expect(
      await screen.findByText('Se mettre à l’abri (confinement)'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Retour à la simulation'));
    // Le scénario choisi est conservé au retour.
    await fireEvent.press(await screen.findByText('Ajouter de l’eau'));
    expect(
      await screen.findByText(/Ajouter de l’eau|Nouvelle fiche/),
    ).toBeTruthy();
  });

  it('range la préparation dans son onglet et revient à l’écran d’origine', async () => {
    await openApp();
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    expect(
      await screen.findByLabelText(/^Indice de préparation : \d+ sur 100/),
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('Ouvrir le simulateur de crise'),
    );
    await screen.findByText('Simulateur de crise');
    await fireEvent.press(screen.getByLabelText('Retour à Préparer'));
    // Urgence puis kit : chaque retour remonte d’un écran.
    await fireEvent.press(
      screen.getByLabelText('SOS : ouvrir l’écran Urgence'),
    );
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir le kit et matériel'),
    );
    await fireEvent.press(await screen.findByLabelText('Retour à l’urgence'));
    await fireEvent.press(await screen.findByLabelText('Retour à Préparer'));
    expect(
      await screen.findByLabelText('Ouvrir le plan d’achats'),
    ).toBeTruthy();
    // SOS dans l’en-tête, depuis n’importe quelle section.
    await fireEvent.press(
      screen.getByLabelText('SOS : ouvrir l’écran Urgence'),
    );
    await fireEvent.press(await screen.findByLabelText('Retour à Préparer'));
    expect(
      await screen.findByLabelText('Ouvrir le plan d’achats'),
    ).toBeTruthy();
  });

  it('montre sur l’accueil les actions prioritaires et les accès rapides', async () => {
    await openApp();
    // Prochaine action de l’indice : une lampe, dans la fiche d’ajout habituelle.
    await fireEvent.press(
      screen.getByLabelText('À faire : Une lampe par personne'),
    );
    expect(await screen.findByDisplayValue('Lampe frontale')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Retour'));
    await fireEvent.press(await screen.findByRole('tab', { name: 'Accueil' }));
    // « Voir tout » ouvre le plan d’action ; le retour ramène à l’accueil.
    await fireEvent.press(
      await screen.findByLabelText(
        'Voir tout : plan d’action, à racheter et péremptions',
      ),
    );
    expect(await screen.findByLabelText('Retour à l’accueil')).toBeTruthy();
  });

  it('règle le foyer dans Mon foyer et ouvre le kit depuis l’urgence', async () => {
    await openApp();
    await fireEvent.press(
      screen.getByLabelText(
        'Foyer : 1 personne. Hypothèses du calcul. Modifier dans Mon foyer',
      ),
    );
    expect(await screen.findByText('Mon foyer')).toBeTruthy();
    await fireEvent.press(await screen.findByText('2 L'));
    await fireEvent.press(screen.getByLabelText('Retour à l’accueil'));
    expect(
      await screen.findByLabelText(/^Eau disponible : 30 L, 15 j d’autonomie/),
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('SOS : ouvrir l’écran Urgence'),
    );
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir le kit et matériel'),
    );
    await fireEvent.press(await screen.findByLabelText('Retour à l’urgence'));
    expect(await screen.findByText('Ma position')).toBeTruthy();
  });

  it('affiche l’indice de préparation et ses actions', async () => {
    await openApp();
    // Prochaine action de l’indice : aussi dans « À faire en priorité ».
    expect(screen.getByText('À faire en priorité')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    const card = await screen.findByLabelText(
      /^Indice de préparation : \d+ sur 100, .+\. Voir le détail$/,
    );
    await fireEvent.press(card);
    expect(await screen.findByText('Détail des critères')).toBeTruthy();
    expect(screen.getByText('Prochaines actions')).toBeTruthy();
    // Aucun document ni plan familial dans le coffre de test.
    expect(
      screen.getByLabelText(/^Documents : 0 sur 10 points\./),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        /^Plan familial : 0 sur 10 points\. Plan familial vide\./,
      ),
    ).toBeTruthy();
    // Première action : la radio, préremplie dans la fiche d'ajout habituelle.
    await fireEvent.press(screen.getByLabelText('Ajouter au stock : Radio'));
    expect(await screen.findByDisplayValue('Radio à piles')).toBeTruthy();
  });

  it('calcule le stock de pharmacie, compare avec ce qu’on a et exporte', async () => {
    const out: { name?: string; csv?: string } = {};
    await openApp({
      files: {
        available: true,
        saveText: async (name, _mime, text) => {
          out.name = name;
          out.csv = text;
          return true;
        },
        openText: async () => null,
        printHtml: async () => {},
      },
    });
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir la pharmacie familiale'),
    );
    // Foyer repris de Mon foyer : 1 adulte ; un enfant de 20 kg, 15 jours.
    await fireEvent.press(await screen.findByText('Ajouter un enfant'));
    await fireEvent.changeText(
      await screen.findByLabelText('Enfant 1 : poids en kg'),
      '20',
    );
    await fireEvent.press(screen.getByText('15 jours'));
    expect(screen.queryByText('03 · Mon stock à constituer')).toBeNull();
    await fireEvent.press(screen.getByText('Calculer mon stock'));
    expect(await screen.findByText('03 · Mon stock à constituer')).toBeTruthy();

    // Rubriques repliées ; on ouvre la douleur et la fièvre.
    await fireEvent.press(
      screen.getByLabelText(/^Douleur, fièvre, inflammation, 0 sur /),
    );
    // (8 + 6) × 0,8 = 11,2 comprimés → 2 boîtes de 8.
    expect(screen.getByText('Paracétamol 1000 mg')).toBeTruthy();
    // Enfant de moins de 25 kg : 0,8 flacon × 0,8 = 0,64 → 1 flacon.
    expect(screen.getByText('À stocker : 1 flacon de 100 ml')).toBeTruthy();
    expect(screen.getAllByText('Il manque 2').length).toBeGreaterThan(0);
    // J'en ai deux boîtes de paracétamol : complet.
    for (let i = 0; i < 2; i++) {
      await fireEvent.press(
        screen.getByLabelText('Une de plus : Paracétamol 1000 mg'),
      );
    }
    expect(await screen.findByText('Complet')).toBeTruthy();
    // Détails : repère non sourcé, précautions.
    await fireEvent.press(
      screen.getByLabelText('Afficher les détails : Paracétamol 1000 mg'),
    );
    expect(
      await screen.findByText('Repère non sourcé, à valider'),
    ).toBeTruthy();

    // Toutes les rubriques du moteur sont affichées, garrots compris.
    await fireEvent.press(screen.getByLabelText(/^Hémorragie, 0 sur /));
    expect(screen.getByText('Garrot tactique CAT')).toBeTruthy();
    // Progression selon le nombre d'adultes.
    await fireEvent.press(screen.getByLabelText(/^Pour 1 à 6 adultes/));
    await fireEvent.press(screen.getByLabelText('Pour 1 à 6 enfants'));
    expect(
      screen.getByText('Enfants de 20 kg (poids moyen saisi), sans adulte.'),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Estimation : données à moduler selon vos besoins spécifiques.',
      ),
    ).toBeTruthy();

    await fireEvent.press(
      screen.getByRole('checkbox', {
        name: 'Traitements habituels, 15 jours à prévoir',
      }),
    );
    await fireEvent.press(screen.getByText('Exporter en tableur'));
    expect(await screen.findByText('Liste exportée en tableur.')).toBeTruthy();
    expect(out.name).toMatch(/^fenrir-pharmacie-familiale-/);
    expect(out.csv).toContain('1 adulte(s), 1 enfant(s), 15 jours');
    expect(out.csv).toMatch(
      /;Paracétamol 1000 mg;11,2 comprimés;2 boîtes;2;0;/,
    );
    expect(out.csv).toMatch(
      /Traitements habituels;15 jours à prévoir;.*;oui\r\n/,
    );

    // Retrouvé après verrouillage : stock déclaré et coche.
    await fireEvent.press(screen.getByLabelText('Verrouiller'));
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir la pharmacie familiale'),
    );
    await fireEvent.press(
      await screen.findByLabelText(/^Douleur, fièvre, inflammation, 1 sur /),
    );
    expect(screen.getByText('Complet')).toBeTruthy();
    expect(
      screen.getByRole('checkbox', {
        name: 'Traitements habituels, 15 jours à prévoir',
      }).props.accessibilityState,
    ).toEqual({ checked: true });

    // Les lots et péremptions restent à part ; « retour » y ramène.
    await fireEvent.press(
      screen.getByLabelText('Ouvrir mon stock de pharmacie'),
    );
    expect(await screen.findByText('Stock de pharmacie')).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('Retour à la liste de pharmacie'),
    );
    expect(await screen.findByText('Pharmacie familiale')).toBeTruthy();
  });

  it('gère le stock de pharmacie, garde l’inventaire et l’exporte', async () => {
    const out: { name?: string; csv?: string } = {};
    await openApp({
      files: {
        available: true,
        saveText: async (name, _mime, text) => {
          out.name = name;
          out.csv = text;
          return true;
        },
        openText: async () => null,
        printHtml: async () => {},
      },
    });
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir la pharmacie familiale'),
    );
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir mon stock de pharmacie'),
    );
    expect(
      await screen.findByText(
        'Aucun produit : ajoutez-en depuis le catalogue.',
      ),
    ).toBeTruthy();
    // Foyer de 2, 3 mois.
    await fireEvent.press(screen.getByLabelText('Une personne de plus'));
    await fireEvent.press(screen.getByText('mois'));
    await fireEvent.press(screen.getByLabelText('Durée plus courte'));
    await fireEvent.press(screen.getByLabelText('Durée plus courte'));
    await fireEvent.press(screen.getByLabelText('Durée plus courte'));
    expect(await screen.findByText(/^Soit 90 jours/)).toBeTruthy();

    // Médicament occasionnel : estimé par épisodes, repères sourcés.
    await fireEvent.press(screen.getByText('Ajouter un produit'));
    await fireEvent.press(
      await screen.findByLabelText('Ajouter Paracétamol 500 mg'),
    );
    // 3 épisodes × 2 personnes × 90 j ÷ 365 × 18 × 1,1 = 29,3 → 30 comprimés.
    expect(await screen.findByText('Soit 30 comprimés au total.')).toBeTruthy();
    expect(screen.getByText(/^Repère : 2 à 3 rhumes/)).toBeTruthy();
    // Des boîtes choisies à la main remplacent l'estimation.
    await fireEvent.changeText(
      screen.getByLabelText(
        'Ou nombre de boîtes choisi à la main (facultatif)',
      ),
      '3',
    );
    await fireEvent.press(screen.getByText('Ajouter un lot'));
    await fireEvent.changeText(
      screen.getByLabelText('Péremption (AAAA-MM-JJ, facultative)'),
      '2020-01-01',
    );
    await fireEvent.press(screen.getAllByLabelText('Retour à la pharmacie')[0]);

    // Le lot périmé ne compte pas : 3 à acheter, alerte affichée.
    const card = await screen.findByLabelText(
      'Paracétamol 500 mg, Médicament occasionnel',
    );
    expect(within(card).getAllByText('3')).toHaveLength(2);
    expect(screen.getAllByText(/périmé/).length).toBeGreaterThan(0);

    // Consommable : quantité par personne et par mois, arrondie à la boîte.
    await fireEvent.press(screen.getByText('Ajouter un produit'));
    await fireEvent.press(
      await screen.findByLabelText('Ajouter Compresses stériles'),
    );
    await fireEvent.changeText(
      await screen.findByLabelText(/par personne et par mois$/),
      '5',
    );
    await fireEvent.changeText(
      screen.getByLabelText(/par conditionnement$/),
      '10',
    );
    // 5 × 2 × 90 ÷ 30 × 1,1 = 33 → 4 boîtes de 10.
    expect(await screen.findByText('Soit 33 sachets au total.')).toBeTruthy();
    await fireEvent.press(screen.getAllByLabelText('Retour à la pharmacie')[0]);

    await fireEvent.press(await screen.findByText('Exporter en tableur'));
    expect(
      await screen.findByText('Pharmacie exportée en tableur.'),
    ).toBeTruthy();
    expect(out.name).toMatch(/^fenrir-pharmacie-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(out.csv).toContain('2 personne(s), 3 mois (90 j), marge 10 %');
    expect(out.csv).toContain('Paracétamol 500 mg;');

    // Rechargé depuis le coffre après verrouillage.
    await fireEvent.press(screen.getByLabelText('Verrouiller'));
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir la pharmacie familiale'),
    );
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir mon stock de pharmacie'),
    );
    expect(
      await screen.findByLabelText(
        'Paracétamol 500 mg, Médicament occasionnel',
      ),
    ).toBeTruthy();
    expect(screen.getByText(/^Soit 90 jours/)).toBeTruthy();
  });

  it('échelonne les achats et les rappelle sur l’accueil', async () => {
    await openApp();
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir le plan d’achats'),
    );
    await fireEvent.press(await screen.findByText('6 mois'));
    await fireEvent.press(screen.getByText('Créer le plan'));
    expect(
      await screen.findByText(/^Plan créé : \d+ achats? sur 6 mois\.$/),
    ).toBeTruthy();
    expect(screen.getByText(/^Ce mois-ci · /)).toBeTruthy();
    const radio = screen.getByRole('checkbox', {
      name: 'Radio à piles, Pour suivre les consignes des autorités.',
    });
    await fireEvent.press(radio);
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', {
          name: 'Radio à piles, Pour suivre les consignes des autorités.',
        }).props.accessibilityState,
      ).toEqual({ checked: true }),
    );
    // Ouvert depuis Préparer : le retour y ramène.
    await fireEvent.press(screen.getByLabelText('Retour à Préparer'));
    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    expect(
      await screen.findByLabelText(
        /^Achats du mois : \d+ à faire\. Ouvrir le plan d’achats$/,
      ),
    ).toBeTruthy();
  });

  it('chiffre les achats, applique un budget et met à jour sans perdre les coches', async () => {
    await openApp();
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir le plan d’achats'),
    );
    await fireEvent.press(await screen.findByText('Créer le plan'));
    await screen.findByText(/^Plan créé/);
    const radioName = 'Radio à piles, Pour suivre les consignes des autorités.';
    const price = screen.getByLabelText(`Prix : ${radioName}`);
    await fireEvent.changeText(price, '35');
    await fireEvent(price, 'blur');
    expect(await screen.findAllByText(/^35 €/)).not.toHaveLength(0);

    const budget = screen.getByLabelText('Budget par mois (€)');
    await fireEvent.changeText(budget, '50');
    await fireEvent(budget, 'blur');
    expect(await screen.findByText(/^Budget de 50 € par mois/)).toBeTruthy();
    expect(screen.getAllByText('35 € / 50 €')).not.toHaveLength(0);

    await fireEvent.press(screen.getByRole('checkbox', { name: radioName }));
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: radioName }).props
          .accessibilityState,
      ).toEqual({ checked: true }),
    );
    await fireEvent.press(screen.getByText('Mettre à jour d’après le stock'));
    expect(await screen.findByText(/coches gardées\.$/)).toBeTruthy();
    expect(
      screen.getByRole('checkbox', { name: radioName }).props
        .accessibilityState,
    ).toEqual({ checked: true });
    // Ouvert depuis Préparer : le retour y ramène.
    await fireEvent.press(screen.getByLabelText('Retour à Préparer'));
    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    expect(
      await screen.findByLabelText(
        /^Achats du mois : \d+ à faire\. Ouvrir le plan d’achats$/,
      ),
    ).toBeTruthy();
  });

  it('corrige la quantité d’un lot unique depuis « Modifier »', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Eau' }));
    await fireEvent.press(await screen.findByLabelText('Eau en bidons, 30 L'));
    await fireEvent.press(await screen.findByText('Modifier la fiche'));
    const qty = await screen.findByLabelText('Quantité en stock (L)');
    expect(qty.props.value).toBe('30');
    await fireEvent.changeText(qty, '12');
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findByText('« Eau en bidons » modifié.')).toBeTruthy();
    expect(await screen.findByLabelText(/^Eau en bidons, 12 L/)).toBeTruthy();
  });

  it('corrige directement la quantité d’un lot mal saisi', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Eau' }));
    await fireEvent.press(await screen.findByLabelText('Eau en bidons, 30 L'));
    await fireEvent.press(
      await screen.findByLabelText(
        'Corriger la quantité du lot 30 L, non périssable',
      ),
    );
    await fireEvent.changeText(
      screen.getByLabelText('Quantité exacte de ce lot (L)'),
      '12',
    );
    await fireEvent.press(screen.getByText('Corriger'));
    expect(await screen.findByText('Lot corrigé : 12 L.')).toBeTruthy();
  });

  it('règle le délai de verrouillage dans les Réglages', async () => {
    await openApp();
    await fireEvent.press(await screen.findByLabelText('Réglages'));
    await fireEvent.press(await screen.findByText('2 min'));
    expect(
      await screen.findByText(/se verrouille après 2 minutes hors/),
    ).toBeTruthy();
  });

  it('coche l’achat enregistré depuis le plan et y ramène', async () => {
    await openApp();
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir le plan d’achats'),
    );
    await fireEvent.press(await screen.findByText('Créer le plan'));
    await screen.findByText(/^Plan créé/);
    const radioName = 'Radio à piles, Pour suivre les consignes des autorités.';
    await fireEvent.press(
      screen.getByLabelText('Ajouter au stock : Radio à piles'),
    );
    const qty = await screen.findByLabelText(/^Quantité/);
    await fireEvent.changeText(qty, '1');
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    // Retour au plan : la ligne est cochée.
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: radioName }).props
          .accessibilityState,
      ).toEqual({ checked: true }),
    );
    expect(
      screen.queryByLabelText('Ajouter au stock : Radio à piles'),
    ).toBeNull();
  });

  it('ajoute au plan d’achats les manques d’une crise simulée', async () => {
    await openApp();
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText('Ouvrir le simulateur de crise'),
    );
    await fireEvent.press(await screen.findByText('Confinement'));
    await fireEvent.press(await screen.findByText('21 jours'));
    await screen.findByText(/manque dès le jour 11/);
    await fireEvent.press(
      screen.getByText('Ajouter les manques au plan d’achats'),
    );
    expect(
      await screen.findByText(/^Ajouté au plan d’achats et réparti/),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Ouvrir le plan d’achats'));
    expect(
      (await screen.findAllByText(/^Eau potable · confinement de 21 jours/))
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(' · simulation').length).toBeGreaterThan(0);
  });

  it('trace chaque mouvement dans l’historique', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Nourriture' }),
    );
    await fireEvent.press(await screen.findByLabelText('Retirer 1 kg de Riz'));
    expect(await screen.findByText('Riz : 1 kg retiré. Reste 9.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Plus d’actions'));
    await fireEvent.press(screen.getByLabelText('Historique des mouvements'));
    expect(await screen.findByText('Aujourd’hui')).toBeTruthy();
    expect(
      screen.getByLabelText(/^Retrait, −1 kg, Riz, \d{2}:\d{2}$/),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Entrées'));
    await waitFor(() =>
      expect(screen.queryByLabelText(/^Retrait, −1 kg, Riz/)).toBeNull(),
    );
    await fireEvent.press(screen.getByText('Sorties'));
    expect(await screen.findByLabelText(/^Retrait, −1 kg, Riz/)).toBeTruthy();
  });

  it('recalcule l’autonomie quand le foyer change', async () => {
    await openApp();
    // Depuis la case Foyer de l'accueil.
    await fireEvent.press(
      screen.getByLabelText(
        'Foyer : 1 personne. Hypothèses du calcul. Modifier dans Mon foyer',
      ),
    );
    await fireEvent.press(await screen.findByLabelText('Ajouter un adulte'));
    await fireEvent.press(screen.getByLabelText('Retour à l’accueil'));
    expect(await screen.findByLabelText('5 jours')).toBeTruthy(); // 30 L / (2 × 3 L)
    expect(screen.getByLabelText(/^Foyer : 2 personnes\./)).toBeTruthy();

    // Et depuis Mon foyer, dans l’onglet Préparer.
    await fireEvent.press(screen.getByLabelText('Ouvrir Préparer'));
    await fireEvent.press(
      await screen.findByLabelText(
        'Ouvrir Mon foyer : personnes, objectif, eau, calories, énergie',
      ),
    );
    await fireEvent.press(await screen.findByLabelText('Retirer un adulte'));
    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    expect(await screen.findByLabelText('10 jours')).toBeTruthy();
    expect(screen.getByLabelText(/^Foyer : 1 personne\./)).toBeTruthy();
  });

  it('affiche l’état et la liste de réapprovisionnement', async () => {
    await openApp();
    // 10 jours d'eau pour un objectif de 14 : 12 L à racheter, vivres suffisants.
    expect(screen.getByText('Objectif 14 j')).toBeTruthy();
    expect(screen.getByText('L’eau manque en premier')).toBeTruthy();
    expect(
      screen.getByText(/^Épuisé dans 10 jours \(\d\d\/\d\d\)$/),
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('Détail du calcul : ouvrir le plan d’action'),
    );
    expect(await screen.findByText('À racheter pour 14 j')).toBeTruthy();
    expect(screen.getByText('+12 L')).toBeTruthy();
    expect(screen.queryByText(/^\+.*kcal$/)).toBeNull();

    await fireEvent.press(screen.getByLabelText('Augmenter l’objectif'));
    expect(await screen.findByText('À racheter pour 30 j')).toBeTruthy();
    expect(screen.getByText('+60 L')).toBeTruthy(); // 30 × 3 − 30
    expect(screen.getByText('+24 000 kcal')).toBeTruthy(); // 60 000 − 36 000
  });

  it('ajoute un article sous son stock minimal à la liste de rachat', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Nourriture' }),
    );
    await fireEvent.press(await screen.findByLabelText('Riz, 10 kg'));
    await fireEvent.changeText(
      await screen.findByLabelText('Stock minimal (kg)'),
      '15',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Prévenir (jours avant)'),
      '0',
    );
    await fireEvent.press(screen.getByText('Enregistrer les réglages'));
    expect(
      await screen.findByText(
        "Le délai d'alerte doit être un nombre de jours entre 1 et 3650",
      ),
    ).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Prévenir (jours avant)'),
      '',
    );
    await fireEvent.press(screen.getByText('Enregistrer les réglages'));
    expect(
      await screen.findByText('Réglages de « Riz » enregistrés.'),
    ).toBeTruthy();
    expect(screen.getByText('Sous le minimum')).toBeTruthy();

    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    await fireEvent.press(
      await screen.findByLabelText(
        'Détail du calcul : ouvrir le plan d’action',
      ),
    );
    expect(await screen.findByText('+5 kg')).toBeTruthy();
  });

  it('consomme du stock et affiche le résultat', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Eau' }));
    await fireEvent.press(await screen.findByLabelText('Eau en bidons, 30 L'));
    await fireEvent.changeText(
      await screen.findByLabelText('Quantité à retirer (L)'),
      '12',
    );
    await fireEvent.press(screen.getByLabelText('Retirer'));
    expect(
      await screen.findByText('Retiré : 12 L du lot sans date. Reste 18 L.'),
    ).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Quantité à retirer (L)'),
      '50',
    );
    await fireEvent.press(screen.getByLabelText('Retirer'));
    expect(
      await screen.findByText('Stock insuffisant : 18 disponible(s)'),
    ).toBeTruthy();
  });

  it('tient la nourriture des animaux à part, avec les rations de Mon foyer', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByLabelText('+ Ajouter un article'));
    await fireEvent.press(screen.getByLabelText('Ajouter : Animaux'));
    expect(await screen.findByText('Ajouter pour les animaux')).toBeTruthy();
    // Pas de valeur énergétique : jamais compté dans l'autonomie du foyer.
    expect(screen.queryByText('Valeur énergétique')).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'Croquettes' }));
    // Sans animal dans Mon foyer : invitation à en ajouter un.
    expect(
      screen.getByText(
        'Ajoutez l’animal et sa ration dans Mon foyer pour calculer l’autonomie.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('+ Ajouter un animal'));

    // Mon foyer › Animaux
    expect(await screen.findByText('Ration à renseigner')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Nom'), 'Rex');
    await fireEvent(screen.getByLabelText('Nom'), 'endEditing');
    await fireEvent.changeText(
      screen.getByLabelText('Croquettes par jour'),
      '300',
    );
    await fireEvent(screen.getByLabelText('Croquettes par jour'), 'endEditing');
    await fireEvent.changeText(screen.getByLabelText('Poids'), '20');
    await fireEvent(screen.getByLabelText('Poids'), 'endEditing');
    // Eau estimée d'après le poids, repère signalé.
    expect(await screen.findByText(/60 mL par kg et par jour/)).toBeTruthy();
    expect(
      screen.getByText(/croquettes 300 g \/ jour · eau 1,2 L \(potable\)/),
    ).toBeTruthy();
    // L'eau potable de Rex s'ajoute au besoin du foyer.
    expect(
      screen.getByText(/eau potable des animaux comprise : 1,2 L/),
    ).toBeTruthy();

    // Retour à la fiche : les croquettes « Pour » Rex.
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByLabelText('+ Ajouter un article'));
    await fireEvent.press(screen.getByLabelText('Ajouter : Animaux'));
    await fireEvent.press(
      await screen.findByRole('radio', { name: 'Croquettes' }),
    );
    expect(screen.getByRole('radio', { name: 'Rex' })).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Nom / Description, obligatoire'),
      'Croquettes chien',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Quantité, obligatoire'),
      '12',
    );
    await unit('kg');
    expect(screen.getByText('Autonomie : 40 jours de nourriture')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(
      await screen.findByText('« Croquettes chien » enregistré.'),
    ).toBeTruthy();
    expect(await screen.findByText(/🐾 40 jours de nourriture/)).toBeTruthy();
    await fireEvent.press(
      await screen.findByLabelText('Croquettes chien, 12 kg'),
    );
    expect(await screen.findByText('300 g / jour')).toBeTruthy();

    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    expect(await screen.findByText('Rex : croquettes 40 j')).toBeTruthy();
  });

  it('ajoute un article dans sa catégorie et signale le champ invalide', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByLabelText('+ Ajouter un article'));
    // Sept fiches, une par catégorie.
    for (const title of [
      'Eau',
      'Nourriture',
      'Armement & munitions',
      'Médical',
      'Outils',
      'Matériel & équipements',
      'Énergie',
    ]) {
      expect(screen.getByLabelText(`Ajouter : ${title}`)).toBeTruthy();
    }
    await fireEvent.press(screen.getByLabelText('Ajouter : Nourriture'));
    expect(await screen.findByText('Ajouter de la nourriture')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findByText('Champ obligatoire')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Nom / Description, obligatoire'),
      'Flocons d’avoine',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Quantité, obligatoire'),
      '2',
    );
    await unit('kg');
    await fireEvent.changeText(
      screen.getByLabelText('Date de péremption'),
      '30022027',
    );
    expect(screen.getByLabelText('Date de péremption').props.value).toBe(
      '30/02/2027',
    );
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findByText('Date invalide (JJ/MM/AAAA)')).toBeTruthy();
    // Les valeurs saisies restent en place.
    expect(
      screen.getByLabelText('Nom / Description, obligatoire').props.value,
    ).toBe('Flocons d’avoine');

    await fireEvent.changeText(
      screen.getByLabelText('Date de péremption'),
      '28/02/2027',
    );
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(
      await screen.findByText('« Flocons d’avoine » enregistré.'),
    ).toBeTruthy();
    // Retour dans la catégorie de l'article.
    await fireEvent.press(
      await screen.findByLabelText('Flocons d’avoine, 2 kg'),
    );
    expect(
      await screen.findByText(
        'Données incomplètes : non comptées dans l’autonomie',
      ),
    ).toBeTruthy();

    // L'accueil le signale, sans inventer de calories.
    await fireEvent.press(screen.getByRole('tab', { name: 'Accueil' }));
    expect(await screen.findByText('Données incomplètes')).toBeTruthy();
    expect(
      screen.getByLabelText(
        'Réserves alimentaires : 36 000 kcal, 18 j d’autonomie',
      ),
    ).toBeTruthy();
  });

  it('convertit une position en MGRS et calcule un cap', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Position' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Coordonnées' }));
    await fireEvent.changeText(screen.getByLabelText('Latitude'), '45,83265');
    await fireEvent.changeText(screen.getByLabelText('Longitude'), '6.86518');
    expect(await screen.findByText('32T LR 34199 77670')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Copier MGRS'));
    expect(Clipboard.setString).toHaveBeenCalledWith('32T LR 34199 77670');
    expect(screen.getByLabelText('MGRS copié')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Azimut' }));
    await fireEvent.changeText(
      screen.getByLabelText('Point d’arrivée (MGRS)'),
      '32T LR 34500 87800',
    );
    expect(await screen.findByText('déclinaison requise')).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Déclinaison magnétique (° Est, lue sur la carte)'),
      '2,5',
    );
    expect(screen.queryByText('déclinaison requise')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Coordonnées' }));
    await fireEvent.changeText(screen.getByLabelText('Latitude'), '85');
    expect(await screen.findByText(/Zone polaire/)).toBeTruthy();
  });

  it('remplit la position avec le GPS du téléphone', async () => {
    const ctx = await existingVault();
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        location={{
          available: true,
          getPosition: async () => ({
            latitude: 45.83265,
            longitude: 6.86518,
            accuracy: 8,
            stale: false,
          }),
        }}
      />,
    );
    await unlockWith(MASTER);
    await fireEvent.press(await screen.findByRole('tab', { name: 'Position' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Coordonnées' }));
    await fireEvent.press(screen.getByText('Utiliser ma position GPS'));
    expect(
      await screen.findByText('Position GPS · précision ± 8 m'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Latitude').props.value).toBe('45.832650');
    expect(await screen.findByText(/^32T LR 34199 77670$/)).toBeTruthy();
  });

  it('enregistre ma position comme point et donne distance et direction', async () => {
    const ctx = await existingVault();
    let fix = { latitude: 45.83265, longitude: 6.86518 };
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        location={{
          available: true,
          getPosition: async () => ({ ...fix, accuracy: 8, stale: false }),
        }}
      />,
    );
    await unlockWith(MASTER);
    await fireEvent.press(await screen.findByRole('tab', { name: 'Position' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Points' }));
    expect(await screen.findByText('Aucun point enregistré')).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('Enregistrer ma position GPS comme point'),
    );
    expect(await screen.findByText('Nouveau point')).toBeTruthy();
    expect(screen.getByLabelText('Latitude').props.value).toBe('45.832650');
    await fireEvent.changeText(screen.getByLabelText('Nom du point'), 'Maison');
    await fireEvent.press(screen.getByRole('button', { name: 'Domicile' }));
    await fireEvent.press(screen.getByText('Enregistrer le point'));
    expect(await screen.findByText('MGRS')).toBeTruthy();
    expect(screen.getByText('32T LR 34199 77670')).toBeTruthy();

    // Un peu plus loin, au sud : la fiche donne distance et direction.
    fix = { latitude: 45.82365, longitude: 6.86518 };
    await fireEvent.press(screen.getByText('Actualiser ma position'));
    expect(await screen.findByText('1,0 km')).toBeTruthy();
    expect(screen.getByLabelText('Direction : nord')).toBeTruthy();

    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await fireEvent.press(screen.getByText('Partager par SMS'));
    expect(open).toHaveBeenCalledWith(
      `sms:?body=${encodeURIComponent(
        'Maison : 45.83265, 6.86518 · MGRS 32T LR 34199 77670',
      )}`,
    );
    open.mockRestore();

    await fireEvent.press(screen.getByLabelText('Retour aux points'));
    expect(
      await screen.findByLabelText('Maison, Domicile, 1,0 km · nord (0°)'),
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('Maison, Domicile, 1,0 km · nord (0°)'),
    );
    await fireEvent.press(await screen.findByText('Supprimer'));
    await fireEvent.press(screen.getByText('Supprimer le point'));
    expect(await screen.findByText('Aucun point enregistré')).toBeTruthy();
  });

  it('demande confirmation avant de partager une cache', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Position' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Points' }),
    );
    await fireEvent.press(await screen.findByText('Saisir'));
    await fireEvent.changeText(
      screen.getByLabelText('Nom du point'),
      'Réserve',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Cache' }));
    await fireEvent.changeText(
      screen.getByLabelText('Ou référence MGRS'),
      '32T LR 34199 77670',
    );
    await fireEvent.press(screen.getByText('Enregistrer le point'));
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await fireEvent.press(await screen.findByText('Partager par SMS'));
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByText(/Point sensible/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Partager quand même'));
    expect(open).toHaveBeenCalledTimes(1);
    open.mockRestore();
  });

  it('télécharge une zone de carte et la supprime', async () => {
    const ctx = await existingVault();
    const urls: string[] = [];
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        location={{
          available: true,
          getPosition: async () => ({
            latitude: 45.92,
            longitude: 6.87,
            accuracy: 8,
            stale: false,
          }),
        }}
        tileFetch={async url => {
          urls.push(url);
          return 'data:image/png;base64,AAAA';
        }}
      />,
    );
    await unlockWith(MASTER);
    await fireEvent.press(await screen.findByRole('tab', { name: 'Position' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Carte' }));
    expect(await screen.findByText(/Aucune zone téléchargée/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Télécharger une zone'));
    await fireEvent.press(screen.getByRole('button', { name: '2 km' }));
    await fireEvent.changeText(
      screen.getByLabelText('Nom de la zone'),
      'Village',
    );
    await fireEvent.press(screen.getByLabelText('Télécharger la zone de 2 km'));
    expect(
      await screen.findByText('« Village » est disponible hors ligne.'),
    ).toBeTruthy();
    expect(urls.length).toBeGreaterThan(300);
    expect(urls[0]).toContain('data.geopf.fr');
    expect(
      await screen.findByText(/Place occupée par les cartes/),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Supprimer la zone Village'));
    await fireEvent.press(screen.getByText('Supprimer la carte'));
    expect(await screen.findByText(/Aucune zone téléchargée/)).toBeTruthy();
  });

  it('enregistre un trajet, guide vers le départ et le garde', async () => {
    const ctx = await existingVault();
    // Une marche vers le nord, une mesure toutes les 5 s.
    let step = 0;
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        location={{
          available: true,
          getPosition: async () => ({
            latitude: 45.9 + 0.0009 * step++,
            longitude: 6.87,
            accuracy: 8,
            stale: false,
          }),
        }}
      />,
    );
    await unlockWith(MASTER);
    await fireEvent.press(await screen.findByRole('tab', { name: 'Position' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Carte' }));
    expect(await screen.findByText('Aucun trajet enregistré.')).toBeTruthy();
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      await fireEvent.press(screen.getByText('Enregistrer mon trajet'));
      for (let k = 0; k < 3; k++) {
        await act(() => jest.advanceTimersByTimeAsync(5000));
      }
    } finally {
      jest.useRealTimers();
    }
    expect(await screen.findByText(/^Enregistrement : 300 m/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Retour au départ'));
    expect(await screen.findByText('300 m')).toBeTruthy();
    await fireEvent.press(screen.getByText('Arrêter et garder le trajet'));
    expect(
      await screen.findByText(/» gardé dans « Mes trajets »\.$/),
    ).toBeTruthy();
    expect(screen.getByLabelText(/^Afficher « Trajet du /)).toBeTruthy();
  });

  it('ajoute un point de cueillette depuis la carte, au viseur', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Position' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Carte' }));
    // Une bulle à la fois : celle des points vient après celle de l'écran.
    expect(screen.queryByText(/^Marquez vos repères/)).toBeNull();
    await fireEvent.press(
      await screen.findByLabelText('Compris : fermer l’aide'),
    );
    expect(await screen.findByText(/^Marquez vos repères/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Ajouter un point de repère'));
    await fireEvent.press(await screen.findByText('Choisir sur la carte'));
    await fireEvent.press(await screen.findByText('Placer ici'));
    expect(await screen.findByText('Nouveau point')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cueillette' }));
    expect(screen.getByLabelText('Nom du point').props.value).toBe(
      'Cueillette',
    );
    await fireEvent.press(screen.getByLabelText('Récolte en Sep'));
    await fireEvent.press(screen.getByLabelText('Récolte en Oct'));
    await fireEvent.press(screen.getByText('Enregistrer le point'));
    expect(await screen.findByText('Récolte : sep · oct')).toBeTruthy();
  });

  it('affiche les vraies quantités sur l’accueil, les stocks et les guides', async () => {
    await openApp();
    expect(
      screen.getByLabelText(/^Eau disponible : 30 L, 10 j d’autonomie/),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        'Réserves alimentaires : 36 000 kcal, 18 j d’autonomie',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Données incomplètes')).toBeNull();

    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    expect(await screen.findByLabelText('Eau : 30 L, 1 article')).toBeTruthy();
    expect(
      screen.getByLabelText('Nourriture : 36 000 kcal, 1 article'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Outils : 0 article')).toBeTruthy();
    // Sans arme : pas de carte Armement vide, la puce reste.
    expect(screen.queryByLabelText(/^Armement :/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Armement' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('tab', { name: 'Fiches' }));
    const firstAid = BUNDLED_GUIDES.filter(g => g.category === 'Santé').length;
    await fireEvent.press(
      await screen.findByLabelText(`Santé, ${firstAid} fiches`),
    );
    expect(await screen.findByText('Hypothermie')).toBeTruthy();
    expect(screen.queryByText('Rendre l’eau potable')).toBeNull();

    // Schéma pas à pas : étapes encadrées reliées par des flèches.
    await fireEvent.press(screen.getByText('Bilan rapide d’une victime'));
    expect(
      await screen.findByText('SÉCURISER la zone et se protéger'),
    ).toBeTruthy();
    expect(screen.getAllByText('↓')).toHaveLength(3);
    expect(screen.queryByText(/^◇/)).toBeNull();
  });

  it('signale sur l’accueil les lots périmés et à consommer sous 30 jours', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, { masterPin: MASTER });
    const repo = new InventoryRepository(db);
    const today = localToday();
    for (const [name, days] of [
      ['Lait', 40],
      ['Pâtes', 20],
      ['Bouteilles', -3],
      ['Compote', 10],
    ] as const) {
      await repo.createItem(
        { name, category: 'food', unit: 'unit', caloriesPerUnit: 100 },
        { quantity: 2, expirationDate: addDays(today, days) },
      );
    }
    db.close();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');

    expect(screen.getByLabelText('1 lot périmé. Ouvrir le stock')).toBeTruthy();
    expect(screen.getByText('Bouteilles')).toBeTruthy();
    expect(
      screen.getByLabelText(
        '2 lots à consommer sous 30 jours. Ouvrir le stock',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Compote, Pâtes')).toBeTruthy();
    expect(screen.queryByText(/Lait/)).toBeNull();
    // Toutes les péremptions dans le plan d’action.
    await fireEvent.press(
      screen.getByLabelText(
        'Voir tout : plan d’action, à racheter et péremptions',
      ),
    );
    expect(await screen.findByText('Lait')).toBeTruthy();

    // « À surveiller » dans les stocks : périmé d’abord, puis sous 30 jours.
    await fireEvent.press(screen.getByLabelText('Retour à l’accueil'));
    await fireEvent.press(
      await screen.findByLabelText('1 lot périmé. Ouvrir le stock'),
    );
    const watched = await screen.findAllByLabelText(
      /^(Bouteilles|Compote|Pâtes|Lait), /,
    );
    expect(watched.map(w => w.props.accessibilityLabel.split(',')[0])).toEqual([
      'Bouteilles',
      'Compote',
      'Pâtes',
    ]);
    expect(
      screen.getByRole('button', { name: 'À surveiller · 3' }).props
        .accessibilityState,
    ).toEqual({ selected: true });
  });

  it('retire bidon par bidon l’eau saisie avant les fiches', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, { masterPin: MASTER });
    await new InventoryRepository(db).createItem(
      {
        name: 'Bidons garage',
        category: 'water',
        unit: 'L',
        packageSize: 10,
      },
      { quantity: 30 },
    );
    db.close();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Eau' }));
    await fireEvent.press(await screen.findByLabelText('Bidons garage, 30 L'));
    expect(await screen.findByText('3 bidons de 10 L')).toBeTruthy();

    await fireEvent.press(screen.getByText('Retirer 1 bidon (10 L)'));
    expect(
      await screen.findByText('Retiré : 10 L du lot sans date. Reste 20 L.'),
    ).toBeTruthy();

    // « − » de la ligne : 1 L, pas un bidon entier ; bidon entamé affiché.
    await fireEvent.press(
      screen.getByLabelText('Retirer 1 L de Bidons garage'),
    );
    expect(
      await screen.findByText('Bidons garage : 1 L retiré. Reste 19.'),
    ).toBeTruthy();
    expect(screen.getByText('1 bidon plein + 1 entamé (9 L)')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Nombre de bidons'), '2');
    await fireEvent.press(screen.getByLabelText('Ajouter au stock existant'));
    expect(
      await screen.findByText('Stock de « Bidons garage » complété.'),
    ).toBeTruthy();
    expect(screen.getByText('3 bidons pleins + 1 entamé (9 L)')).toBeTruthy();
  });

  it('enregistre une arme et compte ses munitions par calibre', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Armement' }),
    );
    expect(await screen.findByText(/Aucune arme enregistrée/)).toBeTruthy();

    await fireEvent.press(screen.getByText('Ajouter une arme'));
    expect(await screen.findByText('Ajouter une arme / munition')).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: 'Arme', selected: true }),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findAllByText('Champ obligatoire')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Nom / Modèle, obligatoire'),
      'Browning B525',
    );
    await pick('Type', 'Fusil (canon lisse)');
    await fireEvent.changeText(
      screen.getByLabelText('Calibre, obligatoire'),
      '12/70',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Numéro de série'),
      'AB1234',
    );
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(
      await screen.findByText('« Browning B525 » enregistré.'),
    ).toBeTruthy();
    expect(screen.getByText('Aucune munition')).toBeTruthy();

    // Munitions : 10 boîtes de 25 au même calibre, saisi autrement.
    await fireEvent.press(
      screen.getByLabelText('+ Ajouter : Armement & munitions'),
    );
    expect(
      await screen.findByRole('tab', { name: 'Munition', selected: true }),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Date de péremption')).toBeNull();
    await fireEvent.changeText(
      screen.getByLabelText('Nom / Modèle, obligatoire'),
      'Cartouches plomb 7',
    );
    await fireEvent.changeText(screen.getByLabelText('Calibre'), '12 / 70');
    await fireEvent.changeText(
      screen.getByLabelText('Quantité, obligatoire'),
      '10',
    );
    await unit('boîte(s)');
    await fireEvent.changeText(
      screen.getByLabelText('Cartouches par boîte'),
      '25',
    );
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(
      await screen.findByText('« Cartouches plomb 7 » enregistré.'),
    ).toBeTruthy();
    expect(screen.getByText(/10 boîtes de 25 cartouches/)).toBeTruthy();

    await fireEvent.press(
      screen.getByLabelText('Browning B525, 12/70, 250 munitions'),
    );
    // Numéro de série masqué tant qu'on ne demande pas à le voir.
    expect(await screen.findByText('Fusil (canon lisse)')).toBeTruthy();
    expect(screen.queryByText('AB1234')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Afficher le numéro de série'));
    expect(await screen.findByText('AB1234')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Tous' }));
    expect(
      await screen.findByLabelText(
        'Armement : 250 munitions, 1 arme, 1 article',
      ),
    ).toBeTruthy();
  });

  it('enregistre une arme manuelle, fiche séparée, flèches sur la fiche', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Armement' }),
    );
    await fireEvent.press(await screen.findByText('Ajouter une arme'));
    await fireEvent.press(
      await screen.findByRole('tab', { name: 'Arme manuelle' }),
    );
    // Pas de calibre ni de type d'arme à feu dans cette fiche.
    expect(screen.queryByLabelText('Calibre, obligatoire')).toBeNull();
    await fireEvent.press(
      within(await screen.findByLabelText('Saisie rapide')).getByRole(
        'button',
        { name: 'Arbalète' },
      ),
    );
    expect(screen.getByLabelText('Carreaux').props.value).toBe('12');
    await fireEvent.changeText(screen.getByLabelText('Carreaux'), '7');
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findByText('« Arbalète » enregistré.')).toBeTruthy();

    await fireEvent.press(
      screen.getByLabelText('Arbalète, Arbalète · 175 lb, 7 carreaux'),
    );
    expect(await screen.findByText('Sur la fiche : 7 carreaux')).toBeTruthy();
    expect(screen.queryByText(/Munitions en/)).toBeNull();
    await fireEvent.press(screen.getByLabelText('Retirer 1 (7 carreaux)'));
    expect(await screen.findByText('Arbalète : 6 carreaux.')).toBeTruthy();
    // La fiche reste ouverte : un autre appui, et l'alerte apparaît.
    await fireEvent.press(screen.getByLabelText('Retirer 1 (6 carreaux)'));
    expect(await screen.findByText('À racheter : 5 carreaux')).toBeTruthy();
  });

  it('ajoute des munitions depuis la fiche d’une arme existante', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, { masterPin: MASTER });
    await new ArmoryRepository(db).createWeapon({
      model: 'Browning B525',
      kind: 'shotgun',
      caliber: '12/70',
    });
    db.close();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Armement' }),
    );
    await fireEvent.press(
      await screen.findByLabelText('Browning B525, 12/70, 0 munition'),
    );
    expect(
      await screen.findByText('Aucune munition de ce calibre en stock.'),
    ).toBeTruthy();

    // Le calibre de l'arme est déjà rempli.
    await fireEvent.press(
      screen.getByLabelText('Ajouter des munitions en 12/70'),
    );
    expect(
      await screen.findByRole('tab', { name: 'Munition', selected: true }),
    ).toBeTruthy();
    expect(screen.getByLabelText('Calibre').props.value).toBe('12/70');
    await fireEvent.changeText(
      screen.getByLabelText('Quantité, obligatoire'),
      '50',
    );
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(
      await screen.findByText('« Munitions 12/70 » enregistré.'),
    ).toBeTruthy();

    // La fiche de l'arme liste ce stock et permet de le compléter.
    await fireEvent.press(
      screen.getByLabelText('Browning B525, 12/70, 50 munitions'),
    );
    await fireEvent.press(
      await screen.findByLabelText(
        'Compléter « Munitions 12/70 », 50 cartouches',
      ),
    );
    expect(
      await screen.findByLabelText('Ajouter au stock existant'),
    ).toBeTruthy();
  });

  it('supprime un lot puis tout un article, après confirmation', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, { masterPin: MASTER });
    const repo = new InventoryRepository(db);
    const item = await repo.createItem(
      { name: 'Bidons cave', category: 'water', unit: 'L' },
      { quantity: 10, expirationDate: '2030-01-31' },
    );
    await repo.addLot(item.id, { quantity: 5 });
    db.close();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Eau' }));
    await fireEvent.press(await screen.findByLabelText('Bidons cave, 15 L'));

    // Un lot : confirmation, puis seul ce lot disparaît.
    await fireEvent.press(
      await screen.findByLabelText('Supprimer le lot 5 L, non périssable'),
    );
    await fireEvent.press(screen.getByText('Supprimer ce lot'));
    expect(
      await screen.findByText('Lot supprimé : 5 L, non périssable.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Bidons cave, 10 L')).toBeTruthy();

    // L'article entier : « Annuler » ne supprime rien.
    await fireEvent.press(screen.getByLabelText('Supprimer « Bidons cave »'));
    expect(screen.getByText(/Cette action est définitive/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Annuler'));
    expect(screen.getByLabelText('Bidons cave, 10 L')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Supprimer « Bidons cave »'));
    await fireEvent.press(screen.getByText('Oui, supprimer'));
    expect(await screen.findByText('« Bidons cave » supprimé.')).toBeTruthy();
    expect(screen.queryByLabelText(/^Bidons cave,/)).toBeNull();
  });

  it('supprime depuis la fiche modifiée et efface une fiche d’ajout', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Nourriture' }),
    );

    // Fiche d'ajout : la corbeille efface la saisie, sans rien enregistrer.
    await fireEvent.press(screen.getByLabelText('+ Ajouter : Nourriture'));
    await fireEvent.changeText(
      await screen.findByLabelText('Nom / Description, obligatoire'),
      'Pâtes',
    );
    await fireEvent.press(screen.getByLabelText('Effacer la saisie'));
    await fireEvent.press(screen.getByLabelText('Oui, tout effacer'));
    expect(
      screen.getByLabelText('Nom / Description, obligatoire').props.value,
    ).toBe('');
    await fireEvent.press(screen.getByLabelText('Retour'));

    // Fiche existante : suppression après confirmation.
    await fireEvent.press(await screen.findByLabelText('Riz, 10 kg'));
    await fireEvent.press(await screen.findByText('Modifier la fiche'));
    await fireEvent.press(
      await screen.findByLabelText('Supprimer cette fiche'),
    );
    expect(
      screen.getByText(
        'Supprimer « Riz » et tout son stock ? Cette action est définitive.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Annuler'));
    expect(screen.queryByText(/Cette action est définitive/)).toBeNull();
    await fireEvent.press(screen.getByLabelText('Supprimer cette fiche'));
    await fireEvent.press(screen.getByLabelText('Oui, supprimer'));
    expect(await screen.findByText('« Riz » supprimé.')).toBeTruthy();
    expect(screen.queryByLabelText('Riz, 10 kg')).toBeNull();
  });

  it('« retour » d’Android remonte d’un cran, jusqu’à l’Accueil', async () => {
    await openApp();
    const back = async () => {
      let handled = false;
      await act(async () => {
        handled = pressBack();
      });
      return handled;
    };
    // Fiche guide → dossier → toutes les catégories → Accueil.
    await fireEvent.press(screen.getByRole('tab', { name: 'Fiches' }));
    await fireEvent.press(
      await screen.findByLabelText(/^Équipement et protection, \d+ fiches?$/),
    );
    await fireEvent.press(
      await screen.findByText(
        'Protections balistiques — NIJ IIIA, III, IV et casque FAST',
      ),
    );
    expect(await screen.findByText('Tableau comparatif')).toBeTruthy();
    expect(await back()).toBe(true);
    expect(await screen.findByText('Toutes les catégories')).toBeTruthy();
    expect(screen.queryByText('Tableau comparatif')).toBeNull();
    expect(await back()).toBe(true);
    expect(screen.queryByText('Toutes les catégories')).toBeNull();
    expect(await back()).toBe(true);
    expect(await screen.findByText('Autonomie du foyer')).toBeTruthy();
    // Écran secondaire : retour à la section d'où il a été ouvert.
    await fireEvent.press(screen.getByLabelText('Réglages'));
    expect(await screen.findByText('Mode lumière rouge')).toBeTruthy();
    expect(await back()).toBe(true);
    expect(await screen.findByText('Autonomie du foyer')).toBeTruthy();
    // Stocks : d'un dossier à « Tous », puis à l'Accueil.
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press((await screen.findAllByText('Documents'))[0]);
    expect(await screen.findByText('Ajouter un document')).toBeTruthy();
    expect(await back()).toBe(true);
    expect(screen.queryByText('Ajouter un document')).toBeNull();
    expect(await back()).toBe(true);
    expect(await screen.findByText('Autonomie du foyer')).toBeTruthy();
    // À l'Accueil, Android garde la main (sortie de l'application).
    expect(await back()).toBe(false);
  });

  it('cherche dans les fiches sans tenir compte des accents', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Fiches' }));
    await fireEvent.changeText(
      await screen.findByLabelText('Rechercher une fiche'),
      'severe',
    );
    await fireEvent.press(await screen.findByText('Hypothermie'));
    expect(await screen.findByText('Retour aux résultats')).toBeTruthy();
    expect(
      screen.getByText(
        'Mettre la victime à l’abri du vent et l’isoler du sol.',
      ),
    ).toBeTruthy();
  });

  it('ouvre la fiche balistique et coche sa liste de contrôle', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Fiches' }));
    await fireEvent.press(
      await screen.findByLabelText(/^Équipement et protection, \d+ fiches?$/),
    );
    await fireEvent.press(
      await screen.findByText(
        'Protections balistiques — NIJ IIIA, III, IV et casque FAST',
      ),
    );
    expect(await screen.findByText('Tableau comparatif')).toBeTruthy();
    expect(screen.getByText('En bref')).toBeTruthy();
    expect(screen.getByText(/^\d+ min de lecture$/)).toBeTruthy();
    expect(screen.getByText('Sources officielles citées')).toBeTruthy();
    expect(screen.queryByText(/^Fiche à revoir/)).toBeNull();
    expect(screen.getByText('Sources et références')).toBeTruthy();
    expect(screen.getByText('0 sur 9 vérifiés')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('checkbox', {
        name: 'Étiquette et traçabilité lisibles',
      }),
    );
    expect(
      await screen.findByText(
        /^1 sur 9 vérifiés · dernier contrôle le \d{2}\/\d{2}\/\d{4}$/,
      ),
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('Nouveau contrôle : tout décocher'),
    );
    expect(await screen.findByText('0 sur 9 vérifiés')).toBeTruthy();
    // Fermeture : retour à la liste du dossier.
    await fireEvent.press(
      screen.getByText('Retour : Équipement et protection'),
    );
    expect(
      (await screen.findAllByText('Équipement et protection')).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText('Tableau comparatif')).toBeNull();

    await fireEvent.changeText(
      screen.getByLabelText('Rechercher une fiche'),
      'casque FAST',
    );
    expect(
      await screen.findByText(
        'Protections balistiques — NIJ IIIA, III, IV et casque FAST',
      ),
    ).toBeTruthy();
  });

  it('ouvre une fiche en blocs et ses liens vers le stock et le simulateur', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Fiches' }));
    await fireEvent.press(await screen.findByLabelText(/^Eau potable, /));
    await fireEvent.press(await screen.findByText('Coupure d’eau courante'));
    expect(await screen.findByText('Les 3 actions prioritaires')).toBeTruthy();
    expect(screen.getByText('À ne surtout pas faire')).toBeTruthy();
    // « Pendant » est ouvert d'abord ; « Après » remplace son contenu.
    expect(
      screen.getByRole('tab', { name: 'Pendant', selected: true }),
    ).toBeTruthy();
    expect(screen.getByText('Quelle eau pour quel usage')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Après' }));
    expect(
      await screen.findByText('Renouveler et dater la réserve utilisée.'),
    ).toBeTruthy();
    expect(screen.queryByText('Quelle eau pour quel usage')).toBeNull();
    // Références cliquables et date de vérification propre à la fiche.
    expect(screen.getByText('Sources en ligne')).toBeTruthy();
    expect(screen.getByText('Vérifiée : octobre 2026')).toBeTruthy();
    // Stock réel du coffre, puis simulateur sur le bon scénario.
    expect(
      await screen.findByLabelText(
        /^Mon stock d’eau\. \d+ L · \d+ j pour \d+ personnes?$/,
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/^Simuler : Coupure d’eau\./));
    expect(
      await screen.findByText(
        'Plus d’eau au robinet : boire et cuisiner sur vos réserves.',
      ),
    ).toBeTruthy();
    // Retour : la fiche est rouverte.
    await act(async () => {
      pressBack();
    });
    expect(await screen.findByText('Les 3 actions prioritaires')).toBeTruthy();
    // Consignes locales : la fiche qui renvoie au DICRIM et au PFMS.
    await fireEvent.press(
      screen.getByLabelText(/^Consignes officielles locales\./),
    );
    expect(
      await screen.findByText('Évaluer les risques de son logement'),
    ).toBeTruthy();
    expect(
      screen.getByText(/plan familial de mise en sûreté \(PFMS\)/),
    ).toBeTruthy();
  });

  it('affiche les étapes illustrées du garrot et les volets des médicaments', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Fiches' }));
    await fireEvent.press(await screen.findByLabelText(/^Santé, /));
    await fireEvent.press(
      await screen.findByText('Hémorragie : poser un garrot'),
    );
    expect(await screen.findByText('Les 3 actions prioritaires')).toBeTruthy();
    expect(screen.getByText('Repérer la plaie')).toBeTruthy();
    expect(screen.getByText('Noter l’heure')).toBeTruthy();
    expect(screen.getByText('0 sur 3 vérifiés')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/^Ma trousse de secours\./));
    expect((await screen.findAllByText('Médical')).length).toBeGreaterThan(0);

    await fireEvent.press(screen.getByRole('tab', { name: 'Fiches' }));
    expect(await screen.findByText('Les 3 actions prioritaires')).toBeTruthy();
    await fireEvent.press(screen.getByText('Retour : Santé'));
    await fireEvent.press(
      await screen.findByText('Médicaments courants : usages et précautions'),
    );
    const fold = await screen.findByRole('button', { name: 'Paracétamol' });
    expect(screen.queryByText(/Un surdosage peut détruire le foie/)).toBeNull();
    await fireEvent.press(fold);
    expect(
      await screen.findByText(/Un surdosage peut détruire le foie/),
    ).toBeTruthy();
  });

  it('range les fiches par dossier et met en forme le morse', async () => {
    await openApp();
    await fireEvent.press(screen.getByRole('tab', { name: 'Fiches' }));
    await screen.findByLabelText(/^Gestion de crise, \d+ fiches$/);
    const folders = screen
      .getAllByRole('button')
      .map(b => String(b.props.accessibilityLabel ?? ''))
      .filter(label => / fiches?$/.test(label))
      .map(label => label.replace(/, \d+ fiches?$/, ''));
    expect(folders).toEqual([...GUIDE_FOLDERS]);

    await fireEvent.press(screen.getByLabelText(/^Communication, /));
    await fireEvent.press(await screen.findByText('Code morse'));
    expect(await screen.findByText('Lettres')).toBeTruthy();
    expect(screen.getByText('SOS ···–––···')).toBeTruthy();
  });
});

describe('bibliothèque', () => {
  it('ajoute un PDF entier, le lit et reprend à la dernière page', async () => {
    const file = Buffer.from('%PDF-1.7 guide de survie urbaine');
    const written = new Map<string, Buffer>();
    const closed: string[] = [];
    let n = 0;
    const pdf: NonNullable<PhotoSource['pdf']> = {
      open: async () => {
        written.set('picked', file);
        return {
          token: 'picked',
          name: 'survie_urbaine.pdf',
          pageCount: 380,
          bytes: file.length,
        };
      },
      begin: async () => {
        const token = `t${n++}`;
        written.set(token, Buffer.alloc(0));
        return token;
      },
      append: async (token, base64) => {
        written.set(
          token,
          Buffer.concat([written.get(token)!, Buffer.from(base64, 'base64')]),
        );
      },
      load: async () => ({ pageCount: 380 }),
      render: async (_t, from, count) =>
        Array.from({ length: count }, () => 'QUJD'),
      read: async (token, offset, length) =>
        written
          .get(token)!
          .subarray(offset, offset + length)
          .toString('base64'),
      close: async token => {
        closed.push(token);
      },
    };
    const ctx = await existingVault();
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        photoSource={{
          available: true,
          take: async () => null,
          pick: async () => null,
          pdf,
        }}
      />,
    );
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Fiches' }));
    await fireEvent.press(
      await screen.findByLabelText('Bibliothèque, 0 livres'),
    );
    await fireEvent.press(await screen.findByText('Ajouter un PDF'));
    // Le livre ajouté s'ouvre : 380 pages, reconstitué à l'identique.
    expect(await screen.findByText('1 / 380')).toBeTruthy();
    expect(screen.getByText('survie urbaine')).toBeTruthy();
    expect([...written.values()].some(b => b.equals(file) && b !== file)).toBe(
      true,
    );
    await fireEvent.press(screen.getByLabelText('Avancer de 10 pages'));
    expect(await screen.findByText('11 / 380')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Page suivante'));
    expect(await screen.findByText('12 / 380')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Retour à la bibliothèque'));
    expect(
      await screen.findByText(/380 pages · .* · reprendre p\. 12/),
    ).toBeTruthy();
    expect(closed).toContain('picked');
    await fireEvent.press(screen.getByLabelText(/^survie urbaine,/));
    expect(await screen.findByText('12 / 380')).toBeTruthy();
  });
});

describe('photos et documents', () => {
  const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsL';

  async function openWithCamera(photoSource: PhotoSource) {
    const ctx = await existingVault();
    await render(
      <AppRoot
        manager={ctx.manager}
        content={content}
        photoSource={photoSource}
      />,
    );
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
  }

  async function addGlock() {
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Armement' }),
    );
    await fireEvent.press(await screen.findByText('Ajouter une arme'));
    await fireEvent.changeText(
      await screen.findByLabelText('Nom / Modèle, obligatoire'),
      'Glock 17',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Calibre, obligatoire'),
      '9x19',
    );
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    await fireEvent.press(
      await screen.findByLabelText('Glock 17, 9x19, 0 munition'),
    );
  }

  it('photographie une arme, affiche et supprime la photo', async () => {
    await openWithCamera({
      available: true,
      take: async () => JPEG,
      pick: async () => null,
    });
    await addGlock();
    expect(await screen.findByText(/Aucune photo/)).toBeTruthy();

    await fireEvent.press(screen.getByText('Photographier'));
    const thumb = await screen.findByLabelText('Photo 1 de Glock 17');
    // Galerie annulée : rien n'est ajouté.
    await fireEvent.press(
      screen.getByLabelText('Choisir une image dans la galerie'),
    );
    expect(screen.queryByLabelText('Photo 2 de Glock 17')).toBeNull();

    await fireEvent.press(thumb);
    await fireEvent.press(await screen.findByText('Supprimer la photo'));
    await fireEvent.press(await screen.findByText('Supprimer'));
    expect(await screen.findByText(/Aucune photo/)).toBeTruthy();
  });

  it('ne verrouille pas le coffre pendant la prise de photo', async () => {
    const emit = captureAppState();
    await openWithCamera({
      available: true,
      // L'appareil photo passe l'application en arrière-plan.
      take: () =>
        whileAway(async () => {
          emit.raw('background');
          emit.raw('active');
          return JPEG;
        }),
      pick: async () => null,
    });
    await addGlock();
    await fireEvent.press(screen.getByText('Photographier'));
    expect(await screen.findByLabelText('Photo 1 de Glock 17')).toBeTruthy();
    expect(screen.queryByText('Saisissez votre code')).toBeNull();

    // Hors photo, le délai de 40 secondes s'applique.
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValue(1_800_000_000_000);
    await emit('background');
    now.mockReturnValue(1_800_000_000_000 + 41_000);
    await emit('active');
    expect(await screen.findByText('Saisissez votre code')).toBeTruthy();
    now.mockRestore();
  });

  it('scanne les pages d’un document dès sa création', async () => {
    const scan = jest.fn(async (max: number) =>
      max >= 2 ? [JPEG, JPEG] : [JPEG],
    );
    await openWithCamera({
      available: true,
      take: async () => JPEG,
      pick: async () => null,
      scan,
    });
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByLabelText('Documents : 0 document'),
    );
    await fireEvent.press(await screen.findByText('Ajouter un document'));
    expect(screen.getByText('Pages du document (0 / 100)')).toBeTruthy();
    await fireEvent.press(screen.getByText('Scanner le document'));
    expect(await screen.findByText('Pages du document (2 / 100)')).toBeTruthy();
    expect(scan).toHaveBeenLastCalledWith(100);
    // Une page retirée avant l'ajout.
    await fireEvent.press(screen.getByLabelText('Retirer la page 2'));
    expect(await screen.findByText('Pages du document (1 / 100)')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Passeport' }));
    await fireEvent.press(screen.getByText('Ajouter le document'));
    expect(
      await screen.findByText('« Passeport » ajouté avec 1 page.'),
    ).toBeTruthy();
    expect(screen.getByText('Pages et photos (1 / 100)')).toBeTruthy();
    expect(screen.getByLabelText('Page 1 de Passeport')).toBeTruthy();

    // D'autres pages depuis la fiche : le scanner reçoit la place restante.
    await fireEvent.press(screen.getByText('Scanner d’autres pages'));
    expect(await screen.findByLabelText('Page 3 de Passeport')).toBeTruthy();
    expect(scan).toHaveBeenLastCalledWith(99);
  });

  it('enregistre un document et signale son renouvellement', async () => {
    await openWithCamera({
      available: true,
      take: async () => JPEG,
      pick: async () => null,
    });
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByLabelText('Documents : 0 document'),
    );
    await fireEvent.press(await screen.findByText('Ajouter un document'));
    await fireEvent.press(screen.getByRole('button', { name: 'Passeport' }));
    await fireEvent.changeText(
      screen.getByLabelText('Titulaire (facultatif)'),
      'Camille Martin',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Numéro (facultatif)'),
      '18AB12345',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Date d’expiration (JJ/MM/AAAA, facultatif)'),
      '30/02/2027',
    );
    await fireEvent.press(screen.getByText('Ajouter le document'));
    expect(await screen.findByText('Date invalide (JJ/MM/AAAA)')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByLabelText('Date d’expiration (JJ/MM/AAAA, facultatif)'),
      addDays(localToday(), 30).split('-').reverse().join('/'),
    );
    await fireEvent.press(screen.getByText('Ajouter le document'));
    expect(
      await screen.findByText(
        '« Passeport » ajouté. Vous pouvez maintenant le photographier.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText('Passeport, Passeport, À renouveler'),
    ).toBeTruthy();
    expect(screen.getByText('N° : 18AB12345')).toBeTruthy();
    await fireEvent.press(screen.getByText('Photographier'));
    expect(await screen.findByLabelText('Page 1 de Passeport')).toBeTruthy();
    expect(screen.getByText('Pages et photos (1 / 100)')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Tous' }));
    expect(
      await screen.findByLabelText('Documents : 1 document, 1 à renouveler'),
    ).toBeTruthy();
  });
});

describe('fiches par type de produit', () => {
  async function openForm(title: string) {
    const ctx = await existingVault();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByLabelText('+ Ajouter un article'));
    await fireEvent.press(screen.getByLabelText(`Ajouter : ${title}`));
  }

  it('garde la saisie interrompue par le verrouillage et la propose à l’accueil', async () => {
    const emit = captureAppState();
    await openForm('Nourriture');
    await fireEvent.changeText(
      screen.getByLabelText('Nom / Description, obligatoire'),
      'Riz basmati',
    );
    const now = jest.spyOn(Date, 'now');
    const start = 1_800_000_000_000;
    now.mockReturnValue(start);
    await emit('background');
    now.mockReturnValue(start + 41_000);
    await emit('active');
    expect(
      await screen.findByText(
        'Coffre verrouillé : plus de 40 secondes hors de Fenrir.',
      ),
    ).toBeTruthy();
    now.mockRestore();
    await unlockWith(MASTER);
    expect(
      await screen.findByText(/^Saisie interrompue : « Riz basmati »/),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('Reprendre la saisie'));
    expect(
      (await screen.findByLabelText('Nom / Description, obligatoire')).props
        .value,
    ).toBe('Riz basmati');
  });

  it('enchaîne les saisies avec « Enregistrer et ajouter un autre »', async () => {
    await openForm('Nourriture');
    await fireEvent.press(
      within(await screen.findByLabelText('Saisie rapide')).getByRole(
        'button',
        { name: 'Lentilles' },
      ),
    );
    await fireEvent.changeText(
      screen.getByLabelText('Quantité, obligatoire'),
      '2',
    );
    await fireEvent.press(
      screen.getByLabelText('Enregistrer et ajouter un autre'),
    );
    expect(
      await screen.findByText(
        '« Lentilles » enregistré. Fiche prête pour le suivant.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText('Nom / Description, obligatoire').props.value ?? '',
    ).toBe('');
  });

  it('remplit une fiche en quelques appuis avec la saisie rapide', async () => {
    await openForm('Nourriture');
    // Seuls les champs essentiels sont affichés d'emblée.
    expect(screen.queryByLabelText('Emplacement')).toBeNull();
    await fireEvent.press(
      within(await screen.findByLabelText('Saisie rapide')).getByRole(
        'button',
        { name: 'Lentilles' },
      ),
    );
    expect(
      screen.getByLabelText('Nom / Description, obligatoire').props.value,
    ).toBe('Lentilles');
    expect(
      within(screen.getByLabelText('Unité (Quantité)')).getByRole('radio', {
        name: 'kg',
        selected: true,
      }),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Ajouter 1 (Quantité)'));
    await fireEvent.press(screen.getByLabelText('Ajouter 1 (Quantité)'));
    await fireEvent.press(screen.getByLabelText('Ajouter 1 (Quantité)'));
    await fireEvent.press(screen.getByLabelText('Retirer 1 (Quantité)'));
    expect(screen.getByLabelText('Quantité, obligatoire').props.value).toBe(
      '2',
    );
    // Le type usuel est déjà choisi dans les détails.
    await openDetails();
    expect(
      within(screen.getByLabelText('Type d’aliment')).getByRole('radio', {
        name: 'Légumineuse',
        selected: true,
      }),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findByText('« Lentilles » enregistré.')).toBeTruthy();
    expect(screen.getByLabelText('Lentilles, 2 kg')).toBeTruthy();
  });

  it('affiche une longue liste par paquets de 40', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, {
      masterPin: MASTER,
      duressPin: DURESS,
    });
    const repo = new InventoryRepository(db);
    for (let i = 0; i < 45; i++) {
      await repo.createItem(
        {
          name: `Conserve ${String(i).padStart(2, '0')}`,
          category: 'food',
          unit: 'unit',
          caloriesPerUnit: 300,
        },
        { quantity: 2 },
      );
    }
    db.close();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Nourriture' }),
    );
    expect(await screen.findByText('Conserve 39')).toBeTruthy();
    expect(screen.queryByText('Conserve 40')).toBeNull();
    await fireEvent.press(screen.getByText('Afficher la suite (5)'));
    expect(await screen.findByText('Conserve 44')).toBeTruthy();
    expect(screen.queryByText(/^Afficher la suite/)).toBeNull();
  });

  it('remplit un sac d’évacuation sans toucher au stock du foyer', async () => {
    const ctx = await existingVault();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByLabelText('Sacs d’évacuation : 0 sac'),
    );
    expect(screen.getByText('Aucun sac d’évacuation.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Nouveau sac'));
    await fireEvent.changeText(
      screen.getByLabelText('Nom du sac'),
      'Sac de Léa',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Pour qui (facultatif)'),
      'Léa',
    );
    await fireEvent.press(screen.getByText('Créer le sac'));
    expect(await screen.findByText('Ce sac est vide.')).toBeTruthy();
    expect(screen.getByText('Sac de Léa')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('+ Ajouter dans le sac'));
    await fireEvent.press(screen.getByLabelText('Ajouter : Nourriture'));
    await fireEvent.press(
      within(await screen.findByLabelText('Saisie rapide')).getByRole(
        'button',
        { name: 'Lentilles' },
      ),
    );
    await fireEvent.changeText(
      screen.getByLabelText('Quantité, obligatoire'),
      '2',
    );
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    // Retour dans le sac, pas dans la catégorie Eau.
    expect(await screen.findByText('« Lentilles » enregistré.')).toBeTruthy();
    expect(screen.getByText('Sac de Léa')).toBeTruthy();
    expect(screen.getByLabelText('Lentilles, 2 kg')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Tous les sacs'));
    expect(
      await screen.findByLabelText('Sac Sac de Léa : 1 article'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Tous' }));
    // Le stock du foyer est inchangé.
    expect(
      await screen.findByLabelText('Nourriture : 36 000 kcal, 1 article'),
    ).toBeTruthy();
  });

  it('range piles et batteries dans la catégorie Énergie', async () => {
    await openForm('Énergie');
    expect(await screen.findByText('Ajouter de l’énergie')).toBeTruthy();
    await fireEvent.press(
      within(screen.getByLabelText('Saisie rapide')).getByRole('button', {
        name: 'Piles AA',
      }),
    );
    expect(
      within(screen.getByLabelText('Type d’énergie')).getByRole('radio', {
        name: 'Piles / accus',
        selected: true,
      }),
    ).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Quantité, obligatoire'),
      '3',
    );
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findByText('« Piles AA » enregistré.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Tous' }));
    expect(await screen.findByLabelText('Énergie : 1 article')).toBeTruthy();
    // Le matériel ne propose plus de type « Énergie ».
    await fireEvent.press(screen.getByLabelText('+ Ajouter un article'));
    await fireEvent.press(
      screen.getByLabelText('Ajouter : Matériel & équipements'),
    );
    await openDetails();
    expect(
      within(await screen.findByLabelText('Type de matériel')).queryByRole(
        'radio',
        { name: 'Énergie' },
      ),
    ).toBeNull();
  });

  it('propose une valeur énergétique habituelle, comptée après confirmation', async () => {
    await openForm('Nourriture');
    await fireEvent.changeText(
      await screen.findByLabelText('Nom / Description, obligatoire'),
      'Riz basmati',
    );
    await unit('kg');
    await fireEvent.changeText(
      screen.getByLabelText('Quantité, obligatoire'),
      '4',
    );
    expect(screen.getByText(/Valeur habituelle pour « riz »/)).toBeTruthy();
    // Rien n'est rempli tant que la valeur n'est pas confirmée.
    expect(screen.getByLabelText('Valeur énergétique').props.value).toBe('');
    await fireEvent.press(screen.getByLabelText('Utiliser cette valeur'));
    expect(screen.getByLabelText('Valeur énergétique').props.value).toBe('355');
    // 4 kg × 3 550 kcal = 14 200 kcal, à 2 000 kcal par jour.
    expect(screen.getByText(/environ 7,1 jours pour 1 pers\./)).toBeTruthy();
    expect(screen.getByText('14 200 kcal')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findByText('« Riz basmati » enregistré.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Tous' }));
    expect(
      await screen.findByLabelText('Nourriture : 50 200 kcal, 2 articles'),
    ).toBeTruthy();
  });

  it('propose aussi le poids habituel d’une boîte de conserve', async () => {
    await openForm('Nourriture');
    await fireEvent.press(
      within(await screen.findByLabelText('Saisie rapide')).getByRole(
        'button',
        { name: 'Conserves' },
      ),
    );
    await fireEvent.changeText(
      screen.getByLabelText('Quantité, obligatoire'),
      '3',
    );
    expect(screen.getByText(/400 g par boîte/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Utiliser cette valeur'));
    expect(screen.getByText('1 200 kcal')).toBeTruthy();
  });

  it('saisit l’eau en nombre de contenants × contenance', async () => {
    await openForm('Eau');
    // Plus de ligne « Quantité » : seulement nombre × contenance.
    expect(
      await screen.findByLabelText('Contenance, obligatoire'),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Quantité, obligatoire')).toBeNull();
    expect(screen.getByLabelText('Nombre, obligatoire').props.value).toBe('1');
    await fireEvent.changeText(
      screen.getByLabelText('Nom / Description, obligatoire'),
      'Jerricans garage',
    );
    // Contenance manquante : erreur, rien d'enregistré.
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(
      await screen.findByText(
        'Indiquez le nombre et la contenance (en litres)',
      ),
    ).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Nombre, obligatoire'),
      '4',
    );
    await fireEvent.changeText(
      screen.getByLabelText('Contenance, obligatoire'),
      '20',
    );
    expect(screen.getByText('80 L')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findByLabelText('Jerricans garage, 80 L')).toBeTruthy();
    // La contenance est gardée : la ligne compte les jerricans.
    expect(screen.getByText(/4 bidons de 20 L/)).toBeTruthy();
  });

  it('compte les calories seulement d’après la valeur saisie', async () => {
    await openForm('Nourriture');
    await fireEvent.changeText(
      await screen.findByLabelText('Nom / Description, obligatoire'),
      'Riz basmati',
    );
    await pick('Type d’aliment', 'Féculent');
    await fireEvent.changeText(
      screen.getByLabelText('Quantité, obligatoire'),
      '2',
    );
    await unit('kg');
    await fireEvent.changeText(
      screen.getByLabelText('Valeur énergétique'),
      '350',
    );
    await fireEvent.changeText(screen.getByLabelText('Emplacement'), 'Cellier');
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findByText('« Riz basmati » enregistré.')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Riz basmati, 2 kg'));
    expect(await screen.findByText('350 kcal / 100 g')).toBeTruthy();
    expect(screen.getByText('3 500 kcal par kg')).toBeTruthy();
    expect(screen.getAllByText('Féculent').length).toBeGreaterThan(0);
    expect(screen.getByText('Cellier')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Tous' }));
    expect(
      await screen.findByLabelText('Nourriture : 43 000 kcal, 2 articles'),
    ).toBeTruthy();
  });

  it('modifie une fiche existante sans toucher à ses lots', async () => {
    await openForm('Nourriture');
    await fireEvent.press(await screen.findByLabelText('Retour'));
    await fireEvent.press(await screen.findByLabelText('Riz, 10 kg'));
    await fireEvent.press(await screen.findByText('Modifier la fiche'));
    expect(await screen.findByText('Modifier l’aliment')).toBeTruthy();
    expect(screen.queryByLabelText('Quantité, obligatoire')).toBeNull();
    await fireEvent.changeText(
      screen.getByLabelText('Nom / Description, obligatoire'),
      'Riz long',
    );
    await pick('Conservation', 'Au sec, à l’abri de l’humidité');
    await fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
    expect(await screen.findByText('« Riz long » modifié.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Riz long, 10 kg'));
    expect(
      await screen.findByText('Au sec, à l’abri de l’humidité'),
    ).toBeTruthy();
    expect(screen.getByText('3 600 kcal par kg')).toBeTruthy();
  });

  it('ne déduit pas la potabilité du contenant', async () => {
    await openForm('Eau');
    expect(await screen.findByText('Ajouter de l’eau')).toBeTruthy();
    await pick('Type de contenant', 'Jerrican / bidon');
    // Aucune potabilité cochée d'office.
    expect(
      within(screen.getByLabelText('Potabilité')).queryByRole('radio', {
        selected: true,
      }),
    ).toBeNull();
    expect(screen.queryByLabelText('Date de traitement')).toBeNull();
    await pick('Traitement', 'Ébullition');
    expect(screen.getByLabelText('Date de traitement')).toBeTruthy();
  });

  it('ne demande pas de date de péremption pour les munitions', async () => {
    await openForm('Armement & munitions');
    expect(
      await screen.findByRole('tab', { name: 'Munition', selected: true }),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Date de péremption')).toBeNull();
    // Champs facultatifs repliés, à portée d'un appui.
    expect(screen.queryByLabelText('Date de contrôle')).toBeNull();
    await openDetails();
    expect(screen.getByLabelText('Date de contrôle')).toBeTruthy();
    expect(screen.queryByLabelText('Date de péremption')).toBeNull();
    await fireEvent.press(screen.getByRole('tab', { name: 'Accessoire' }));
    expect(screen.queryByLabelText(/^Calibre/)).toBeNull();
  });
});

describe('fiche médicale', () => {
  async function openMedical() {
    const ctx = await existingVault();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(await screen.findByLabelText('+ Ajouter un article'));
    await fireEvent.press(screen.getByLabelText('Ajouter : Médical'));
    await screen.findByText('Ajouter du médical');
  }

  const save = () =>
    fireEvent.press(screen.getByLabelText('Enregistrer le stock'));
  const count = (value: string) =>
    fireEvent.changeText(screen.getByLabelText('Nombre, obligatoire'), value);

  it('reprend exactement les libellés, l’ordre et le récapitulatif', async () => {
    await openMedical();
    const order = [
      'Nom du produit, obligatoire',
      'Catégorie : non renseigné',
      'Conditionnement : non renseigné',
      'Nombre, obligatoire',
      'Date de péremption',
      'Emplacement',
      'Stock total : —',
      'Enregistrer le stock',
    ];
    // Ordre d'apparition dans l'arbre rendu.
    const seen: string[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (node === null || typeof node !== 'object') {
        return;
      }
      const { props, children } = node as {
        props?: { accessibilityLabel?: unknown };
        children?: unknown;
      };
      const label = props?.accessibilityLabel;
      if (
        typeof label === 'string' &&
        order.includes(label) &&
        !seen.includes(label)
      ) {
        seen.push(label);
      }
      walk(children);
    };
    walk(screen.toJSON());
    expect(seen).toEqual(order);
    expect(
      screen.getByLabelText('Nom du produit, obligatoire').props.placeholder,
    ).toBe('Ex. Compresses stériles');
    expect(screen.getByLabelText('Date de péremption').props.placeholder).toBe(
      'Facultative — choisir une date',
    );
    expect(screen.getByLabelText('Emplacement').props.placeholder).toBe(
      'Ex. Armoire médicale',
    );
    // Aucun champ ni ajout hors spécification.
    expect(
      screen.queryByLabelText(/Dosage|Contenance|Poids|Volume/),
    ).toBeNull();
    expect(screen.queryByLabelText('Plus de détails')).toBeNull();
    expect(screen.queryByLabelText('Saisie rapide')).toBeNull();
    expect(screen.queryByLabelText('Ajouter une photo (optionnel)')).toBeNull();

    // Options de catégorie, dans l'ordre.
    await fireEvent.press(screen.getByLabelText('Catégorie : non renseigné'));
    expect(
      screen.getAllByRole('radio').map(r => r.props.accessibilityLabel),
    ).toEqual([
      'Pansements',
      'Médicaments',
      'Antiseptiques',
      'Protection',
      'Diagnostic',
      'Autre',
    ]);
    await fireEvent.press(screen.getByRole('radio', { name: 'Pansements' }));

    // « Stock total » suit la saisie, avec les pluriels français.
    for (const [packaging, n, expected] of [
      ['Boîte', '1', '1 boîte'],
      ['Boîte', '3', '3 boîtes'],
      ['Pièce', '1', '1 pièce'],
      ['Pièce', '2', '2 pièces'],
      ['Flacon', '1', '1 flacon'],
      ['Flacon', '4', '4 flacons'],
      ['Paquet', '1', '1 paquet'],
      ['Paquet', '5', '5 paquets'],
    ]) {
      await pick('Conditionnement', packaging);
      await count(n);
      expect(screen.getByLabelText(`Stock total : ${expected}`)).toBeTruthy();
    }
  });

  it('exige nom, catégorie, conditionnement et un nombre entier positif', async () => {
    await openMedical();
    await save();
    expect(await screen.findByText('Champ obligatoire')).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText('Nom du produit, obligatoire'),
      'Compresses stériles',
    );
    await save();
    expect(await screen.findByText('Champ obligatoire')).toBeTruthy(); // catégorie
    await pick('Catégorie', 'Pansements');
    await save();
    expect(
      await screen.findByText('Choisissez un conditionnement'),
    ).toBeTruthy();
    await pick('Conditionnement', 'Boîte');
    await save();
    expect(await screen.findByText('Nombre obligatoire')).toBeTruthy();
    for (const [value, message] of [
      ['0', 'Nombre positif attendu'],
      ['-2', 'Nombre positif attendu'],
      ['2,5', 'Nombre entier attendu (ex. 3)'],
    ]) {
      await count(value);
      await save();
      expect(await screen.findByText(message)).toBeTruthy();
    }
    // La saisie reste en place après chaque erreur.
    expect(
      screen.getByLabelText('Nom du produit, obligatoire').props.value,
    ).toBe('Compresses stériles');
    await count('3');
    await save();
    expect(
      await screen.findByText('« Compresses stériles » enregistré.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Compresses stériles, 3 boîtes')).toBeTruthy();
  });

  it('enregistre les quatre conditionnements et les garde après redémarrage', async () => {
    await openMedical();
    const cases = [
      ['Boîte', '2', 'boîtes'],
      ['Pièce', '4', 'pièces'],
      ['Flacon', '2', 'flacons'],
      ['Paquet', '5', 'paquets'],
    ] as const;
    for (const [i, [packaging, n]] of cases.entries()) {
      if (i > 0) {
        await fireEvent.press(
          await screen.findByLabelText('+ Ajouter : Médical'),
        );
      }
      await fireEvent.changeText(
        await screen.findByLabelText('Nom du produit, obligatoire'),
        `Produit ${packaging}`,
      );
      await pick('Catégorie', 'Autre');
      await pick('Conditionnement', packaging);
      await count(n);
      if (i === 0) {
        // Péremption et emplacement facultatifs : renseignés une seule fois.
        await fireEvent.changeText(
          screen.getByLabelText('Date de péremption'),
          '31/03/2028',
        );
        await fireEvent.changeText(
          screen.getByLabelText('Emplacement'),
          'Trousse principale',
        );
      }
      await save();
      expect(
        await screen.findByText(`« Produit ${packaging} » enregistré.`),
      ).toBeTruthy();
    }

    // Verrouillage puis réouverture du coffre : tout est relu de la base.
    await fireEvent.press(screen.getByLabelText('Verrouiller'));
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Médical' }),
    );
    for (const [packaging, n, unitLabel] of cases) {
      expect(
        await screen.findByLabelText(`Produit ${packaging}, ${n} ${unitLabel}`),
      ).toBeTruthy();
    }
    await fireEvent.press(screen.getByLabelText('Produit Boîte, 2 boîtes'));
    expect(await screen.findByText('jusqu’au 31/03/2028')).toBeTruthy();
    expect(screen.getByText('Trousse principale')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Produit Boîte, 2 boîtes'));
    await fireEvent.press(screen.getByLabelText('Produit Pièce, 4 pièces'));
    expect(screen.queryByText('Trousse principale')).toBeNull();

    // La fiche rouverte garde son conditionnement.
    await fireEvent.press(screen.getByText('Modifier la fiche'));
    expect(
      await screen.findByLabelText('Conditionnement : Pièce'),
    ).toBeTruthy();
  });

  it('garde la saisie et prévient en français si l’enregistrement échoue', async () => {
    await openMedical();
    jest
      .spyOn(InventoryRepository.prototype, 'createItem')
      .mockRejectedValueOnce(new Error('espace de stockage plein'));
    await fireEvent.changeText(
      screen.getByLabelText('Nom du produit, obligatoire'),
      'Gants nitrile',
    );
    await pick('Catégorie', 'Protection');
    await pick('Conditionnement', 'Boîte');
    await count('2');
    await save();
    expect(
      await screen.findByText(
        'Enregistrement impossible : espace de stockage plein',
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText('Nom du produit, obligatoire').props.value,
    ).toBe('Gants nitrile');
    expect(screen.getByLabelText('Conditionnement : Boîte')).toBeTruthy();
    expect(screen.getByLabelText('Nombre, obligatoire').props.value).toBe('2');
    // Nouvel essai : la vraie sauvegarde aboutit.
    await save();
    expect(
      await screen.findByText('« Gants nitrile » enregistré.'),
    ).toBeTruthy();
  });

  it('lit les anciens articles médicaux sans conditionnement', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, { masterPin: MASTER });
    const repo = new InventoryRepository(db);
    await repo.createItem(
      { name: 'Ancien paracétamol', category: 'medical', unit: 'unit' },
      { quantity: 3 },
    );
    await repo.createItem(
      {
        name: 'Ancien sérum',
        category: 'medical',
        unit: 'unit',
        attributes: { countUnit: 'dose', dosage: '5 mL' },
      },
      { quantity: 10 },
    );
    db.close();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    await screen.findByText('Autonomie du foyer');
    await fireEvent.press(screen.getByRole('tab', { name: 'Stocks' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Médical' }),
    );
    // Sans conditionnement enregistré : « pièce » par défaut.
    await fireEvent.press(
      await screen.findByLabelText('Ancien paracétamol, 3 pièces'),
    );
    await fireEvent.press(screen.getByText('Modifier la fiche'));
    expect(
      await screen.findByLabelText('Conditionnement : Pièce'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Retour'));
    // Unité retirée (dose) : toujours lisible, ancien dosage conservé.
    await fireEvent.press(
      await screen.findByLabelText('Ancien sérum, 10 doses'),
    );
    expect(await screen.findByText('5 mL')).toBeTruthy();
  });
});

describe('accueil sans vivres', () => {
  it('explique que les vivres manquent au lieu d’une date d’épuisement', async () => {
    const ctx = makeManager();
    const db = await createVault(ctx.manager, content, { masterPin: MASTER });
    await new InventoryRepository(db).createItem(
      { name: 'Eau', category: 'water', unit: 'L' },
      { quantity: 30 },
    );
    db.close();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    expect(await screen.findByText('Aucun vivre compté')).toBeTruthy();
    expect(
      screen.getByText(
        'Ajoutez vos vivres dans Stocks › Nourriture. L’eau seule couvre 10 j.',
      ),
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('Aucun vivre compté. Ajouter des vivres'),
    );
    expect(await screen.findByLabelText('Rechercher un article')).toBeTruthy();
    expect(screen.getByLabelText('+ Ajouter : Nourriture')).toBeTruthy();
  });
  it('ouvre le didacticiel depuis les réglages et mène à l’écran présenté', async () => {
    const ctx = await existingVault();
    await render(<AppRoot manager={ctx.manager} content={content} />);
    await unlockWith(MASTER);
    await fireEvent.press(await screen.findByLabelText('Réglages'));
    await fireEvent.press(
      await screen.findByLabelText(
        'Ouvrir le didacticiel : toutes les fonctions expliquées, pas à pas',
      ),
    );
    expect(await screen.findByText('Sur le terrain')).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText(
        'Eau et filtre : Potable, à traiter, compteur du filtre',
      ),
    );
    expect(await screen.findByText('Comment s’en servir')).toBeTruthy();
    expect(
      screen.getByLabelText(/^Étape 4 : Quand vous utilisez/),
    ).toBeTruthy();

    // Fonction suivante, puis retour aux tuiles.
    await fireEvent.press(screen.getByLabelText('Fonction suivante : Animaux'));
    expect(await screen.findByText(/Un sac de « 12 g »/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Retour au didacticiel'));
    expect(await screen.findByText('Sécurité et données')).toBeTruthy();

    // Le bouton de la fiche ouvre l'écran concerné.
    await fireEvent.press(
      screen.getByLabelText(
        'Simulateur de crise : Tester votre stock jour par jour',
      ),
    );
    await fireEvent.press(await screen.findByText('Ouvrir le simulateur'));
    expect(await screen.findByText('Simulateur de crise')).toBeTruthy();
    expect(screen.getByLabelText('Retour au didacticiel')).toBeTruthy();
  });
});

describe('langue', () => {
  afterEach(() => setLang('fr'));

  it('passe en anglais depuis les Réglages et garde le choix', async () => {
    const { manager } = await existingVault();
    const saved: string[] = [];
    await render(
      <AppRoot
        manager={manager}
        content={content}
        languageStore={{
          load: async () => 'fr',
          save: async lang => {
            saved.push(lang);
          },
        }}
      />,
    );
    await unlockWith(MASTER);
    await fireEvent.press(screen.getByLabelText('Réglages'));
    await fireEvent.press(await screen.findByLabelText('English'));
    expect(await screen.findByText('Language')).toBeTruthy();
    expect(screen.getByText('Lock now')).toBeTruthy();
    expect(saved).toEqual(['en']);

    await fireEvent.press(screen.getByLabelText('Français'));
    expect(await screen.findByText('Langue')).toBeTruthy();
    expect(saved).toEqual(['en', 'fr']);
  });
});
