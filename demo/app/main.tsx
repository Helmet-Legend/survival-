/**
 * Aperçu web de la VRAIE interface mobile (src/ui) via react-native-web,
 * branchée sur les adaptateurs navigateur de la démo (SQLite WebAssembly).
 */
import React from 'react';
import { AppRegistry, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { systemRandom } from '../../src/crypto/native/random';
import { VaultKeyManager } from '../../src/crypto/VaultKeyManager';
import { seedDecoyInventory } from '../../src/inventory';
import type { LocalNetwork } from '../../src/device/net';
import { setLang } from '../../src/i18n';
import { AppRoot } from '../../src/ui/AppRoot';
import { colors } from '../../src/ui/theme';
import { createVault, type VaultContent } from '../../src/vault';
import {
  BrowserVaultDb,
  DEMO_ARGON2_PARAMS,
  jsArgon2,
  loadSqlite,
  MemoryDriver,
  MemoryStore,
} from '../web/adapters';
import {
  DURESS_PIN,
  MASTER_PIN,
  SAMPLE_GUIDES,
  seedRealVault,
} from '../web/sampleData';

declare global {
  interface Window {
    __RESILIOS_WASM__: string;
  }
}

/** Réseau local simulé : QR code affichable, aucun autre téléphone. */
const demoNetwork: LocalNetwork = {
  available: true,
  listen: async () => ({ port: 41234, stop: () => undefined }),
  connect: async () => {
    throw new Error('Autre téléphone injoignable (aperçu web)');
  },
  advertise: async () => () => undefined,
  discover: async () => () => undefined,
  addresses: async () => ['192.168.1.20'],
};

const content: VaultContent = {
  guides: SAMPLE_GUIDES,
  seedDecoy: db => seedDecoyInventory(db),
};

async function start() {
  const sqlite3 = await loadSqlite(window.__RESILIOS_WASM__);
  const manager = new VaultKeyManager<BrowserVaultDb>({
    argon2: jsArgon2,
    random: systemRandom,
    store: new MemoryStore(),
    driver: new MemoryDriver(sqlite3),
    argon2Params: DEMO_ARGON2_PARAMS,
  });
  const primary = await createVault(manager, content, {
    masterPin: MASTER_PIN,
    duressPin: DURESS_PIN,
  });
  await seedRealVault(primary);
  primary.close();

  function App() {
    return (
      <SafeAreaProvider style={styles.root}>
        <AppRoot
          manager={manager}
          content={content}
          network={demoNetwork}
          languageStore={demoLanguage}
        />
      </SafeAreaProvider>
    );
  }
  // Langue de l'aperçu : français, ou « ?lang=en » dans l'adresse.
  const initial = new URLSearchParams(window.location.search).get('lang');
  setLang(initial === 'en' ? 'en' : 'fr');
  AppRegistry.registerComponent('ResiliOS', () => App);
  AppRegistry.runApplication('ResiliOS', {
    // react-native-web attend un élément DOM ; les types de React Native, un RootTag.
    rootTag: document.getElementById('root') as never,
    initialProps: {},
  });
}

let demoLang: 'fr' | 'en' = 'fr';
const demoLanguage = {
  load: async () => demoLang,
  save: async (lang: 'fr' | 'en') => {
    demoLang = lang;
  },
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
});

void start();
