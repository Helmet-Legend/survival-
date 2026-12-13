# Fiche Google Play et formulaires de la Play Console

Textes prêts à coller. Langue principale : français (France).

## Fiche principale

**Nom de l'application** (30 caractères max) :

> Fenrir – Stocks de survie

**Description courte** (80 caractères max) :

> Inventaire de survie chiffré et hors ligne : stocks, péremptions, plan familial

**Description complète** (4 000 caractères max) :

> Fenrir tient l'inventaire de vos réserves d'urgence et vous dit, chiffres à l'appui, combien de jours votre foyer peut tenir. Tout fonctionne sans réseau et reste chiffré sur votre téléphone : pas de compte, pas de serveur, pas de publicité.
>
> **VOS STOCKS, CLAIREMENT**
> • Fiches adaptées à chaque catégorie : eau, nourriture, santé, hygiène, animaux, énergie, matériel, outils, documents.
> • Eau en clair : potable, à filtrer (pluie, cuve) et ce que vos filtres peuvent encore filtrer, avec un compteur qui prévient quand changer le filtre.
> • Dates, lots et quantités ; date de préférence (DDM) et date limite (DLC) distinguées ; retrait d'un geste, « Annuler » en cas d'erreur.
> • Scanner de codes-barres en série : tout ajouter d'un coup, contenance lue sur l'étiquette, médicaments reconnus sans réseau.
> • Boîtes de rangement avec étiquette QR, sacs d'évacuation, documents et PDF gardés dans le coffre chiffré.
> • Animaux : ration, nourriture et eau comptées à part.
> • Volet armes et munitions facultatif, pour l'inventaire de ce que vous détenez légalement.
>
> **COMBIEN DE TEMPS TENEZ-VOUS ?**
> • Autonomie en jours (eau, vivres, énergie) selon votre foyer, hypothèses visibles et modifiables.
> • Indice de préparation, listes par paliers et plan d'action.
> • Plan d'achats mois par mois, avec prix et budget.
> • Pharmacie familiale : quantités à stocker selon le foyer et la durée.
> • Simulateur de crise jour par jour : coupure de courant ou d'eau, confinement, évacuation.
> • Rappels de péremption au texte neutre.
>
> **QUAND IL FAUT AGIR**
> • Écran Urgence, ouvert sans code depuis l'écran de verrouillage : numéros utiles, signal SOS lumineux, position GPS envoyée par SMS.
> • Plan familial : contacts, points de regroupement, itinéraires, plan de communication.
> • Cartes hors ligne (IGN) jusqu'à 100 km, points de repère (eau, cueillette, abris), trajet enregistré et retour au départ, import GPX, boussole.
> • Guide pratique hors ligne, fiches réflexes, plantes utiles et 40 champignons en photos ; « Mes fiches » pour vos propres textes, photos et PDF.
> • Alertes facultatives : vigilance météo, rappels de produits, ruptures de médicaments, séismes, restrictions d'eau, gaz, carburants.
> • Didacticiel complet dans les Réglages, bulles d'aide, mode lumière rouge pour la nuit.
>
> **VIE PRIVÉE ET SÉCURITÉ**
> • Base de données chiffrée (AES-256), ouverte par votre code maître.
> • Code de contrainte : un second code ouvre un coffre factice, si l'on vous force à ouvrir l'application.
> • Verrouillage automatique hors de l'application (40 secondes par défaut), captures d'écran bloquées.
> • Sauvegarde chiffrée dans le fichier de votre choix.
> • Partage du foyer : deux téléphones se synchronisent directement sur le Wi-Fi, chiffré de bout en bout, sans internet ni serveur.
>
> Fenrir aide à organiser vos réserves ; il ne remplace ni les consignes des autorités ni l'avis d'un professionnel de santé.

**Catégorie** : Outils. **Coordonnées** : adresse e-mail de contact (obligatoire, affichée publiquement sur la fiche). **Politique de confidentialité** : URL de `docs/confidentialite.md` (voir plus bas).

## Contenu de l'application (Play Console → Règles → Contenu de l'application)

### Politique de confidentialité

URL publique : `https://github.com/Helmet-Legend/survival-/blob/main/docs/confidentialite.md`
(ou la même page via GitHub Pages si elle est activée). Le même texte est dans l'application : Réglages → Confidentialité → Politique de confidentialité.

### Accès à l'application

« Toutes les fonctionnalités sont disponibles sans restriction. » À l'ouverture, l'application demande de créer un code maître de votre choix (aucun compte, aucun identifiant à fournir).

### Annonces

Non, l'application ne contient pas d'annonces.

### Sécurité des données

- **L'application collecte-t-elle ou partage-t-elle des données utilisateur ?** Oui (à cause des demandes réseau facultatives ci-dessous ; déclarer « Non » serait inexact).
- **Toutes les données sont-elles chiffrées en transit ?** Oui (HTTPS ; partage du foyer chiffré de bout en bout).
- **Les utilisateurs peuvent-ils demander la suppression ?** Oui : tout est sur le téléphone ; désinstaller l'application efface les données.
- Types de données à déclarer :

  | Type | Collectée | Partagée | Traitement | Facultatif | Finalité |
  | --- | --- | --- | --- | --- | --- |
  | Position approximative (zone de carte téléchargée, département suivi) | Oui | Non | Éphémère | Oui | Fonctionnalités de l'application |
  | Infos et performances de l'appli › Diagnostics (scanner de documents ML Kit : performances, erreurs) | Oui | Non | Non | Oui | Analyse, fonctionnalités de l'application |

- Ne pas déclarer : position précise (jamais envoyée par l'application ; l'envoi par SMS est une action de l'utilisateur dans sa messagerie), photos (restent sur l'appareil), identifiants (aucun), données de santé et inventaire (restent sur l'appareil), codes-barres (identifiant de produit, pas une donnée de l'utilisateur).

### Classification du contenu (questionnaire IARC)

- Catégorie : « Utilitaire, productivité, communication ou autre ».
- Violence, sexualité, langage, substances, jeux d'argent : Non. L'application n'affiche pas de violence ; le volet armes est un inventaire (texte et photos de l'utilisateur).
- Interaction entre utilisateurs, partage de contenu avec d'autres utilisateurs : Non (le partage du foyer relie deux appareils du même foyer, sans contenu public).
- Partage de la position avec d'autres utilisateurs : Non.
- Achats numériques : Non.

### Public cible et contenu

Tranche d'âge : 18 ans et plus uniquement. L'application n'attire pas particulièrement les enfants.

### Applications de santé

Cocher les fonctionnalités correspondantes : gestion des médicaments (inventaire et péremptions) et informations de premiers secours (fiches pratiques). Préciser que l'application n'est pas un dispositif médical et ne fournit ni diagnostic ni traitement.

### Autres déclarations

- Identifiant publicitaire : Non.
- Application gouvernementale : Non. Fonctions financières : Aucune. Application d'actualités : Non.
- Autorisation de position : premier plan uniquement (aucune demande d'accès en arrière-plan).
- Fonctions cachées : le code de contrainte est décrit dans la description complète ci-dessus ; le signaler aussi dans les notes pour l'examinateur si la Console le demande.

## Première publication (compte personnel)

1. Créer l'application dans la Play Console (nom « Fenrir », application gratuite).
2. Activer la signature d'application Play et envoyer `Fenrir-play-<version>.aab` (artefact `fenrir-play-aab` de la compilation GitHub, signé avec la clé d'envoi, voir `docs/google-play.md`).
3. Test fermé : au moins 12 testeurs inscrits pendant 14 jours d'affilée.
4. Demander l'accès à la production, puis publier.

## Images de la fiche

Dans `docs/play-store/` :

- `icone-512.png` : icône de la fiche (512 × 512).
- `banniere-1024x500.png` : image de présentation (1024 × 500).
- `captures/` : 7 captures de téléphone (1080 × 1920), prises sur l'aperçu de l'application avec les données d'exemple, dans l'ordre conseillé.
