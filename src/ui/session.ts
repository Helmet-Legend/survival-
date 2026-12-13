import { createContext, useContext } from 'react';

import type {
  ArmoryRepository,
  BagRepository,
  BoxRepository,
  DocumentRepository,
  InventoryRepository,
  PhotoRepository,
} from '../inventory';
import type { FileAccess } from '../device/files';
import type { CompassSource } from '../device/compass';
import type { BatterySource } from '../device/battery';
import type { TorchSignal } from '../device/torch';
import type { LocationSource } from '../device/location';
import type { MapTileStore, TileFetch } from '../geo/tiles';
import type { WaypointRepository } from '../geo/waypoints';
import type { LanguageStore } from '../device/language';
import type { ScreenCaptureSetting } from '../device/screenCapture';
import type { Argon2Params } from '../crypto/params';
import type { Argon2Engine, RandomSource } from '../crypto/types';
import type { ReminderScheduler } from '../resilience/reminders';
import type { PhotoSource } from '../photo/photoSource';
import type { AlertFetch } from '../alerts/types';
import type { ProductFetch } from '../scanner/products';
import type { ScanSource } from '../scanner/scanSource';
import type { VaultDatabase } from '../vault';
import type { LocalNetwork } from '../device/net';

/** Coffre déverrouillé, accessible aux écrans de l'application. */
export interface Session {
  db: VaultDatabase;
  repo: InventoryRepository;
  armory: ArmoryRepository;
  documents: DocumentRepository;
  photos: PhotoRepository;
  /** Sacs d'évacuation. */
  bags: BagRepository;
  boxes: BoxRepository;
  /** Appareil photo et galerie (indisponibles hors Android). */
  photoSource: PhotoSource;
  /** Autorisation des captures d'écran (indisponible hors Android). */
  screenCapture: ScreenCaptureSetting;
  /** Langue de l'interface, gardée hors du coffre. */
  language: LanguageStore;
  /** Rappels de péremption du téléphone (indisponibles hors Android). */
  reminders: ReminderScheduler;
  /** Position GPS à la demande (écrans Urgence et Position). */
  location: LocationSource;
  /** Boussole du téléphone (indisponible hors Android). */
  compass: CompassSource;
  /** Lampe du flash, pour le signal SOS (indisponible sans lampe). */
  torch: TorchSignal;
  /** Batterie du téléphone (accueil). */
  battery: BatterySource;
  /** Points de repère enregistrés. */
  waypoints: WaypointRepository;
  /** Cartes hors ligne gardées dans le coffre. */
  tiles: MapTileStore;
  /** Téléchargement d'une tuile, fait seulement à la demande. */
  tileFetch: TileFetch;
  /** Fichiers choisis par l'utilisateur (sauvegarde, export). */
  files: FileAccess;
  /** Chiffrement des sauvegardes (null : sauvegarde indisponible). */
  backupCrypto: BackupCrypto | null;
  /** Lecteur de codes-barres (indisponible hors Android). */
  scanSource: ScanSource;
  /** Requête vers Open Food Facts, faite seulement avec l'accord donné. */
  productFetch: ProductFetch;
  /** Téléchargement des alertes (désactivées par défaut). */
  alertFetch: AlertFetch;
  /** Réseau local pour le partage du foyer (indisponible hors Android). */
  network: LocalNetwork;
  /** Générateur aléatoire du système (clés de partage). */
  random: RandomSource;
}

export interface BackupCrypto {
  engine: Argon2Engine;
  random: RandomSource;
  params?: Argon2Params;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (session === null) {
    throw new Error('Aucun coffre ouvert');
  }
  return session;
}
