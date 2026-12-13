/**
 * Bulles d'aide : une courte explication à la première ouverture de chaque
 * écran principal. « Compris » la ferme pour de bon sur ce téléphone ; le
 * bouton « ? » de l'en-tête la rouvre, et les Réglages les remettent toutes.
 *
 * Les écrans vus sont gardés dans le coffre (réglage `help_seen`), propre à
 * chaque téléphone : il n'est pas partagé avec le foyer.
 */
import { Info, X } from 'lucide-react-native';
import React, { createContext, useContext, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SqlDatabase } from '../db/types';
import type { Overlay, Tab } from './navigation';
import { colors, radius, space, text } from './theme';
import { tr } from '../i18n';

export type HelpId =
  | 'home'
  | 'stock'
  | 'prepare'
  | 'guides'
  | 'map'
  | 'emergency'
  | 'pharmacy'
  | 'scan'
  | 'familyPlan'
  | 'crisis'
  | 'kit'
  | 'sync'
  | 'mapPoints';

export const HELP_TIPS: Record<HelpId, string> = {
  home: 'Combien de jours votre foyer tient, et ce qu’il faut faire en priorité. La ressource qui manque en premier fixe l’autonomie ; ce qui périme bientôt est signalé. Les accès rapides ouvrent Préparer, le plan familial, la pharmacie et le scanner.',
  stock:
    'Tout ce que vous avez, rangé par catégorie. Ajoutez un article avec « + Ajouter » ou en scannant son code-barres. Les dates de péremption servent aux rappels et au calcul de l’autonomie.',
  prepare:
    'Tous les outils pour se préparer. Votre foyer, le kit et le matériel, le plan d’action, les achats, la pharmacie, le plan familial, le simulateur de crise et les calculateurs.',
  guides:
    'Les consignes de survie, lisibles sans réseau. Cherchez par mot-clé ou ouvrez une famille. Les fiches réflexes (hémorragie, arrêt cardiaque…) sont aussi dans l’écran Urgence. « Mes fiches » accueille les vôtres : texte, photos et PDF. La Bibliothèque garde vos guides et livres PDF entiers, sans limite de pages.',
  map: 'Carte, points, trajets et boussole, sans réseau. Téléchargez d’abord la carte de votre secteur, en Wi-Fi. Ensuite tout fonctionne hors ligne : position GPS, points de repère, trajets et retour au départ, coordonnées (GPS et MGRS), azimut.',
  emergency:
    'Les numéros d’urgence, le signal lumineux, votre position à envoyer par SMS et les fiches réflexes. Le coffre reste ouvert 2 minutes pendant un appel lancé ici.',
  pharmacy:
    'Fenrir calcule les boîtes de médicaments à stocker pour votre foyer. Indiquez qui compose le foyer et pour combien de temps. Notez ce que vous avez déjà pour voir ce qui manque. Aucune posologie : demandez conseil au pharmacien.',
  scan: 'Scannez les codes-barres à la suite : chaque produit va dans le panier. Confirmez ensuite pour l’ajouter au stock. Un produit inconnu, nommé une fois, est reconnu ensuite.',
  familyPlan:
    'Où se retrouver et qui appeler, préparé à l’avance. Notez dans quel ordre essayer les moyens de communication. Le plan reste lisible depuis l’écran Urgence.',
  crisis:
    'Testez votre stock face à une crise. Choisissez un scénario (coupure de courant, confinement…) et une durée : Fenrir simule jour par jour ce que votre stock réel permet de tenir, et ce qui manquerait.',
  kit: 'Le sac d’évacuation et le matériel de la maison, comparés à ce que vous avez déjà. Cochez ce qui est prêt ; ce qui manque peut s’ajouter au stock.',
  mapPoints:
    'Marquez vos repères avec « + Point ». Point d’eau, arbre fruitier, grotte… à votre position ou n’importe où sur la carte.',
  sync: 'Partagez le stock du foyer entre vos téléphones, sur le même réseau Wi-Fi et sans passer par Internet. Choisissez ce qui est partagé en plus des stocks.',
};

/** Bulle de l'écran affiché : section, ou écran secondaire ouvert dessus. */
export function helpIdFor(tab: Tab, overlay: Overlay | null): HelpId | null {
  if (overlay === null) {
    return tab;
  }
  switch (overlay) {
    case 'emergency':
    case 'pharmacy':
    case 'scan':
    case 'familyPlan':
    case 'crisis':
    case 'sync':
      return overlay;
    case 'preparation':
      return 'kit';
    default:
      return null;
  }
}

const KEY = 'help_seen';

export async function loadHelpSeen(db: SqlDatabase): Promise<HelpId[]> {
  const { rows } = await db.execute(
    'SELECT value FROM settings WHERE key = ?',
    [KEY],
  );
  try {
    const value: unknown = JSON.parse(String(rows[0]?.value ?? '[]'));
    return Array.isArray(value)
      ? value.filter(
          (id): id is HelpId => typeof id === 'string' && id in HELP_TIPS,
        )
      : [];
  } catch {
    return [];
  }
}

export async function saveHelpSeen(
  db: SqlDatabase,
  seen: readonly HelpId[],
): Promise<void> {
  await db.execute(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [KEY, JSON.stringify([...new Set(seen)])],
  );
}

export interface Help {
  /** Écrans dont la bulle a été fermée. */
  seen: ReadonlySet<HelpId>;
  /** Bulle rouverte avec « ? », affichée même si elle a été vue. */
  reopened: HelpId | null;
  dismiss(id: HelpId): void;
  reopen(id: HelpId): void;
  /** Toutes les bulles réapparaîtront (Réglages). */
  reset(): void;
}

/** Sans coffre ouvert (Urgence sans code), aucune bulle. */
export const HelpContext = createContext<Help | null>(null);

export function useHelp(): Help | null {
  return useContext(HelpContext);
}

/** Bulle d'un écran, en haut de son contenu, tant qu'elle n'a pas été vue. */
/** Première phrase d'une aide (la bulle s'ouvre courte). */
export function helpSummary(tip: string): { short: string; rest: string } {
  const m = /^(.+?[.!?])\s+(.+)$/s.exec(tip);
  if (m === null || m[1].length < 20) {
    return { short: tip, rest: '' };
  }
  return { short: m[1], rest: m[2] };
}

export function HelpBubble({ id }: { id: HelpId }) {
  const help = useHelp();
  const [open, setOpen] = useState(false);
  if (help === null || (help.seen.has(id) && help.reopened !== id)) {
    return null;
  }
  // Courte par défaut : une phrase, le reste à la demande. L'écran reste
  // visible dessous.
  // Traduite avant d'être coupée : la première phrase change de longueur.
  const { short, rest } = helpSummary(tr(HELP_TIPS[id]));
  return (
    <View
      style={styles.bubble}
      accessibilityRole="summary"
      accessibilityLabel={`Aide : ${HELP_TIPS[id]}`}
    >
      <View style={styles.head}>
        <View style={styles.icon}>
          <Info color={colors.bg} size={14} strokeWidth={2.8} />
        </View>
        <Text style={styles.body} maxFontSizeMultiplier={1.5}>
          {short}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Compris : fermer l’aide"
          hitSlop={8}
          onPress={() => help.dismiss(id)}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <X color={colors.textMuted} size={18} />
        </Pressable>
      </View>
      {open && rest !== '' ? (
        <Text style={styles.rest} maxFontSizeMultiplier={1.5}>
          {rest}
        </Text>
      ) : null}
      {rest !== '' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(o => !o)}
          style={styles.more}
        >
          <Text style={styles.moreText} maxFontSizeMultiplier={1.5}>
            {open ? 'Moins' : 'En savoir plus'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    gap: 2,
    paddingVertical: space.s,
    paddingHorizontal: space.m,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.cyan,
    backgroundColor: '#072431',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  icon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cyan,
  },
  title: { ...text.body, fontWeight: '800', flex: 1 },
  body: {
    ...text.body,
    fontSize: 14,
    lineHeight: 19,
    color: '#E3EDF2',
    flex: 1,
  },
  rest: {
    ...text.body,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
    paddingLeft: 30,
  },
  close: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  more: {
    alignSelf: 'flex-start',
    paddingLeft: 30,
    minHeight: 28,
    justifyContent: 'center',
  },
  moreText: { fontSize: 13, fontWeight: '700', color: colors.cyan },
  ok: {
    minHeight: 44,
    paddingHorizontal: space.l,
    justifyContent: 'center',
    borderRadius: radius.button,
    backgroundColor: colors.cyan,
  },
  okText: { color: colors.bg, fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.8 },
});
