/**
 * Didacticiel (Réglages › Didacticiel) : une fiche par fonction de
 * l'application, lisible sans réseau. Texte seul : à quoi ça sert, où la
 * trouver, les étapes, ce qu'il faut savoir, et l'écran à ouvrir.
 *
 * Les libellés cités entre « » sont ceux des boutons de l'application :
 * les garder alignés quand un bouton change de nom.
 */
import type { Overlay, StockFocus, Tab } from '../ui/navigation';

/** Écran ouvert par le bouton d'une fiche. */
export type TutorialTarget =
  | { kind: 'overlay'; overlay: Overlay }
  | { kind: 'tab'; tab: Tab; focus?: StockFocus };

export type TutorialGroupId = 'start' | 'stock' | 'prepare' | 'field' | 'data';

export interface TutorialTopic {
  id: string;
  title: string;
  /** Une ligne, sous le titre de la tuile. */
  short: string;
  /** À quoi ça sert. */
  what: string;
  /** Où la trouver dans l'application. */
  where: string;
  steps: readonly string[];
  tips: readonly string[];
  /** Libellé du bouton qui ouvre l'écran. */
  cta: string;
  target: TutorialTarget;
}

export interface TutorialGroup {
  id: TutorialGroupId;
  label: string;
  topics: readonly TutorialTopic[];
}

const overlay = (o: Overlay): TutorialTarget => ({
  kind: 'overlay',
  overlay: o,
});
const tab = (t: Tab, focus?: StockFocus): TutorialTarget => ({
  kind: 'tab',
  tab: t,
  focus,
});

export const TUTORIAL_INTRO =
  'Touchez une fonction pour savoir à quoi elle sert et comment s’en servir. Tout est lisible sans réseau.';

export const TUTORIAL: readonly TutorialGroup[] = [
  {
    id: 'start',
    label: 'Démarrer',
    topics: [
      {
        id: 'vault',
        title: 'Code et coffre',
        short: 'Code maître, verrouillage, code de contrainte',
        what: 'Toutes vos données sont rangées dans un coffre chiffré sur le téléphone. Seul votre code maître l’ouvre : sans lui, personne ne peut lire vos stocks, vos plans ou vos fiches.',
        where: 'au premier lancement, puis Réglages › Confidentialité',
        steps: [
          'Au premier lancement, choisissez un code maître d’au moins 6 chiffres et saisissez-le deux fois.',
          'Facultatif : choisissez un code de contrainte, différent du code maître. Saisi à la place du vrai code, il ouvre un coffre de façade avec un faux stock.',
          'Dans Réglages › Confidentialité, réglez le délai avant verrouillage quand vous quittez l’application.',
          'Touchez « Verrouiller maintenant » (ou le cadenas en haut de l’écran) pour fermer le coffre tout de suite.',
        ],
        tips: [
          'Un code oublié ne peut pas être récupéré : notez-le en lieu sûr et faites des sauvegardes.',
          'Une saisie en cours est gardée : après le code, vous la retrouvez telle quelle.',
          'Depuis l’écran verrouillé, « Urgence sans code » donne les numéros et le SOS, sans rien montrer du coffre.',
        ],
        cta: 'Ouvrir les réglages',
        target: overlay('settings'),
      },
      {
        id: 'home',
        title: 'Accueil et autonomie',
        short: 'Combien de jours vous tenez, et pourquoi',
        what: 'L’accueil calcule combien de jours votre foyer peut tenir avec ce que vous avez, et montre la ressource qui vous limite : eau, vivres ou énergie.',
        where: 'onglet Accueil',
        steps: [
          'Lisez la jauge : le nombre de jours d’autonomie face à votre objectif.',
          'Regardez la ressource limitante : c’est elle qu’il faut renforcer en premier.',
          'Touchez la case « eau » pour voir le détail : eau potable, eau à traiter, et ce que vos filtres peuvent encore filtrer.',
          'Suivez la liste « À faire en priorité » : chaque ligne mène à l’écran qui règle le problème.',
          'Utilisez les accès rapides : Préparer, Plan familial, Pharmacie, Scanner.',
        ],
        tips: [
          'Le calcul se base sur Mon foyer (personnes, animaux, objectif) : renseignez-le d’abord.',
          'Le bloc Animaux donne l’autonomie en nourriture et en eau de vos bêtes.',
          'La batterie du téléphone s’affiche aussi : utile en coupure de courant.',
        ],
        cta: 'Ouvrir l’accueil',
        target: tab('home'),
      },
    ],
  },
  {
    id: 'stock',
    label: 'Stocks',
    topics: [
      {
        id: 'stock',
        title: 'Stocks',
        short: 'Tout ce que vous avez, par catégorie',
        what: 'L’inventaire de tout ce que vous stockez : eau, nourriture, médical, hygiène, animaux, matériel, outils, armement, énergie. Il alimente le calcul d’autonomie.',
        where: 'onglet Stocks',
        steps: [
          'Choisissez une catégorie, ou cherchez un article par son nom.',
          'Touchez un article pour ouvrir sa fiche : lots, dates, quantité, photos.',
          'Le bouton « − » retire une unité d’un geste ; un bandeau permet d’annuler.',
          'Réglez un minimum et un délai d’alerte : l’article passe dans « À surveiller » s’il descend dessous ou approche de sa date.',
          'Ouvrez « À surveiller » pour voir d’un coup les périmés, les bientôt périmés et les manques. « Jeter les périmés » les retire en une fois.',
        ],
        tips: [
          'DDM (« à consommer de préférence avant ») : encore consommable après la date. DLC (« à consommer jusqu’au ») : à jeter après.',
          'L’historique garde chaque entrée et chaque sortie.',
          'Réglages › Sauvegarde exporte tout le stock en tableur.',
        ],
        cta: 'Ouvrir les stocks',
        target: tab('stock'),
      },
      {
        id: 'add',
        title: 'Ajouter un article',
        short: 'Saisie rapide, lots et dates',
        what: 'Une fiche adaptée à chaque catégorie, pré-remplie au mieux : poids et ration pour les croquettes, contenance pour l’eau, capacité pour un filtre…',
        where: 'Stocks › « + Ajouter »',
        steps: [
          'Dans Stocks, touchez « + Ajouter » puis choisissez la catégorie.',
          'Donnez un nom et une quantité ; le reste est facultatif.',
          'Indiquez la date imprimée et son type (DDM ou DLC).',
          'Plusieurs dates pour un même produit ? Ajoutez des lots séparés.',
          'Enregistrez : l’article compte aussitôt dans l’autonomie.',
        ],
        tips: [
          'Croquettes : le poids du sac se saisit en kg.',
          'Filtre à eau : sa capacité en litres figure sur la notice.',
          'Pour beaucoup d’articles d’un coup, utilisez le Scanner.',
        ],
        cta: 'Ouvrir les stocks',
        target: tab('stock'),
      },
      {
        id: 'scan',
        title: 'Scanner',
        short: 'Codes-barres en série, hors ligne',
        what: 'Scannez vos courses à la suite : chaque produit va dans un panier, puis tout entre dans le stock en une fois.',
        where: 'Accueil › Scanner',
        steps: [
          'Ouvrez le Scanner et visez les codes-barres un par un.',
          'Vérifiez le panier : nom, quantité, contenance lue sur l’étiquette, date.',
          'Touchez « Tout ajouter au stock ».',
          'Facultatif : « Ranger les ajouts dans » une boîte, pour savoir où ils sont.',
          'Pour sortir des produits du stock, passez en mode « Retirer du stock » et scannez-les.',
        ],
        tips: [
          'Les médicaments sont reconnus sans réseau.',
          'La recherche des noms de produits en ligne (Open Food Facts) est coupée par défaut : activez-la dans Réglages › Confidentialité.',
        ],
        cta: 'Ouvrir le scanner',
        target: overlay('scan'),
      },
      {
        id: 'boxes',
        title: 'Boîtes, sacs et documents',
        short: 'Où sont rangées les choses',
        what: 'Les boîtes disent où se trouve chaque article. Les sacs d’évacuation se préparent à part. Les documents gardent vos papiers importants dans le coffre.',
        where: 'Stocks › dossiers Boîtes, Sacs d’évacuation, Documents',
        steps: [
          'Créez une boîte et donnez-lui un nom (« Cave, étagère 2 »).',
          'Imprimez ou affichez son étiquette QR et collez-la sur la boîte.',
          'Rangez des articles dedans depuis leur fiche, ou depuis le Scanner.',
          'Scannez l’étiquette pour voir le contenu sans ouvrir la boîte.',
          'Préparez vos sacs d’évacuation dans le dossier Sacs d’évacuation.',
        ],
        tips: [
          'Les sacs d’évacuation ne comptent pas dans l’autonomie de la maison : ils partent avec vous.',
          'Photographiez vos papiers dans Documents : ils restent chiffrés.',
        ],
        cta: 'Ouvrir les boîtes',
        target: tab('stock', { category: 'boxes' }),
      },
      {
        id: 'water',
        title: 'Eau et filtre',
        short: 'Potable, à traiter, compteur du filtre',
        what: 'Fenrir distingue l’eau potable, l’eau à traiter (pluie, cuve) et ce que vos filtres peuvent encore produire. Le compteur du filtre dit quand le changer.',
        where: 'Accueil › case « eau », et Stocks › Eau',
        steps: [
          'Ajoutez l’eau potable (bouteilles, bidons) avec sa contenance.',
          'Ajoutez l’eau à traiter en la marquant non potable.',
          'Ajoutez votre filtre en Matériel, avec sa capacité en litres (notice).',
          'Quand vous utilisez de l’eau à traiter, choisissez « Filtrée avec » votre filtre : son compteur avance tout seul.',
          'Sur la fiche du filtre, « J’ai filtré » ajoute des litres ; « Filtre remplacé : remettre à zéro » repart de zéro.',
        ],
        tips: [
          'À 80 % de sa capacité, le filtre passe en orange ; à 100 %, il passe en rouge et ne compte plus.',
          'Les pastilles de purification se décomptent à la pièce.',
        ],
        cta: 'Voir l’eau',
        target: tab('stock', { category: 'water' }),
      },
      {
        id: 'pets',
        title: 'Animaux',
        short: 'Nourriture et eau de vos bêtes',
        what: 'Déclarez vos animaux et leur ration : Fenrir calcule leur autonomie en nourriture et en eau, à part de la vôtre.',
        where: 'Préparer › Mon foyer, et Stocks › Animaux',
        steps: [
          'Dans Mon foyer, ajoutez chaque animal avec sa ration par jour.',
          'Dans Stocks › Animaux, ajoutez les sacs avec leur poids en kg.',
          'Regardez le bloc Animaux sur l’accueil.',
        ],
        tips: [
          'Un sac de « 12 g » est presque toujours un sac de 12 kg : Fenrir vous le signale.',
        ],
        cta: 'Ouvrir Mon foyer',
        target: overlay('household'),
      },
    ],
  },
  {
    id: 'prepare',
    label: 'Préparer',
    topics: [
      {
        id: 'readiness',
        title: 'Indice de préparation',
        short: 'Votre note sur 100 et quoi faire',
        what: 'Une note sur 100 qui résume votre niveau de préparation, avec les actions qui la feront monter le plus.',
        where: 'onglet Préparer',
        steps: [
          'Ouvrez l’onglet Préparer.',
          'Renseignez Mon foyer : personnes, objectif en jours, eau et calories par jour, énergie, animaux.',
          'Cochez votre kit et votre matériel (kit 72 h, sacs).',
          'Touchez l’indice pour voir le détail, puis suivez le plan d’action, dans l’ordre.',
        ],
        tips: ['Le kit et le matériel s’impriment et s’exportent en tableur.'],
        cta: 'Ouvrir l’indice',
        target: overlay('readiness'),
      },
      {
        id: 'purchases',
        title: 'Plan d’achats',
        short: 'Compléter le stock mois par mois',
        what: 'Une liste de courses étalée sur plusieurs mois, avec prix et budget, pour atteindre votre objectif sans tout acheter d’un coup.',
        where: 'Préparer › Plan d’achats',
        steps: [
          'Fixez un budget par mois.',
          'Ajoutez les articles manquants, ou partez de ceux que Fenrir propose.',
          'Indiquez les prix pour voir le coût de chaque mois.',
          'Cochez ce que vous avez acheté, puis ajoutez-le au stock.',
        ],
        tips: [
          'Un rappel arrive le 1er du mois.',
          'Le simulateur de crise peut y ajouter ce qui vous manque.',
        ],
        cta: 'Ouvrir le plan d’achats',
        target: overlay('purchases'),
      },
      {
        id: 'pharmacy',
        title: 'Pharmacie familiale',
        short: 'Quelles quantités stocker',
        what: 'Calcule une pharmacie de base adaptée à votre foyer, sans posologie : seulement les quantités à avoir.',
        where: 'Accueil › Pharmacie, ou Préparer',
        steps: [
          'Indiquez le nombre d’adultes et le poids des enfants.',
          'Choisissez la durée à couvrir.',
          'Touchez « Calculer mon stock ».',
          'Comparez avec ce que vous avez dans Stocks › Médical.',
        ],
        tips: [
          'Fenrir ne donne jamais de posologie : demandez à votre pharmacien ou à votre médecin.',
        ],
        cta: 'Ouvrir la pharmacie',
        target: overlay('pharmacy'),
      },
      {
        id: 'familyPlan',
        title: 'Plan familial',
        short: 'Qui fait quoi, où se retrouver',
        what: 'Tout ce dont la famille a besoin si le réseau tombe : contacts, points de regroupement, itinéraires, rôles.',
        where: 'Accueil › Plan familial, ou Préparer',
        steps: [
          'Ajoutez vos contacts, dont un contact hors de la région.',
          'Choisissez des points de regroupement : près de chez vous, puis plus loin.',
          'Décrivez les itinéraires et les coupures à faire (eau, gaz, électricité).',
          'Répartissez les rôles et notez votre plan PACE (principal, alternatif, contingence, urgence).',
          'Faites un exercice en famille et notez sa date.',
        ],
        tips: ['Le plan familial s’ouvre aussi depuis l’écran SOS.'],
        cta: 'Ouvrir le plan familial',
        target: overlay('familyPlan'),
      },
      {
        id: 'crisis',
        title: 'Simulateur de crise',
        short: 'Tester votre stock jour par jour',
        what: 'Choisissez un scénario (coupure d’eau, de courant, confinement…) et voyez jour par jour ce qui vient à manquer : eau, vivres, énergie.',
        where: 'Préparer › Simulateur de crise',
        steps: [
          'Choisissez un scénario et sa durée.',
          'Faites défiler les jours : ce qui s’épuise apparaît en rouge.',
          'Touchez « Ajouter les manques au plan d’achats ».',
        ],
        tips: ['Une simulation ne modifie jamais votre vrai stock.'],
        cta: 'Ouvrir le simulateur',
        target: overlay('crisis'),
      },
      {
        id: 'calculators',
        title: 'Calculateurs',
        short: 'Eau par usage, besoins électriques',
        what: 'Des outils pour chiffrer vos besoins : litres d’eau par usage, puissance et autonomie électriques.',
        where: 'Préparer › Calculateurs',
        steps: [
          'Choisissez un calculateur.',
          'Entrez vos usages : boisson, cuisine, hygiène, ou vos appareils électriques.',
          'Reportez le résultat dans Mon foyer ou dans votre plan d’achats.',
        ],
        tips: [
          'Comptez au moins 3 L d’eau potable par personne et par jour, plus pour la cuisine et l’hygiène.',
        ],
        cta: 'Ouvrir les calculateurs',
        target: overlay('calculators'),
      },
    ],
  },
  {
    id: 'field',
    label: 'Sur le terrain',
    topics: [
      {
        id: 'emergency',
        title: 'SOS et urgence',
        short: 'Appeler, signaler, envoyer sa position',
        what: 'Les gestes qui comptent quand tout va mal, à portée de pouce : numéros d’urgence, signal lumineux, position.',
        where: 'bouton SOS au centre de la barre du bas, ou écran verrouillé',
        steps: [
          'Touchez SOS au centre de la barre du bas.',
          'Appelez un numéro d’urgence d’un seul appui.',
          'Lancez le signal SOS lumineux pour être repéré.',
          'Lisez votre position (MGRS et degrés) ou envoyez-la par SMS.',
          'Ouvrez les fiches réflexes ou le plan familial.',
        ],
        tips: [
          'Pendant un appel lancé ici, le coffre reste ouvert 2 minutes.',
          'Sans code, depuis l’écran verrouillé : « Urgence sans code ».',
        ],
        cta: 'Ouvrir l’urgence',
        target: overlay('emergency'),
      },
      {
        id: 'guides',
        title: 'Fiches',
        short: 'Gestes et savoir-faire, hors ligne',
        what: 'Une bibliothèque de fiches pratiques lisibles sans réseau : premiers secours, eau, feu, abri, plantes…',
        where: 'onglet Fiches',
        steps: [
          'Choisissez une famille de fiches, ou cherchez un mot.',
          'Les fiches réflexes (hémorragie, arrêt cardiaque…) vont droit à l’essentiel.',
          'Dans « Mes fiches », créez les vôtres : texte, photos, PDF.',
          'Rangez des guides et des livres PDF entiers dans la Bibliothèque.',
        ],
        tips: [
          'Tout est sur le téléphone : rien ne se télécharge au moment de lire.',
        ],
        cta: 'Ouvrir les fiches',
        target: tab('guides'),
      },
      {
        id: 'mushrooms',
        title: 'Champignons',
        short: '40 espèces, clé, intoxication',
        what: 'Un guide de 40 espèces, comestibles et mortelles, avec photos, sosies dangereux et conduite à tenir en cas d’intoxication.',
        where: 'onglet Fiches › Champignons',
        steps: [
          'Cherchez une espèce par son nom, ou parcourez la liste.',
          'Utilisez la clé en 3 questions pour réduire les possibilités.',
          'Lisez toujours les sosies dangereux.',
          'En cas de malaise après un repas : ouvrez « Intoxication ».',
        ],
        tips: [
          'Fenrir ne donne jamais de feu vert : faites toujours confirmer par un pharmacien ou un mycologue.',
        ],
        cta: 'Ouvrir les champignons',
        target: overlay('mushrooms'),
      },
      {
        id: 'map',
        title: 'Position et carte',
        short: 'Carte hors ligne, points, trajet',
        what: 'Votre position, une carte qui marche sans réseau, vos points utiles et votre trajet pour revenir.',
        where: 'onglet Position',
        steps: [
          'Avant de partir, en Wi-Fi : « Télécharger une zone ».',
          'Ajoutez des points avec « + Point » : point d’eau, arbre fruitier, grotte…',
          'Touchez « Enregistrer mon trajet » ; « Retour au départ » vous guide ensuite.',
          'Importez un trajet GPX reçu d’un proche si besoin.',
          'Utilisez la boussole et les coordonnées (MGRS, UTM, degrés) ; partagez-les par SMS.',
        ],
        tips: [
          'Le GPS marche sans réseau ; seule la carte doit être téléchargée avant.',
        ],
        cta: 'Ouvrir la position',
        target: tab('map'),
      },
    ],
  },
  {
    id: 'data',
    label: 'Sécurité et données',
    topics: [
      {
        id: 'alerts',
        title: 'Alertes',
        short: 'Vigilances et avis officiels',
        what: 'Les avis officiels de vos départements : météo, crues, feux, rappels de produits, eau, gaz, carburants, séismes.',
        where: 'Réglages › Alertes',
        steps: [
          'Ouvrez Alertes et activez-les.',
          'Choisissez les départements à suivre.',
          'Consultez les avis en cours ; touchez-en un pour le détail.',
        ],
        tips: ['Rien n’est téléchargé tant que les alertes sont désactivées.'],
        cta: 'Ouvrir les alertes',
        target: overlay('alerts'),
      },
      {
        id: 'sync',
        title: 'Partage du foyer',
        short: 'Synchroniser deux téléphones',
        what: 'Gardez le même stock sur plusieurs téléphones du foyer, sans internet et sans serveur.',
        where: 'Réglages › Partage du foyer',
        steps: [
          'Sur les deux téléphones, ouvrez Partage du foyer.',
          'Scannez le QR code de l’un avec l’autre pour les associer.',
          'Choisissez ce qui est partagé.',
          'Synchronisez sur le même Wi-Fi, ou activez « Synchroniser à l’ouverture ».',
        ],
        tips: [
          'Les échanges sont chiffrés de bout en bout et restent sur votre réseau local.',
        ],
        cta: 'Ouvrir le partage',
        target: overlay('sync'),
      },
      {
        id: 'backup',
        title: 'Sauvegarde',
        short: 'Ne rien perdre si le téléphone casse',
        what: 'Un fichier chiffré qui contient tout votre coffre, à garder ailleurs que sur le téléphone.',
        where: 'Réglages › Sauvegarde',
        steps: [
          'Touchez « Exporter une sauvegarde » et choisissez un mot de passe.',
          'Rangez le fichier ailleurs : clé USB, ordinateur, cloud.',
          'Pour restaurer, ici ou sur un autre téléphone : « Restaurer une sauvegarde », puis le mot de passe.',
        ],
        tips: [
          'Un rappel arrive 30 jours après la dernière sauvegarde.',
          'Sans le mot de passe, le fichier est illisible, y compris pour nous.',
          '« Exporter le stock (tableur, non chiffré) » donne un fichier lisible par tous : gardez-le à l’abri.',
        ],
        cta: 'Ouvrir les réglages',
        target: overlay('settings'),
      },
      {
        id: 'settings',
        title: 'Réglages et affichage',
        short: 'Rappels, lumière rouge, aide',
        what: 'Ajustez l’application : rappels de péremption, affichage de nuit, captures d’écran, bulles d’aide.',
        where: 'Réglages (roue dentée en haut)',
        steps: [
          'Rappels de péremption : choisissez combien de jours avant être prévenu.',
          'Affichage de nuit : la lumière rouge préserve la vision nocturne.',
          'Aide : « Revoir les bulles d’aide » les fait réapparaître.',
          'Le bouton « ? » en haut d’un écran réaffiche l’aide de cet écran.',
        ],
        tips: [
          'Les notifications restent neutres : elles ne disent jamais ce que contient votre stock.',
        ],
        cta: 'Ouvrir les réglages',
        target: overlay('settings'),
      },
    ],
  },
];

/** Toutes les fiches, dans l'ordre de lecture. */
export const TUTORIAL_TOPICS: readonly TutorialTopic[] = TUTORIAL.flatMap(
  group => group.topics,
);

export function groupOf(topicId: string): TutorialGroup | undefined {
  return TUTORIAL.find(group => group.topics.some(t => t.id === topicId));
}
