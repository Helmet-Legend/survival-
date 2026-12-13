/**
 * Point d'entrée de l'application : branche l'interface sur les modules
 * natifs (Argon2id, SQLCipher, Keychain/Keystore).
 */
import React, { useEffect, useState } from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { BUNDLED_GUIDES } from './src/content/guides';
import { createVaultKeyManager, nativeBackupCrypto } from './src/crypto';
import { nativeLanguageStore } from './src/device/language';
import { setLang } from './src/i18n';
import { seedDecoyInventory } from './src/inventory';
import { AppRoot } from './src/ui/AppRoot';
import { colors } from './src/ui/theme';
import { createGithubUpdater } from './src/update/updater';
import type { VaultContent } from './src/vault';

const manager = createVaultKeyManager();
const updater = createGithubUpdater();
const languageStore = nativeLanguageStore();

const content: VaultContent = {
  guides: BUNDLED_GUIDES,
  seedDecoy: db => seedDecoyInventory(db),
};

export default function App() {
  // Langue lue avant le premier écran, pour ne pas basculer sous les yeux.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    languageStore
      .load()
      .then(setLang)
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, []);
  return (
    <SafeAreaProvider style={{ backgroundColor: colors.bg }}>
      <StatusBar barStyle="light-content" />
      {ready ? (
        <AppRoot
          languageStore={languageStore}
          manager={manager}
          content={content}
          updater={updater}
          backupCrypto={nativeBackupCrypto}
        />
      ) : null}
    </SafeAreaProvider>
  );
}
