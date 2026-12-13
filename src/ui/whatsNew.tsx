/**
 * Bulle « Nouveautés » de l'accueil : ce qui a été ajouté depuis la
 * dernière bulle fermée sur ce téléphone. Les nouveautés sont écrites ici,
 * la plus récente en premier, avec un numéro qui ne fait que croître.
 *
 * Le dernier numéro vu est gardé dans le coffre (réglage `whats_new_seen`),
 * propre à chaque téléphone, comme les bulles d'aide.
 *
 * Un coffre neuf (bulle d'aide de l'accueil pas encore fermée) n'a rien de
 * « nouveau » à découvrir : la bulle d'aide suffit, et les nouveautés
 * actuelles sont marquées vues pour ne pas surgir juste après.
 */
import { Sparkles } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SqlDatabase } from '../db/types';
import { useHelp } from './help';
import { useSession } from './session';
import { colors, radius, space, text } from './theme';

export interface WhatsNewEntry {
  /** Numéro croissant : une entrée plus récente a un numéro plus grand. */
  id: number;
  title: string;
  items: readonly string[];
}

export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    id: 14,
    title: 'Version anglaise',
    items: [
      'Réglages › Langue : Fenrir s’affiche en français ou en anglais. Au premier lancement, il suit la langue du téléphone.',
    ],
  },
  {
    id: 13,
    title: 'Didacticiel',
    items: [
      'Réglages › Didacticiel : toutes les fonctions de Fenrir en tuiles. Touchez-en une pour savoir à quoi elle sert et comment s’en servir, étape par étape, puis ouvrez l’écran d’un appui.',
    ],
  },
  {
    id: 12,
    title: 'Eau et filtre en clair',
    items: [
      'Accueil : touchez la case « eau » pour voir l’eau potable, l’eau à filtrer (pluie, cuve) et ce que vos filtres peuvent encore filtrer.',
      'Filtre à eau : sa fiche compte les litres filtrés (« J’ai filtré ») et prévient quand il est à changer. Retirer de l’eau à traiter « filtrée avec » le filtre l’ajoute tout seul.',
      'Croquettes : le poids d’un sac est en kg par défaut, ou lu dans le nom (« 7,5 kg »).',
      'Boîtes : une explication pas à pas, en haut du dossier Boîtes.',
    ],
  },
  {
    id: 11,
    title: 'Conserves et scanner plus malins',
    items: [
      'Conserves, riz, pâtes, légumineuses : leur date est une date de préférence (DDM). Une fois passée, le lot s’affiche en orange « date dépassée, consommable », reste compté dans l’autonomie et part en premier.',
      'Les produits frais gardent une date limite (DLC) : périmés en rouge, à jeter. Le type de date se choisit dans la fiche (« Date imprimée »).',
      'Scanner : « Total ajouté » est prérempli avec la contenance lue sur l’étiquette (ex. bonbonne 8 L), puis retenue pour les scans suivants.',
    ],
  },
  {
    id: 10,
    title: 'Scanner plus rapide, plantes utiles',
    items: [
      'Scanner : « Tout ajouter au stock » ajoute tout le panier en un geste, et « Ranger les ajouts dans » met directement les produits dans une boîte (choix gardé pour les scans suivants).',
      'Dates : tapez seulement les chiffres, les barres s’ajoutent toutes seules.',
      'Trois nouvelles fiches (Autonomie en nature) : plantes sauvages comestibles, plantes médicinales et autres usages, plantes mortelles à connaître.',
    ],
  },
  {
    id: 9,
    title: 'Plus clair, plus rapide',
    items: [
      'Bulles d’aide d’une ligne (« En savoir plus » pour le détail), et l’accueil en jours : eau, vivres, énergie, et « épuisé dans 6 jours ».',
      'Mêmes noms de catégories partout, avec des exemples ; « + Autre » pour enchaîner les saisies ; nourriture en kg par défaut.',
      '« Modifier » corrige directement la quantité d’un article ; Position s’ouvre sur la carte.',
    ],
  },
  {
    id: 8,
    title: 'Trajets et retour au départ',
    items: [
      'Position → Carte → « Enregistrer mon trajet » : votre marche se dessine sur la carte, sans réseau, et reste dans le coffre.',
      '« Retour au départ » : une flèche et la distance, en ligne droite ou en suivant votre trajet à l’envers.',
      '« Mes trajets » : réafficher un trajet, le partager en fichier GPX à votre foyer, en importer un. Cartes hors ligne jusqu’à 100 km (département).',
    ],
  },
  {
    id: 7,
    title: 'Vos retours corrigés',
    items: [
      'Une fiche en cours de saisie n’est plus perdue si le coffre se verrouille : l’accueil propose de la reprendre. Délai de verrouillage réglable (40 s, 2 min, 5 min) dans Réglages.',
      'Un lot mal saisi se corrige directement (crayon sur la ligne du lot), sans retirer unité par unité.',
      'Solaire : puissance crête (W ou kWc), panneau portable ou installation de la maison, et production estimée par jour.',
      'Croquettes en sacs (nombre de sacs × poids du sac) et « Enregistrer et ajouter un autre » pour saisir en série.',
    ],
  },
  {
    id: 6,
    title: 'Plan d’achat à jour tout seul',
    items: [
      'Le plan d’achat se recalcule à chaque ouverture : ce que vous avez ajouté au stock est décompté, vos coches et vos prix sont gardés.',
      '« Ajouter au stock » depuis une ligne du plan : une fois l’article enregistré, la ligne est cochée et vous revenez au plan.',
    ],
  },
  {
    id: 5,
    title: 'Arc, arbalète et armes blanches',
    items: [
      'Stocks → Armement → « Ajouter une arme » : nouvel onglet « Arme manuelle » (arc, arbalète, lance-pierre, sarbacane, couteau, machette, défense), séparé de la fiche des armes à feu.',
      'Flèches, carreaux et billes se comptent sur la fiche de l’arme, avec − et + : rien à voir avec les munitions.',
    ],
  },
  {
    id: 4,
    title: 'Bibliothèque et PDF plus longs',
    items: [
      'Bibliothèque (onglet Fiches) : vos guides et livres PDF gardés entiers, chiffrés et lisibles hors ligne, sans limite de pages. Fenrir retient la page où vous vous êtes arrêté.',
      'Documents et « Mes fiches » : jusqu’à 100 pages par PDF importé, avec l’avancement affiché pendant la conversion.',
    ],
  },
  {
    id: 3,
    title: 'Filtre à eau, chauffage et cuisson',
    items: [
      'Un filtre ou des pastilles (Stocks → Matériel → Traitement de l’eau) ajoutent les jours d’eau que vous pouvez rendre potable, à part de l’autonomie garantie.',
      'Bois, charbon et gaz (Stocks → Énergie) donnent vos jours de chauffage et de cuisson. La consommation par jour est proposée, et modifiable dans chaque fiche.',
    ],
  },
  {
    id: 2,
    title: 'Documents en PDF',
    items: [
      'Dans Stocks → Documents, « Importer un PDF » ajoute une attestation Vitale, un avis d’imposition ou un contrat de mutuelle sans le photographier. Les pages restent dans le coffre chiffré.',
    ],
  },
  {
    id: 1,
    title: 'Boussole et « Mes fiches »',
    items: [
      'Boussole hors ligne dans Position : nord magnétique ou géographique, et un cap à suivre.',
      '« Mes fiches » dans l’onglet Fiches : vos propres fiches, avec texte, photos et PDF importés.',
    ],
  },
];

/** Entrées montrées au plus, pour garder la bulle courte. */
export const WHATS_NEW_SHOWN_MAX = 3;

/** Numéro de la nouveauté la plus récente (0 s'il n'y en a pas). */
export function latestNewsId(
  entries: readonly WhatsNewEntry[] = WHATS_NEW,
): number {
  return entries.reduce((max, e) => Math.max(max, e.id), 0);
}

/** Nouveautés pas encore vues, la plus récente en premier. */
export function unseenNews(
  seen: number,
  entries: readonly WhatsNewEntry[] = WHATS_NEW,
): WhatsNewEntry[] {
  return entries
    .filter(e => e.id > seen)
    .sort((a, b) => b.id - a.id)
    .slice(0, WHATS_NEW_SHOWN_MAX);
}

const KEY = 'whats_new_seen';

export async function loadWhatsNewSeen(db: SqlDatabase): Promise<number> {
  const { rows } = await db.execute(
    'SELECT value FROM settings WHERE key = ?',
    [KEY],
  );
  const value = Number(rows[0]?.value);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

export async function saveWhatsNewSeen(
  db: SqlDatabase,
  id: number,
): Promise<void> {
  await db.execute(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [KEY, String(id)],
  );
}

export function WhatsNewBubble() {
  const { db } = useSession();
  const help = useHelp();
  // Coffre neuf : connu une seule fois, au chargement des bulles d'aide.
  const newVault = help === null ? null : !help.seen.has('home');
  const [news, setNews] = useState<WhatsNewEntry[]>([]);

  useEffect(() => {
    if (newVault === null) {
      return undefined;
    }
    let live = true;
    if (newVault) {
      saveWhatsNewSeen(db, latestNewsId()).catch(() => undefined);
      return undefined;
    }
    loadWhatsNewSeen(db)
      .then(seen => {
        if (live) {
          setNews(unseenNews(seen));
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // Décidé une fois par ouverture : fermer l'aide ne fait pas surgir
    // les nouveautés.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, newVault === null]);

  if (news.length === 0) {
    return null;
  }
  const dismiss = () => {
    setNews([]);
    saveWhatsNewSeen(db, news[0].id).catch(() => undefined);
  };
  return (
    <View
      style={styles.bubble}
      accessibilityRole="summary"
      accessibilityLabel={`Nouveautés : ${news
        .map(e => `${e.title}. ${e.items.join(' ')}`)
        .join(' ')}`}
    >
      <View style={styles.head}>
        <View style={styles.icon}>
          <Sparkles color={colors.bg} size={18} strokeWidth={2.6} />
        </View>
        <Text style={styles.title} maxFontSizeMultiplier={1.5}>
          Nouveautés
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Compris : fermer les nouveautés"
          onPress={dismiss}
          style={({ pressed }) => [styles.ok, pressed && styles.pressed]}
        >
          <Text style={styles.okText} maxFontSizeMultiplier={1.5}>
            Compris
          </Text>
        </Pressable>
      </View>
      {news.map(entry => (
        <View key={entry.id} style={styles.entry}>
          <Text style={styles.entryTitle} maxFontSizeMultiplier={1.5}>
            {entry.title}
          </Text>
          {entry.items.map(item => (
            <Text key={item} style={styles.body} maxFontSizeMultiplier={1.5}>
              • {item}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    gap: space.s,
    padding: space.m,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: '#2A1A08',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  icon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  title: { ...text.body, fontWeight: '800', flex: 1 },
  entry: { gap: 2 },
  entryTitle: { ...text.body, fontWeight: '700', color: colors.primary },
  body: { ...text.body, fontSize: 15, lineHeight: 21, color: '#F2E9DE' },
  ok: {
    minHeight: 44,
    paddingHorizontal: space.l,
    justifyContent: 'center',
    borderRadius: radius.button,
    backgroundColor: colors.primary,
  },
  okText: { color: colors.bg, fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.8 },
});
