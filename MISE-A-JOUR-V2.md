# Mise à jour v2.1 — suivi des corrections

Référence : *Cahier des charges — Corrections, évolutions fonctionnelles et techniques SYNAP-SUIVI v2.1*,
consolidation du 12 novembre 2026, et sa *Matrice de suivi des exigences et de recette*.
Ce tableau est le relevé des anomalies, des causes racines et des preuves de test demandé au § 13.

## Avancement par lot

| Lot | Contenu | Exigences | État |
|---|---|---|---|
| 1 | Téléversement, stockage, contrôles, rattachements documentaires | SF-01 | Développé, **à déployer** |
| 2 | Mise à jour autonome des diligences, contributions, validation | SF-06 bis, SF-06, SF-04 (socle) | Recetté en local et corrigé (A6 à A9), **à déployer** |
| 3 | Comptes externes, organismes, cloisonnement | SF-02 | Développé, recetté en local, règles validées, **à déployer** |
| 4 | Moteur de notification serveur, courriel, Teams | SF-03 | Développé, recetté en local, **à déployer** (paramètres SMTP à fournir) |
| 5 | Équipes et comités, ordonnancement hiérarchique | SF-04, SF-05 | Développé, recetté en local, **à déployer** |
| 6 | Livrables, tableaux de bord, PTBA, recherche, audit, administration | SF-07 à SF-14 | 6a à 6g (livrables, audit, PTBA et budget, recherche, tableaux de bord, incidents et temps, administration, formation et IA) développés et recettés en local |
| 7 | Recette intégrée, documentation, formation, mise en service | — | Recette intégrée, mise à jour et restauration testées en local ; guides d'exploitation, de formation et de mise en service rédigés ; **bascule à planifier** (prérequis à fournir) |
| P1 | PTBA — structure hiérarchique, codification, assistant, reprise | Cahier de spécifications PTBA, §§ 4 à 6, RG-01 à RG-07, RG-17 | Développé et recetté en local (22/22), **à déployer** |
| P2 | PTBA — rôles, livrables, préalables, budget par nature | Cahier de spécifications PTBA, §§ 6.7 à 6.10, 8.2, RG-16, REC-06, REC-10 | Développé et recetté en local, **à déployer** |

## État par exigence

| Exigence | Priorité | État | Reste à faire |
|---|---|---|---|
| SF-01 Téléversement et gestion documentaire | P0 | Corrigé | Recette sur le serveur après reconstruction |
| SF-02 Utilisateurs externes et partenaires | P0 | Développé, recetté en local | Recette sur le serveur ; mode d’accès depuis l’extérieur (§ 14) |
| SF-03 Notifications, alertes et escalades | P0 | Développé, recetté en local | Paramètres SMTP et canaux Teams à renseigner ; recette sur le serveur |
| SF-04 Affectations multiples, équipes et comités | P0 | Développé, recetté en local | Recette sur le serveur |
| SF-05 Ordonnancement hiérarchique | P0 | Corrigé, recetté en local | Recette sur le serveur |
| SF-06 / 06 bis Diligences, statuts, validation | P0 | Corrigé, recetté en local | Recette sur le serveur |
| SF-07 Livrables et validation documentaire | P1 | Développé, recetté en local (6a) | Recette sur le serveur |
| SF-08 Tableaux de bord et reporting | P1 | Livré (lot 6e), recette locale | Recette en production |
| SF-09 PTBA et articulation budgétaire | P1 | Livré (lot 6c), recette locale | Recette en production (règle de consolidation validée le 16/12/2026) |
| SF-10 Risques, difficultés, décisions, incidents | P1 | Registre des incidents livré (lot 6f), existant vérifié, recette locale | Recette en production |
| SF-11 Feuilles de temps | P1 | Vérifié et corrigé (lot 6f), recette locale | Recette en production |
| SF-12 Recherche globale | P2 | Livré (lot 6d), recette locale | Recette en production |
| SF-13 Audit, historique et traçabilité | P1 | Livré (lot 6b), recette locale | Recette en production |
| SF-14 Administration, IA, gouvernance, formation | P1 | Livré (lot 6g), recette locale ; IA sans fournisseur | Choix du service d’IA par la direction, puis branchement |

## Anomalies diagnostiquées

### A1 — Échec du téléversement au-delà de 1 Mo (SF-01)

**Cause racine.** Les dépôts passent par une action serveur Next.js, dont le corps de requête est
limité à 1 Mo par défaut. Au-delà, la requête est rejetée en HTTP 413 **avant** d'atteindre le code
applicatif : aucun message n'apparaissait à l'écran alors que l'interface annonçait 20 Mo.

**Preuve (journal du serveur, 06/11/2026).** Dépôt d'un PDF de 2,5 Mo :
`Error: Body exceeded 1 MB limit.` — `statusCode: 413` ; dépôt d'un PDF de 300 Ko : succès.

**Correction.** `serverActions.bodySizeLimit` dans `next.config.ts`, calé sur `MAX_UPLOAD_MB` + 5 Mo
de marge pour l'encodage multipart. La valeur est figée à la compilation : elle est passée en
argument de construction de l'image Docker.

### A2 — Échec de tous les dépôts en production (SF-01)

**Cause racine.** L'application s'exécute sous l'utilisateur `nextjs` (uid 1001) alors que le dossier
`/data/uploads`, créé par Docker au montage du volume, appartient à `root` : toute écriture échoue
en `EACCES`. Le dossier n'existait pas dans l'image, Docker ne pouvait donc pas reprendre ses droits.

**Correction.** Dossier créé et attribué dans l'image, plus un service `uploads-init` qui réajuste
les droits du volume au démarrage — nécessaire sur l'installation existante, dont le volume
appartient déjà à `root`.

**Vérification à faire sur le serveur :**

```bash
docker compose exec app ls -ld /data/uploads
docker compose logs app | grep -iE "EACCES|Body exceeded"
```

### A3 — Échecs silencieux (SF-01)

**Cause racine.** Aucune gestion d'erreur autour de l'écriture du fichier ni de l'enregistrement en
base : une panne de stockage remontait en erreur générique, sans message.

**Correction.** Écriture par fichier temporaire renommé en fin d'opération (jamais de fichier
incomplet), vérification de la taille écrite, messages explicites selon la cause (droits, espace
disque, dossier absent), suppression du fichier si l'enregistrement en base échoue, contrôle de la
taille et du format dans le navigateur avant envoi, et état du stockage affiché dans
Administration → Paramètres.

### A4 — Ordre d'affichage des phases (SF-05)

**Cause racine.** Le formulaire de planification envoie toujours `sortOrder = 0`
(`work-item-form.tsx`, champ caché). Tous les éléments ayant le même rang, l'affichage retombe sur
un tri alphabétique du libellé, d'où « Phase 1, Phase 10, Phase 2 ».

**Correction (lot 5).** Le champ caché est supprimé : le rang est attribué par le serveur, à la suite
des éléments de même rattachement, et un élément qui change de rattachement prend place à la fin de
ses nouveaux frères. À rang égal, le tri est naturel (« Phase 2 » avant « Phase 10 », sans tenir
compte des accents ni de la casse). Numérotation hiérarchique (1, 1.2, 1.2.3) dans le planning, le
Gantt, la RACI, le rapport de projet, l'export et les listes de choix du budget, des livrables et
des jalons. Réordonnancement par glisser-déposer entre éléments de même niveau, avec des boutons ↑/↓
qui offrent la même fonction au clavier ; chaque changement d'ordre est journalisé. La reprise de
l'initialisation renumérote les plannings existants dans l'ordre naturel, sans toucher un groupe
déjà ordonné.

### A5 — Mise à jour des diligences réservée aux responsables de projet (SF-06 bis)

**Cause racine.** Toutes les écritures sur une diligence passaient par `canEditProject`, qui
n'autorise que l'administrateur, le responsable ou le chef du projet et le manager de la direction
porteuse. Un agent à qui une diligence est confiée ne pouvait rien saisir, d'où le passage
systématique par l'administrateur que le cahier veut supprimer.

**Correction (lot 2).** Les droits sont désormais portés par l'affectation : responsable principal,
contributeur et validateur disposent chacun des actions qui les concernent, contrôlées côté serveur
à chaque appel.

### A6 — Validation possible hors circuit (SF-06)

**Constat (recette du 16/12/2026).** Le formulaire général de la diligence (onglet Diligences,
« Modifier ») proposait encore le champ Statut. Le chef de projet a passé une diligence de « À faire »
à « Validée » en un clic : sans validateur alors que la responsable est une utilisatrice ordinaire,
à 0 % d'avancement et sans soumission. Le circuit et les conditions de soumission étaient contournés.

**Cause racine.** `saveDiligence` (`monitoring-actions.ts`) enregistrait le `statusId` reçu sans
passer par les transitions de `src/lib/diligences.ts`.

**Correction.** Le statut n'est plus un champ du formulaire général : il est affiché en lecture seule
et ne change que par le circuit. Toute nouvelle diligence entre par « À faire ». Le même formulaire
refuse désormais un validateur identique au responsable principal, comme la fiche de la diligence.

### A7 — Contributions modifiables pendant et après la validation (SF-06 bis)

**Constat.** Sur une diligence validée, le chef de projet a retiré la contribution du responsable :
l'avancement consolidé est retombé à 0 % alors que le statut restait « Validée ». Le même défaut
permettait, pendant l'examen du validateur, de baisser l'avancement d'une diligence déjà soumise ;
la validation ne revérifiait pas les conditions.

**Correction.** Contributions, pondérations et avancements sont figés dès la soumission (« Achevée —
en attente de validation ») et après validation, clôture ou annulation ; une modification passe
par un retour « À corriger » ou une réouverture motivée. Contrôle côté serveur sur chaque action,
formulaires masqués à l'écran. Les conditions de soumission sont revérifiées au moment de valider.

### A8 — Diligence suspendue comptée en retard (SF-06, SF-03)

**Constat.** Une diligence suspendue dont l'échéance était dépassée n'apparaissait pas en retard dans
l'onglet Diligences, mais comptait dans la synthèse du projet, le score de santé et les rapports, et
le moteur d'alertes envoyait « Diligence en retard » à la responsable et au chef de projet.

**Cause racine.** Deux règles coexistaient : `isLate` (lot 2, tient compte de la suspension) et
`isDiligenceLate` (`src/lib/monitoring.ts`, antérieure), qui l'ignorait.

**Correction.** `isDiligenceLate` applique la même règle : la suspension arrête le décompte.

### A9 — Répartition des contributions impossible et reprise incomplète (SF-04, SF-06 bis)

**Constats.**
1. Le responsable porte 100 % à la création. Pour associer un contributeur, il fallait baisser
   sa propre part, ce que l'écran ne permettait pas : tout ajout était refusé (« dépasserait
   100 % »), sauf à retirer sa propre contribution et perdre son avancement.
2. Les diligences antérieures au lot 2 n'avaient aucune contribution. Leur responsable ne pouvait
   ni saisir d'avancement ni soumettre, et une diligence « Réalisée » reprise en « Validée »
   affichait 0 %.

**Corrections.**
1. La part de chaque contribution se modifie directement dans le tableau des contributions
   (responsable principal et chef de projet), avec le même contrôle du total et une trace au journal.
2. La reprise de l'initialisation donne au responsable une contribution unique à 100 %, achevée si
   la diligence est validée ou clôturée. Elle ne touche que les diligences sans contribution et peut
   être rejouée sans effet.

## Ce qui a été livré au lot 2

- **Circuit de statut** conforme au § SF-06 : À faire → En cours → Achevée en attente de validation →
  Validée ou À corriger, avec Bloquée, Suspendue, Clôturée et Annulée sur des circuits distincts.
  Les transitions sont déclarées dans `src/lib/diligences.ts` et vérifiées côté serveur ; un motif est
  exigé pour les décisions qui l'imposent.
- **Reprise des statuts antérieurs** sans perte : les diligences existantes sont repointées
  (Non démarrée → À faire, En attente → Bloquée, Réalisée → Validée) et les anciens statuts
  désactivés plutôt que supprimés.
- **Contributions pondérées** : responsable principal, contributeurs associés, part en pourcentage,
  échéance propre, caractère obligatoire. L'avancement consolidé est la somme des avancements
  individuels pondérés ; il ne se saisit pas directement.
- **Mise à jour autonome** : chaque intervenant met à jour sa seule contribution, dépose des pièces
  justificatives et commente, sans droit sur le reste du projet.
- **Validation** : validateur désigné individuellement, obligatoire quand le responsable est un
  utilisateur ordinaire ; aucune validation implicite ; retour « À corriger » motivé.
- **Conditions de soumission** affichées explicitement : pondérations à 100 %, contributions
  obligatoires terminées, avancement consolidé à 100 %, validateur désigné.
- **Report d'échéance** : demande motivée par le responsable, décision du chef de projet, échéance
  mise à jour seulement après approbation. La déclaration de retard (motif et date prévisionnelle)
  est distincte et ne vaut pas accord.
- **Notifications internes** sur affectation, soumission, retour à corriger, validation, retard
  déclaré et demande de report. Les canaux courriel et Teams arrivent au lot 4.
- **Traçabilité** : chaque changement de statut, d'avancement, de contribution et de validateur est
  journalisé avec acteur, date, valeur avant et après.

## Ce qui a été livré au lot 3

Le texte détaillé de SF-02 n'étant pas disponible dans le dépôt, le lot a été construit sur le plan
validé le 16/12/2026. Trois règles proposées faute de texte ont été validées le même jour : invitation
comme membre ou observateur seulement, externe jamais validateur, alerte 14 jours avant la fin d'accès.

- **Organismes partenaires** (Administration → Organismes partenaires) : nom, sigle, type
  (partenaire, bailleur, prestataire, administration, autre), correspondant. Désactiver un organisme
  ferme les sessions de ses utilisateurs et bloque leur connexion, sans supprimer comptes ni historique.
- **Profil « Externe (partenaire) »** : organisme actif et date de fin d'accès (incluse) obligatoires ;
  ni direction, ni pôle, ni N+1, ni fiche de temps. À l'échéance, la session tombe et la connexion
  est refusée avec un message explicite, donné seulement après un mot de passe correct. Un compte qui
  tient encore un rôle interne (chef ou responsable de projet, commanditaire, N+1, validateur) ne peut
  pas devenir externe. Tout changement de profil ferme les sessions ouvertes.
- **Cloisonnement, fermé par défaut** : `requireUser` refuse un externe partout, sauf dans les pages
  et actions qui l'acceptent explicitement : Mes actions, Notifications, Mon compte, et dans un projet
  où il est invité, les onglets Diligences et Documents. Une page ou une action ajoutée plus tard est
  donc fermée aux externes sans rien faire. Dans ces onglets, il ne voit que les diligences où il
  intervient et les pièces qui s'y rattachent ou qu'il a déposées (`src/lib/external.ts`).
  Téléchargements et exports suivent la même règle.
- **Invitation** depuis l'onglet Équipe, comme membre ou observateur seulement,
  avec notification à l'invité. Les retirer de l'équipe coupe aussitôt leur accès au projet.
- **Rôles internes protégés** : un externe ne peut être ni responsable, ni chef de projet, ni
  commanditaire, ni N+1, ni **validateur** d'une diligence. Une diligence confiée à un
  externe exige toujours un validateur interne. Les externes ne sont pas proposés dans les
  sélecteurs de la planification, des risques, des réunions, des livrables, du PTBA et de la stratégie.
- **Traçabilité** : invitation (« Invitation d’un externe »), refus d'accès avec la page demandée
  (« Accès refusé »), connexion après échéance (« Accès échu »), changements d'organisme et de date
  de fin dans l'historique du compte.
- **Alertes** : les administrateurs et l'intéressé sont prévenus 14 jours avant la fin d'un accès
  externe.

## Ce qui a été livré au lot 6a — livrables et validation documentaire

Le lot 6 est découpé en sous-lots, validés le 16/12/2026 :
- 6a : livrables ;
- 6b : audit ;
- 6c : PTBA et budget ;
- 6d : recherche ;
- 6e : tableaux de bord ;
- 6f : risques et temps ;
- 6g : administration, formation et IA, cadré le 16/12/2026 (IA : module désactivé, fournisseur à choisir).

La règle de verrouillage a été validée le même jour.

- **Statut non saisissable** : le formulaire du livrable n'a plus de champ Statut. C'était le même
  défaut que l'anomalie A6 : n'importe qui pouvait déclarer un livrable « Validé ». Le statut suit le
  circuit Prévu → En cours → Soumis à validation → Validé, ou retour « À corriger » avec un motif
  obligatoire. Le chef de projet annule, réactive ou rouvre, toujours avec un motif.
- **Document obligatoire et versions** : le responsable du livrable et le chef de projet déposent le
  document depuis la fiche du livrable, sans droit d'édition sur le projet. Chaque dépôt crée une
  nouvelle version chaînée à la précédente, et le livrable pointe toujours sur la dernière. Le
  premier dépôt fait passer le livrable « En cours ». Sans document, la soumission est refusée avec
  la liste des éléments manquants. La date réelle de livraison est posée à la soumission.
- **Validateur** : une personne interne distincte du responsable, ou un comité (lot 5), selon la
  même règle que pour les diligences. Un responsable de rang suffisant peut valider seul ; sinon,
  un validateur est obligatoire. Sans validateur désigné, c'est le chef de projet qui valide. Le
  responsable ne valide jamais son propre livrable, même s'il siège au comité.
- **Verrouillage** (règle validée) : un livrable soumis ou validé ne change plus de document ni de
  validateur, ne reçoit pas de nouvelle version (ni depuis sa fiche ni depuis l'onglet Documents) et
  ne se supprime pas. Ses versions non plus. Le serveur refuse aussi un formulaire falsifié. Seule
  une réouverture motivée par le chef de projet lève le verrou et annule la validation précédente.
- **Livrables attendus par une diligence** (reste de SF-06) : un livrable peut être rattaché à une
  diligence. Tant qu'il n'est ni validé ni annulé, la diligence ne peut pas être soumise. La fiche
  de la diligence liste ses livrables attendus et leur statut. Le responsable de la diligence est
  prévenu quand un livrable attendu est validé.
- **Notifications et alertes** (moteur du lot 4) :
  - soumission : le validateur ou les membres du comité ;
  - retour à corriger, validation, réouverture : les personnes concernées ;
  - livrable en retard : le responsable et le chef de projet ;
  - validation en attente depuis 5 jours : relance du validateur ; à 10 jours : escalade au chef de projet.

  Les livrables entrent dans la famille de courriel « Diligences et livrables ».
- **Mes actions** : un tableau « Mes livrables » liste ceux que je porte et ceux qui attendent ma
  validation.
- **Reprise** : les livrables « Livrés » existants deviennent « Soumis à validation » et attendent
  une décision ; les « Validés » gardent leur statut.

## Ce qui a été livré au lot 6b — audit et traçabilité

- **Consultations tracées** (« Consultation ») : chaque onglet d'un projet, la fiche d'une diligence,
  le rapport de projet, le rapport de portefeuille et le journal lui-même. La ligne garde la page
  vue. Une même personne qui revient sur la même page dans la demi-heure n'ajoute pas de ligne.
- **Téléchargements tracés** (« Téléchargement ») : document, projet et version. Un double clic
  dans les 2 minutes ne crée pas de doublon.
- **Exports tracés** (« Export ») : jeu de données et nombre de lignes. Un export refusé reste
  journalisé comme refus d'accès.
- **Journal** (Administration → Journal) :
  - nouveaux filtres par type d'objet et par objet. Un clic sur un objet affiche tout son historique ;
  - consultations, téléchargements et exports masqués par défaut, avec une case pour les inclure ;
  - colonne Adresse IP.
- **Export du journal** : bouton « Exporter (Excel) », avec les filtres en cours. Il est limité à
  50 000 lignes et réservé aux profils habilités (administrateur, direction). L'export du journal
  est lui-même journalisé, avec ses filtres.
- **Journal inaltérable, conservé 10 ans** : la base de données elle-même refuse toute
  modification, toute suppression de moins de 10 ans et tout vidage de la table, même par une
  requête SQL directe. Seule exception : l'effacement automatique du lien vers un compte supprimé.
  Le nom de l'auteur reste conservé.
- **Purge automatique** : une fois par jour, le moteur de notification supprime les lignes de plus
  de 10 ans. La purge laisse elle-même une trace (« Purge ») avec le nombre de lignes supprimées.

## Ce qui a été livré au lot 6c — PTBA et articulation budgétaire

Avant ce lot, la liaison PTBA ↔ projet existait en base, mais aucun écran ne permettait de la créer.
Le budget d'une activité ne reprenait pas celui des projets.

- **Rattachement dans les deux sens** :
  - depuis la fiche d'une activité du PTBA, bloc « Projets contributeurs » ;
  - depuis l'onglet Budget d'un projet, section « Rattachement au PTBA ».

  On y fixe la part du projet imputée à l'activité, en pourcentage, avec un commentaire facultatif.
  La part se modifie ou se retire au même endroit.
- **Qui rattache** : les profils qui gèrent le PTBA (administrateur, direction, manager), et ceux
  qui peuvent modifier le projet (responsable, chef de projet, manager de la direction). Jamais un
  externe, jamais sur un exercice clos. Le serveur refuse une requête forgée et trace le refus.
- **Pas de double compte** : sur un même exercice, les parts d'un projet ne dépassent pas 100 %.
  Exemple : 60 % à une activité laisse 40 % aux autres, et le message indique ce qui reste. L'onglet
  Budget affiche la part du projet non rattachée.
- **Budget consolidé par activité** :
  - Prévu : saisi sur l'activité, par nature.
  - Engagé : saisie directe hors projets, plus les engagements des projets liés au prorata de leur part.
  - Consommé : saisie directe hors projets, plus les dépenses réalisées des projets liés au prorata.
  - Solde et taux d'exécution (consommé / prévu), avec un signal en cas de dépassement.

  La fiche détaille l'origine de chaque montant. Elle signale aussi l'écart entre le prévu de
  l'activité et les budgets des projets imputés (budget révisé, sinon initial). Les champs
  « Engagé » et « Payé » de l'activité sont renommés « hors projets ».
- **PTBA** :
  - colonnes Engagé et Consommé consolidées ;
  - codes des projets liés sur chaque activité ;
  - budget consolidé de l'exercice.

  Le filtre par projet ne propose plus que les projets visibles par l'utilisateur.
- **Avancement** : quand l'avancement d'un projet change (planning ou fiche), celui des
  activités liées est recalculé, pondéré par les parts.
- **Export Excel « PTBA consolidé »** : depuis le PTBA et depuis Rapports & exports. Il contient le
  prévu, l'exécution directe, la part des projets, les totaux, le solde, le taux et les projets liés
  avec leur part.
- **Traçabilité** : chaque rattachement, changement de part et retrait est journalisé deux fois,
  sur l'activité et sur le projet.
- **Correctif** : l'historique d'une activité PTBA n'enregistrait aucune modification. L'état
  « avant » était relu après l'écriture. C'est corrigé.
- **Correctif lié au 6b** : les historiques affichés sur la fiche projet et sur la fiche activité,
  ainsi que le compteur d'événements de l'accueil administrateur, excluent les consultations,
  téléchargements et exports. Ces actions restent visibles dans le journal.

## Ce qui a été livré au lot 6d — recherche globale

- **Barre de recherche** en haut du menu, sur toutes les pages, ordinateur et mobile. Elle mène
  à la page « Recherche » (`/recherche`).
- **Périmètre** :
  - projets : code, nom et description ;
  - diligences : titre, description et commentaire ;
  - livrables ;
  - documents : titre, description et nom de fichier, dernière version seulement ;
  - risques et problèmes, avec le plan de mitigation ;
  - réunions : sujet, lieu et compte rendu ;
  - décisions ;
  - activités du PTBA.
- **Saisie tolérante** :
  - majuscules et accents ignorés : « reunion » trouve « Réunion » ;
  - plusieurs mots doivent tous figurer ;
  - deux caractères au minimum ;
  - mots trouvés surlignés et extrait du texte autour.
- **Résultats** : regroupés par type, avec le nombre de résultats par type, 5 résultats par type
  sur la vue générale et 50 sur la vue d'un seul type. Chaque résultat mène à la fiche ou à
  l'onglet du projet ; un document a un bouton « Télécharger » direct.
- **Droits** : un résultat n'apparaît que si l'utilisateur peut l'ouvrir. Les règles sont les
  mêmes que celles des pages.
  - Un interne voit les projets qui lui sont visibles et leur contenu.
  - Un externe voit ses projets, ses diligences et ses documents (périmètre SF-02). Il ne voit
    ni risques, ni réunions, ni livrables, ni PTBA, même en forçant le type dans l'adresse.
- **Déploiement** : la migration active l'extension PostgreSQL `unaccent`. Elle est fournie avec
  l'image `postgres:17-alpine` et peut être installée par le propriétaire de la base, sans
  super-utilisateur.

## Ce qui a été livré au lot 6e — tableaux de bord

- **Circuit des diligences** :
  - diligences ouvertes, en retard et à valider ;
  - escaladées au N+1, puis à la direction ;
  - validateurs relancés et validations escaladées ;
  - diligences retournées « À corriger » et demandes de report en attente ;
  - délai moyen de validation sur 90 jours ;
  - répartition par statut.
- **Circuit des livrables** :
  - livrables attendus, en retard et à valider ;
  - relances et escalades de validation ;
  - délai moyen de validation et répartition par statut.
- **Retards et escalades** : les 15 situations les plus graves, avec responsable, statut,
  ancienneté et niveau atteint. Les escalades viennent en premier, puis les plus anciennes ;
  chaque ligne mène à la fiche. Les seuils sont ceux du moteur d'alertes (Administration →
  Notifications et envois) : le tableau montre exactement ce que les alertes ont signalé.
- **Santé des projets** : deux colonnes ajoutées, diligences en retard (dont escaladées) et
  éléments à valider.
- **Filtre par direction**, toujours à l'intérieur du périmètre visible. Une direction forcée
  dans l'adresse ne donne rien de plus.
- **Exports Excel**, depuis le tableau de bord (avec le filtre en cours) et depuis Rapports &
  exports, et tracés dans le journal :
  - « Tableau de bord par projet » : santé, score, avancement, budget, diligences et livrables
    (en cours, en retard, escaladés, à valider), jalons, risques, indicateurs ;
  - « Retards et escalades » : la liste complète.
- **Correctif de droits** : le bloc « Temps consacré aux projets » additionnait les heures de
  tous les projets, y compris ceux que l'utilisateur ne voit pas, dont il affichait le nom.
  Il est désormais limité aux projets visibles. Le temps hors projet n'est montré qu'aux profils
  qui voient tout le portefeuille ; les autres ne voient que le leur.

## Ce qui a été livré au lot 6f — incidents et feuilles de temps

- **Registre des incidents**, nouvel onglet « Incidents » du projet, après « Risques » :
  - code par projet (INC-001…), date de survenue (jamais dans le futur), gravité (mineure,
    majeure, critique), catégorie (celles des risques), description, impact et mesures
    immédiates ;
  - lien facultatif vers un risque du registre : le risque passe alors à « Avéré » ;
  - tout utilisateur interne qui voit le projet peut déclarer un incident ; seuls les
    responsables du projet désignent le responsable de traitement ;
  - cycle : Ouvert → En traitement → Résolu → Clos. La résolution exige la solution apportée ;
    la clôture et la réouverture sont réservées aux responsables du projet, la réouverture
    exige un motif ;
  - le responsable de traitement complète l'analyse (impact, mesures, cause racine) ; les
    responsables du projet modifient tout tant que l'incident n'est pas clos ;
  - actions correctives : des diligences du projet sont rattachées à l'incident ; la fiche de
    la diligence affiche « Action corrective de INC-xxx » (masqué aux comptes externes) ;
  - notifications (famille « Risques, incidents et budget ») : déclaration aux responsables
    du projet, avec un niveau qui suit la gravité ; affectation au responsable de traitement ;
    résolution au déclarant et aux responsables ; réouverture au responsable de traitement ;
  - indicateurs de l'onglet : incidents déclarés, ouverts, critiques ouverts, délai moyen de
    résolution. La liste montre les incidents ouverts, « Tous » montre l'historique ;
  - toute action est tracée ; une transition refusée est enregistrée comme refus d'accès ;
  - l'onglet est fermé aux comptes externes.
- **Intégrations** : recherche globale (comptes internes seulement), tableau de bord
  (« Incidents ouverts », « dont critiques », « Incidents sans responsable »), export Excel
  « Registre des incidents » et deux colonnes dans l'export du tableau de bord.
- **Existant vérifié** : registre des risques et matrice de criticité, réunions et décisions,
  feuilles de temps (saisie, soumission, validation et rejet par le N+1, réouverture, export).
- **Correctifs SF-11** :
  - la saisie de temps vérifiait le projet seulement dans la liste proposée. Une requête forgée
    pouvait imputer du temps à n'importe quel projet, même confidentiel. Le serveur refuse
    désormais un projet dont la personne n'est ni membre, ni chef, ni porteur, et trace le
    refus ;
  - la personne n'était pas prévenue de la décision sur sa fiche. Elle reçoit maintenant une
    notification « Fiche de temps validée » ou « Fiche de temps rejetée », avec le motif du
    rejet et un lien vers la semaine.

## Ce qui a été livré au lot 7 — recette intégrée et préparation de la mise en service

- **Recette sur un build de production** :
  - serveur autonome, comme dans l'image Docker, avec `NODE_ENV=production` ;
  - base neuve : migrations depuis zéro, puis seed ;
  - parcours complet par l'interface : 45 contrôles réussis, rejoué une seconde fois sur la même
    instance avec 44 contrôles réussis (la seconde exécution n'a plus à changer le mot de passe
    initial).
- **Recette de l'image Docker** (après fusion dans `main`, commit `fbb4cf5`) :
  - construction des images `app` et `migrate` en 2 min 25 ; `docker compose up` sur volumes
    neufs : `uploads-init` et `migrate` terminent avec le code 0 (20 migrations, administrateur
    créé), `app` passe `healthy`, `/api/sante` répond `{"statut":"ok"}` ;
  - parcours intégré sur les conteneurs : 45 contrôles réussis sur 45 ;
  - sauvegarde automatique produite au démarrage (base et documents) ;
  - redémarrage : aucune migration en attente, administrateur déjà présent, rien n'est recréé ;
  - limite de l'essai : le dépôt de paquets Alpine est bloqué dans l'environnement de test,
    l'installation de `libc6-compat` n'a donc pas pu y être rejouée. À cette ligne près, et au
    passage par le proxy de l'environnement de test près, le Dockerfile est celui du dépôt. Ce dépôt figure désormais dans les accès sortants vérifiés par
    `scripts/verifier-serveur.sh`.
- **Mise à jour depuis la version en service (commit `4db7da5`)** :
  - base peuplée avec des diligences dans les cinq anciens statuts, des livrables soumis et
    validés, une notification non envoyée, un planning non ordonné, une fiche de temps et un
    risque ;
  - les 12 migrations s'appliquent ;
  - la reprise convertit les statuts, crée les contributions, date les livrables, marque
    l'ancienne notification comme déjà traitée (elle ne sera pas renvoyée par courriel) et
    renumérote le planning ;
  - un second passage du seed est sans effet ;
  - 45 pages, utilisateur et administrateur, répondent sans erreur.
- **Sauvegarde et restauration** :
  - sauvegarde de la base au format `pg_dump -Fc` et archive des documents ;
  - modification de la base, puis restauration avec `--clean --if-exists` sur la base en
    service ;
  - après restauration : données identiques, protection du journal et extension de recherche
    présentes, recherche et téléchargement des pièces opérationnels.
- **Sonde de disponibilité** `/api/sante` : publique, elle ne renvoie qu'un état. Elle est
  branchée sur un healthcheck du conteneur `app`. La purge des sauvegardes à 14 jours a été
  réécrite sous une forme plus lisible et vérifiée.
- **`recette/parcours-integre.mjs`** : le parcours de recette, rejouable sur l'instance de
  recette du serveur. Chaque exécution utilise un suffixe unique.
- **Documentation** :
  - [docs/EXPLOITATION.md](docs/EXPLOITATION.md) : installation, variables, proxy HTTPS,
    mise à jour, sauvegarde et restauration, supervision, dépannage, sécurité ;
  - [docs/PLAN-FORMATION.md](docs/PLAN-FORMATION.md) : sept sessions par profil, avec exercices ;
  - [docs/MISE-EN-SERVICE.md](docs/MISE-EN-SERVICE.md) : prérequis, calendrier, procédure de
    bascule et de retour arrière, procès-verbal de recette par famille d'exigences.
- **Point d'attention pour le proxy HTTPS** : le journal retient l'adresse IP transmise dans
  `X-Forwarded-For`. Le proxy doit remplacer cet en-tête, sans le compléter (§ 5 du guide).

## Ce qui a été livré au lot P2 — PTBA : détails d'exécution

Référence : *Cahier de spécifications PTBA*, §§ 6.7 (livrables), 6.9 (rôles), 6.10 (préalables), 8.2
(budget), RG-16, REC-06, REC-10.

- **Rôles par activité** (`PtbaActivityRole`) : responsable principal (obligatoire), secondaire,
  superviseur, validateur nominatif, participants. Chaque rôle a une date d'effet ; un remplacement
  clôt le rôle précédent avec son motif, l'historique est affiché sur la fiche. Le rôle est distinct
  du profil : le responsable principal ou secondaire gère livrables et préalables même sans le droit
  « Gérer le PTBA ». Les anciens participants deviennent des rôles « Participant ».
- **Livrables** (`PtbaDeliverable`) : intitulé, description, type (liste administrable), obligatoire ou
  facultatif, dates prévisionnelle et réelle, responsable de production, validateur, statut (à
  produire, soumis, à corriger, validé), commentaire. La preuve est un fichier et/ou un lien, déposé à
  la soumission ; elle se télécharge depuis la fiche par tout compte interne, chaque téléchargement est
  tracé, les externes sont refusés. Le validateur désigné (à défaut celui de l'activité, à défaut un
  profil autorisé à valider le PTBA) valide ou demande une correction motivée ; il ne peut être ni la
  personne qui soumet ni le producteur. Chaque étape est historisée et notifiée.
- **Préalables** (`PtbaPrerequisite`) : description, catégorie (liste administrable : décision, budget,
  ressource humaine, disponibilité technique, contractualisation, partenaire externe, autre),
  bloquant ou non, responsable, date attendue, statut (à lever, en cours, levé, sans objet),
  commentaire et pièce justificative. Un préalable bloquant non levé dont la date est passée, ou dont
  l'activité démarre sous 15 jours, signale un risque sur la fiche, dans le tableau et à la revue de
  l'assistant.
- **Budget** (`PtbaBudgetLine`) : une ligne par nature (liste administrable, initialisée avec RH,
  Prestations, Investissements, Fonctionnement), ventilation trimestrielle facultative qui doit
  totaliser le prévu, source et date de mise à jour ; source et date aussi pour l'engagé et le payé
  hors projets. Solde = prévu − consommé ; taux = consommé ÷ prévu, « Non calculable » si le prévu est
  nul ; le disponible après engagements reste affiché.
- **Comptes désactivés** (RG-16, REC-10) : rien n'est supprimé. Leurs rôles, livrables non validés et
  préalables non levés sont signalés (bandeau du tableau, revue de l'assistant) et se réaffectent en une
  fois depuis *PTBA › Réaffectation*, à une date d'effet, l'historique restant intact.
- **Duplication d'exercice** : reprend rôles en cours, lignes budgétaires, livrables et préalables
  (statuts, preuves et dates réelles remis à zéro).
- **Reprise** : migration SQL `ptba_p2_reprise` (budget des quatre anciennes colonnes en lignes par
  nature, responsable et participants en rôles) ; le seed convertit les lignes « Livrables : » et
  « Préalables : » recopiées dans la description des activités du PTBA 2026 en fiches (livrables
  obligatoires à échéance de fin d'activité, préalables à catégoriser). Idempotent.

Après déploiement : catégoriser les préalables repris et marquer les bloquants ; désigner producteurs
et validateurs des livrables ; vérifier les natures, types et catégories dans Administration ›
Référentiels.

## Ce qui a été livré au lot P1 — PTBA : structure hiérarchique

Référence : *Cahier de spécifications PTBA Synap-Suivi* et cadrage validé (arbitrages A1 à A10).

- **Structure propre à chaque exercice** : axe → objectif → résultat attendu → IOV → activité (tables
  `PtbaAxis`, `PtbaObjective`, `PtbaResult`, `PtbaIndicator`, `PtbaActivityIndicator`). L'exercice a
  désormais des dates de début et de fin.
- **Codification automatique** (RG-03) : 1 / 1.2 / 1.2.3 / 1.2.3-IOV1 / 1.2.3.4, recalculée à chaque
  ajout, suppression ou réordonnancement tant que l'exercice est en préparation ou en validation ; figée
  dès la soumission au CA (un nouvel élément prend alors le rang suivant).
- **Règles de saisie de l'activité** (RG-05, RG-07, RG-17) : résultat attendu, direction pilote,
  responsable principal et période obligatoires ; période incluse dans l'exercice ; trimestres déduits
  des dates ; IOV contributifs choisis parmi ceux du résultat.
- **Écrans** : onglets *Arborescence*, *Activités (tableau)* et *Assistant de construction* (9 étapes,
  progression calculée à partir des données, revue des points bloquants et d'attention). Le tableau
  filtre par axe, objectif et résultat. L'export CSV ajoute axe, objectif, résultat, IOV, dates,
  trimestres et ancien code.
- **Duplication d'exercice** : structure, IOV et activités copiés (dates décalées, budget prévu repris) ;
  ni réalisations, ni dépenses, ni statuts, ni liens projets, ni référence ni cible des IOV.
- **Plan stratégique** : conserve vision, mission et orientations, liste les exercices rattachés ;
  l'ancienne chaîne axes → objectifs → résultats devient une archive en lecture seule.
- **Reprise automatique** (`prisma/seed.ts`, exécutée par le conteneur `migrate`) : les axes, objectifs
  et résultats utilisés sont copiés dans chaque exercice avec leur ancien code ; les activités sans
  résultat sont regroupées sous un axe « À classer » ; chaque changement de code est tracé dans
  l'historique. La reprise est idempotente.

Recette locale (Playwright, 22 contrôles) : création d'exercice et doublon refusé (REC-01), chaîne
créée dans l'ordre avec codes générés (REC-02), activité sans résultat refusée (REC-03), période hors
exercice refusée, trimestres déduits, réordonnancement et renumérotation, duplication et seconde
duplication refusée, reprise affichée, revue de l'étape 9.

**Structure officielle du PTBA 2026** (document « PTBA 2026 SYNAPSYS – v27022026 – VF ») : extraite
du PDF dans `prisma/data/ptba-2026.json` (4 axes, 13 objectifs, 30 résultats, 30 IOV, 116 activités
avec livrables, trimestres, responsables et préalables) et chargée une seule fois au déploiement dans
l'exercice 2026. Les codes produits sont ceux du document ; deux numéros erronés du document sont
corrigés et gardés comme ancien code (3.3.2.1 → 3.3.3.1, 4.3.2.& → 4.3.2.1). Une activité déjà saisie
avec le même intitulé est rattachée à sa place officielle, avec son exécution, au lieu d'être
dupliquée. Les trimestres donnent la période ; la direction pilote est retrouvée quand le responsable
du document correspond au code ou au nom d'une direction ; les unités responsables sont notées dans la
description ; livrables et préalables deviennent des fiches (lot P2). Les axes vides repris de l'ancien
plan sont retirés.

Après déploiement : reclasser les activités restées « À classer » (ou les supprimer si elles font
doublon), désigner le responsable principal et la direction pilote de chaque activité (signalés par
la revue de l'assistant), puis renseigner les valeurs de référence et cibles chiffrées des IOV.

## Ce qui a été livré au lot 6g — administration, formation et IA

Cadrage validé le 16/12/2026 : matrice des droits en lecture seule, charte d'utilisation,
guides intégrés, et pour l'IA un module désactivé et indépendant du fournisseur (option C),
avec garde-fous. Le choix du service d'IA reste à la direction.

- **Gouvernance des accès** (Administration) :
  - **Matrice des droits** : droits transversaux par profil et règles d'accès aux projets,
    tirés des règles appliquées par la plateforme ; export Excel. Ouverte aux profils qui
    consultent le journal ou gèrent les comptes. La consultation est tracée.
  - **Revue des accès** :
    - comptes sans connexion depuis 30 à 365 jours (90 par défaut) ;
    - externes échus encore actifs, fins d'accès sous 30 jours ;
    - comptes sans N+1, comptes verrouillés, administrateurs ;
    - désactivation en lot, avec un motif repris dans le journal et les sessions fermées. On
      ne peut désactiver ni son propre compte, ni le dernier administrateur actif ;
    - export Excel.
  - **Charte d'utilisation** :
    - versions numérotées, non modifiables une fois publiées ;
    - tant que la dernière version n'est pas acceptée, toute page renvoie vers la charte, pour
      les internes comme pour les externes ;
    - chaque publication et chaque acceptation sont tracées ;
    - suivi des comptes actifs qui n'ont pas encore accepté.
    Sans charte publiée, rien n'est demandé. Limite : les téléchargements directs par lien
    (documents, exports) ne sont pas bloqués avant l'acceptation.
  - **Santé de la plateforme** :
    - base de données (taille, dernière migration), stockage, courriel SMTP, adresse publique ;
    - moteur d'alertes (dernière analyse), envois en attente ou en échec ;
    - journal et dernière purge ;
    - sessions, échecs de connexion, refus d'accès ;
    - charte.
    Chaque ligne est notée OK, À surveiller ou Anomalie, avec l'action à mener. Les
    sauvegardes relèvent de l'hébergement et n'y figurent pas.
- **Formation** :
  - « Aide et formation » propose sept guides pas à pas :
    - premiers pas ;
    - diligences et temps ;
    - pilotage de projet ;
    - validation ;
    - suivi du portefeuille ;
    - administration ;
    - partenaire.
  - les guides sont recommandés selon le profil et les rôles réellement tenus ;
  - le guide d'administration est réservé aux administrateurs, les externes ne voient que le
    leur ;
  - un bouton « ? » sur chaque écran ouvre la section utile ;
  - une page « Nouveautés » est filtrée selon le public.
- **Assistant IA** (Administration → Assistant IA) :
  - **Réglages** :
    - désactivé par défaut ;
    - un usage pour l'instant : synthèse de la situation d'un projet ;
    - fournisseur « Aucun » tant que la direction n'a pas choisi ; brancher un service en
      ligne ou interne revient à ajouter un fournisseur dans `src/lib/ai/providers.ts`.
  - **Garde-fous** :
    - **Projets confidentiels** : un projet peut être marqué confidentiel dans son onglet
      Informations ; il n'est alors jamais transmis.
    - **Données envoyées** :
      - seulement une liste fermée de champs : statut, avancement, dates, budget consolidé,
        jalons ;
      - les effectifs des diligences et livrables, avec les diligences en retard ;
      - les risques et incidents ouverts, les décisions récentes.
    - **Personnes** : désignées par leur rôle sur le projet. Les noms, courriels et numéros
      présents dans les textes sont remplacés. Le remplacement des noms de famille est
      volontairement large : un nom qui est aussi un mot courant est masqué partout.
    - **Ce qui n'est jamais envoyé** : documents, commentaires, motifs, fiches de temps,
      descriptions détaillées.
    - **Accès** : réservé aux responsables du projet.
    - **Ce que fait l'IA** : elle propose ; rien n'est enregistré automatiquement.
  - **Traçabilité** : chaque usage est tracé (qui, quel projet, quel usage, volume,
    fournisseur), jamais le contenu.
  - **Aperçu** : un aperçu, projet par projet, montre aux administrateurs exactement ce qui
    sortirait, sans rien envoyer. Activé sans fournisseur, l'assistant montre au chef de
    projet ces mêmes données et indique que rien n'est envoyé.

## Ce qui a été livré au lot 4

Le lot suit le plan validé le 16/12/2026, avec l'option A pour Teams : une publication dans des
canaux par un lien « Workflows », sans inscription d'application Microsoft Graph.

- **Moteur serveur** (`src/lib/notify/`, démarré par `src/instrumentation.ts`) : un cycle par minute,
  que quelqu'un soit connecté ou non. Le cycle analyse les alertes à l'intervalle réglé (15 minutes
  par défaut), répartit les nouvelles notifications par canal, puis envoie. Un bail en base garantit
  qu'un seul serveur exécute le cycle à la fois. `NOTIFICATIONS_WORKER=false` coupe le moteur.
- **Courriel** par le serveur SMTP de l'organisation (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
  `SMTP_PASSWORD`, `SMTP_FROM`, `APP_URL` pour les liens). Rien de tout cela n'est stocké en base.
  - Les alertes et les critiques partent dans la minute.
  - Les informations sont regroupées dans un récapitulatif quotidien, à 7 h 30, heure de Dakar par
    défaut. Ce qui a déjà été lu dans l'application en est retiré.
  - Rien n'est envoyé à un compte désactivé ou dont l'accès externe a pris fin.
  - Message en HTML et en texte, avec un lien vers la fiche concernée.
- **Préférences** (Mon compte) : chacun coupe le courriel par famille (diligences, planification,
  risques et budget, temps, compte, escalades). Les alertes critiques partent toujours. Un externe ne
  voit que les familles qui le concernent.
- **Teams, option A** (Administration → Notifications et envois) : des canaux alimentés chacun par
  un lien Workflows, avec un bouton de test.
  - Chaque canal publie les alertes critiques, ou dès le niveau « Alerte » si on le règle ainsi,
    plus les escalades et les relances.
  - Un canal peut être limité aux projets d'une direction.
  - Une même alerte n'est publiée qu'une fois par canal, même si elle vise plusieurs personnes.
  - Le lien, qui fait office de secret, n'est jamais affiché en entier et doit être en HTTPS.
  - Les alertes adressées à un externe ne sont pas relayées sur Teams.
- **Escalades et relances**, avec des seuils réglables :
  - diligence en retard de 7 jours : le N+1 du responsable et le chef de projet ;
  - retard de 14 jours : les comptes « Direction » de la direction porteuse ;
  - validation en attente depuis 5 jours : relance du validateur ou des membres du comité ;
    à 10 jours : escalade au chef de projet ;
  - jalon dépassé depuis 7 jours : le commanditaire.
- **Journal d'envoi** : pour chaque message, le canal, le destinataire, l'objet, le statut (en attente,
  envoyé, en échec, ignoré avec sa cause), le nombre de tentatives et la dernière erreur.
  - Un envoi en échec est retenté après 5 minutes, puis 30 minutes, puis 2 heures. Après la
    quatrième tentative manquée, il passe « en échec » et peut être relancé à la main.
  - Courriel de test et lancement manuel d'un cycle depuis le même écran.
- **Reprise** : les notifications antérieures au lot 4 sont marquées comme déjà traitées par la
  migration. Le premier démarrage n'envoie donc pas l'historique par courriel.
- **Limite connue** : un N+1 qui n'est ni membre du projet ni manager de sa direction reçoit
  l'escalade, mais ne peut pas ouvrir la fiche. Il faut décider s'il doit avoir un accès en lecture
  au projet.

## Ce qui a été livré au lot 5

**SF-05 — ordonnancement hiérarchique** : voir la correction de l'anomalie A4.

**SF-04 — équipes et comités.** Le texte détaillé n'étant pas disponible, le lot suit le plan validé
le 16/12/2026.

- **Référentiel** (Administration → Équipes et comités) : nom, nature (équipe ou comité), mission,
  animateur ou président, membres. L'animateur est toujours membre et toujours interne. On désactive
  un groupe, on ne le supprime pas. Toute création ou modification est journalisée, membres compris.
- **Confier une diligence à une équipe** (fiche de la diligence, responsable principal ou chef de
  projet) : les membres actifs qui ne contribuent pas encore deviennent contributeurs et sont notifiés.
  Deux répartitions au choix : partager le reste non attribué sans toucher aux parts existantes, ou
  parts égales entre tous les intervenants, responsable compris. C'est le choix proposé par défaut
  quand tout est déjà attribué. Les arrondis tombent juste (33,33 + 33,33 + 33,34). Un externe n'est
  retenu que s'il fait partie de l'équipe du projet ; il est signalé sinon.
- **Ajouter une équipe ou un comité au projet** (onglet Équipe) : les membres absents du projet sont
  affectés comme « Membre ». Les personnes déjà présentes gardent leur rôle. Un externe n'est ajouté
  que si son accès et son organisme sont valides, et il reçoit son invitation comme au lot 3.
- **Validation collégiale** : un comité se désigne comme validateur, à la création de la diligence ou
  depuis sa fiche, à la place d'une personne. Tout membre interne actif du comité peut valider ou
  retourner la diligence, sauf son responsable principal. Tous sont notifiés à la soumission, et la
  diligence apparaît dans leur « Mes actions ». Le journal indique qui a validé.
- **Règles de cohérence** :
  - un comité ne compte jamais d'externe ;
  - une équipe qui en compte un ne peut pas devenir comité ;
  - un membre de comité ou un animateur ne peut pas être converti en externe ;
  - un comité qui valide des diligences en cours ne peut être ni désactivé ni changé en équipe ;
  - un comité sans membre habilité, hors responsable, est refusé comme validateur et bloque la soumission.

## Preuves de test

| Test | Date | Résultat |
|---|---|---|
| T01 — Dépôt documentaire | 06/11/2026 | PDF de 300 Ko et de 2,5 Mo déposés ; téléchargement vérifié octet pour octet (2 621 440 o déposés = 2 621 440 o récupérés), nom et type conservés ; fichier de 30 Mo et fichier `.exe` refusés avec un message explicite avant envoi. À rejouer en production. |
| T07 — Validation d'une diligence | 12/11/2026 | Cycle complet joué avec deux comptes. Une utilisatrice ordinaire, responsable principale, a démarré la diligence, saisi 60 % puis 100 % d'avancement, déposé un justificatif de 1,8 Mo et soumis à validation — sans aucun droit de chef de projet. La soumission à 60 % a été refusée avec la liste des éléments manquants. Le validateur a été notifié, a retourné la diligence avec un motif obligatoire, puis l'a validée après resoumission. La responsable n'a jamais eu accès aux actions de validation. Historique complet par acteur. |
| T05 — Affectation multiple (partiel) | 12/11/2026 | Contribution du responsable créée automatiquement à 100 % ; pondération cumulée contrôlée à l'ajout ; avancement consolidé recalculé à chaque saisie. Équipes et comités au lot 5. |
| Report d'échéance | 12/11/2026 | Demande motivée enregistrée « En attente », approbation du chef de projet, échéance passée du 16/11 au 04/12/2026 et décision tracée. |
| Recette lot 2 — T07 rejoué | 16/12/2026 | Base locale, cinq comptes (chef de projet, responsable, contributeur, validatrice, membre sans rôle). Cycle complet conforme : refus de soumission à 60 %, validateur désigné et notifié, justificatif de 1,8 Mo déposé, retour « À corriger » motivé, resoumission, validation ; journal complet par acteur. Le membre sans rôle ne voit aucune action et sa requête rejouée à la main est refusée par le serveur. Anomalies A6 à A9 relevées. |
| Recette lot 2 — reprise des statuts | 16/12/2026 | Base dans l'état d'avant le lot 2, cinq diligences historiques : migration et initialisation de production appliquées. Non démarrée → À faire, En attente → Bloquée, Réalisée → Validée ; anciens statuts désactivés et non supprimés ; un seul statut par défaut. Contributions reprises (A9), deuxième passage sans effet. |
| Non-régression lot 2 | 16/12/2026 | Après corrections : pas de champ Statut au formulaire général, validateur = responsable refusé, part du responsable ramenée à 60 % puis contributeur à 40 % (50 % refusé), soumission refusée tant que le contributeur n'a pas fini, avancement figé pendant la validation (requête rejouée refusée côté serveur), retrait de contribution impossible après validation, diligence suspendue échue hors du compte des retards. |
| Recette lot 3 — comptes externes | 16/12/2026 | Base locale. Organisme créé ; conversion d'un compte en externe refusée sans organisme ni date, puis avec une date passée, acceptée ensuite ; conversion d'un chef de projet refusée (« responsable ou chef de 1 projet »). Invitation comme chef de projet refusée, comme membre acceptée et notifiée. L'externe n'a que « Mes actions » et « Notifications » au menu, 2 onglets projet, sa seule diligence ; 11 pages internes et 3 onglets projet le renvoient vers « Mes actions » avec un refus journalisé ; fiche d'une autre diligence en 404, export en 403. Cycle complet sur sa diligence (démarrage, 100 %, justificatif, soumission), validée par une validatrice interne. Documents : il voit et télécharge sa pièce (200), ni la note interne ni le justificatif d'une autre diligence (403). Action interne rejouée à la main refusée. Accès échu : session ouverte coupée, connexion refusée avec message, dernier jour inclus accepté. Organisme désactivé : 5 sessions fermées, connexion refusée. Retrait de l'équipe : fiche en 404, pièce en 403. Aucune fiche de temps créée pour l'externe. |
| Recette lot 5 — ordonnancement (SF-05, A4) | 16/12/2026 | Base locale. Reprise : « Élaboration, Phase 1, Phase 2, phase 3 bis, Phase 10 » renumérotées 10 à 50 dans l'ordre naturel, tâches « 1, 2, 11 » idem ; deuxième passage sans effet. Une phase créée se place en fin de liste (n° 6). Les boutons ↑/↓ déplacent d'un rang ; ↑ est inactif sur la première ligne et ↓ sur la dernière. Glisser « Phase 10 » avant « Phase 2 » réordonne le niveau. Une tâche lâchée sur une phase est refusée, sans aucun changement. Chaque déplacement est journalisé avec l'ordre avant et après. Numérotation affichée au planning, au Gantt et à l'export. |
| Recette lot 5 — équipes et comités (SF-04) | 16/12/2026 | Base locale. Comité avec un externe refusé ; équipe comptant un externe changée en comité refusée ; animateur externe refusé. Équipe « Cellule SI » (2 internes, 1 externe) ajoutée au projet : 1 personne ajoutée, l'externe invité ; deuxième ajout sans effet. Diligence créée avec un comité valideur puis confiée à l'équipe à parts égales : 33,33 / 33,33 / 33,34 %, journalisé ; deuxième envoi refusé. En mode « reste » avec un responsable à 100 %, ajout à 0 % avec un message explicite. Après soumission, les deux membres habilités sont notifiés et voient la diligence dans « Mes actions ». La responsable, membre du comité, n'a pas l'action « Valider ». Un autre membre valide, et c'est son nom qui figure au journal. Désactivation du comité refusée tant que la validation est en cours. Conversion d'un membre de comité en externe refusée. |
| Recette lot 4 — moteur de notification (SF-03) | 16/12/2026 | Base locale, faux serveur SMTP et faux point Workflows. Moteur démarré avec le serveur (développement et build de production) ; un courriel créé sans aucune action utilisateur est parti en 50 secondes. Lien Teams en HTTP refusé ; canal valide testé avec succès ; canal en panne testé avec le message d'erreur « Teams a répondu 500 ». Courriel de test reçu. Un cycle a produit 10 alertes : diligence en retard de 16 jours avec escalade au N+1 et au chef de projet, puis à la direction ; validation en attente depuis 11 jours avec relance des membres du comité, hors responsable, puis escalade au chef de projet. Résultat : 10 courriels et une seule publication par alerte et par canal. Le canal en panne a été retenté à 5 et 30 minutes puis 2 heures, et est passé « en échec » à la 4e tentative ; après réparation du lien, la relance depuis le journal est partie. Une famille coupée bloque le courriel d'une alerte, pas celui d'une critique. Récapitulatif prévu le lendemain à 07 h 30, heure de Dakar : un seul courriel de 2 informations, la notification déjà lue étant écartée et marquée « ignorée ». |
| Recette lot 6a — livrables (SF-07) | 16/12/2026 | Base locale. Aucun champ Statut au formulaire ; validateur égal au responsable refusé. La responsable, simple membre, soumet sans document : refus explicite. Elle dépose v1 (le livrable passe « En cours ») puis v2, chaînée à v1. La diligence liée affiche le livrable attendu et refuse la soumission tant qu'il n'est pas validé. Après soumission, le validateur est notifié ; la responsable n'a plus d'action. Champs verrouillés, suppression masquée, document absent des versions proposées dans l'onglet Documents. Formulaire falsifié (autre document, autre validateur) refusé par le serveur. Un membre non validateur ne voit aucune action. Retour « À corriger » motivé, notifié ; v3 déposée puis nouvelle soumission et validation, la validatrice étant enregistrée. Blocage de la diligence levé et son responsable prévenu. Réouverture motivée par le chef de projet, qui efface la validation. Comité valideur : la responsable, membre du comité, n'a pas l'action « Valider » ; un autre membre l'a. Analyse : alerte de retard (responsable et chef de projet), relance des membres du comité à 11 jours et escalade au chef de projet. Journal complet par acteur. |
| Recette lot 6b — audit (SF-13) | 16/12/2026 | Base locale. Un chef de projet ouvre la fiche, deux onglets en navigation interne et une diligence, puis revient sur deux pages : 4 consultations, sans doublon. Deux téléchargements successifs donnent 1 ligne (projet, fichier, version). Export du portefeuille : 1 ligne « 1 ligne(s) » ; jeu inconnu en 404 non tracé. Export du journal par un chef de projet : 403, refus journalisé ; export par un externe : 403, refus journalisé. Journal administrateur : consultations masquées par défaut, visibles avec la case ; filtre « Projet » puis clic sur l'objet : historique complet du projet (7 lignes) ; export CSV identique (7 lignes, date, heure et IP), tracé avec ses filtres. En base : modification, changement d'auteur, suppression d'une ligne récente et vidage refusés ; anonymisation de l'auteur acceptée ; ligne de 11 ans supprimable. Purge au premier cycle du moteur : la ligne de 11 ans est supprimée, celle de 9 ans conservée, la purge est tracée. |
| Recette lot 6c — PTBA (SF-09) | 16/12/2026 | Base locale. Exercice 2026 et deux activités créés : A1, prévu 6 M, avec 500 000 engagés et 200 000 payés hors projets ; A2, prévu 1 M. Projet à 5 M de budget révisé, 1 M engagé et 2 M réalisés. Le chef de projet, sans droit PTBA, rattache son projet à A1 pour 60 % depuis l'onglet Budget. A2 à 50 % est refusé (« il reste 40 % »), A2 à 40 % est accepté. A1 consolidé : 1,1 M engagé, 1,4 M consommé, solde 3,5 M, 3 M de budget imputé ; l'écart au prévu est signalé. Depuis la fiche activité, 70 % est refusé et 50 % accepté. Une simple membre ne voit aucune action, et sa requête rejouée est refusée par le serveur sans effet. Une modification de l'activité par l'administrateur apparaît enfin dans l'historique, avant et après. L'avancement d'une tâche porté à 100 % fait passer le projet à 5,56 %, et les deux activités aussi. Un exercice clos masque tout formulaire. L'export du PTBA consolidé est conforme ; A2 y apparaît en dépassement (solde −200 000). |
| Recette lot 6d — recherche (SF-12) | 16/12/2026 | Base locale, avec un projet confidentiel hors du périmètre du chef de projet. Recherche lancée depuis la barre du menu : « reunion » trouve la réunion et la décision « Réunion… », surlignées. « pilotage budget » ne trouve que la réunion qui contient les deux mots ; « PRESTATAIRE retard » trouve le risque. « rapport » donne 3 résultats, dont la dernière version du document seulement, avec un bouton Télécharger. « modernisation » trouve l'activité PTBA. Le projet confidentiel et sa réunion restent invisibles pour le chef de projet et visibles pour l'administrateur. Une requête piégée en SQL ne renvoie aucun résultat, sans erreur ; « a » et « %_ » sont refusés (2 caractères au minimum). Pour l'externe : sa diligence et son document seulement ; ni la diligence interne, ni les réunions, ni les risques, même avec le type forcé dans l'adresse ; le lien projet mène à l'onglet Diligences. |
| Recette lot 6e — tableaux de bord (SF-08) | 16/12/2026 | Base locale. Une seconde direction est créée, avec un projet confidentiel portant une diligence en retard de 20 jours et 7 h de temps saisi. Chef de projet : 8 diligences ouvertes, 1 en retard (16 j, escaladée à la direction), 1 validation escaladée (11 j d'attente) ; livrables : 1 attendu en retard (6 j), 1 à valider ; liste des retards dans l'ordre de gravité. Rien du projet confidentiel, pas de filtre de direction, 3 h de temps seulement (ni les 7 h confidentielles, ni le hors-projet d'un autre). Direction forcée dans l'adresse : export vide, page inchangée. Administrateur : 2 escalades direction, 4 retards, 12 h dont 2 h hors projet. Filtre DSI : seul le projet confidentiel reste, à l'écran comme dans l'export. Les deux exports sont conformes aux chiffres affichés. |
| Recette lot 6f — incidents et temps (SF-10, SF-11) | 16/12/2026 | Base locale. Une responsable sans droit de modification déclare un incident critique lié à un risque : pas de choix du responsable, date future refusée, chef de projet notifié « Incident critique », risque passé à « Avéré ». Le chef affecte un responsable de traitement, qui est notifié, et rattache une diligence corrective (badge visible sur sa fiche). Le responsable de traitement ne voit que les champs d'analyse, prend en charge, ne peut pas résoudre sans solution, puis résout ; la déclarante est notifiée. Clôture forgée par le responsable de traitement : refusée, tracée, statut inchangé. Le chef clôt ; réouverture sans motif refusée, avec motif acceptée et notifiée. Recherche, export et tableau de bord conformes. Compte externe renvoyé hors de l'onglet. Temps : seuls « Hors projet » et les projets de la personne sont proposés ; 3 h saisies ; saisie forgée sur le projet confidentiel refusée, tracée, rien d'enregistré. Soumission, rejet sans motif refusé, rejet avec motif notifié à la personne avec le motif, nouvelle soumission, validation notifiée, ligne présente dans l'export des temps. |
| Recette lot 6g — administration, formation, IA (SF-14) | 16/12/2026 | Base locale, avec un compte dormant (dernière connexion il y a 150 jours). Matrice : affichage et export conformes à la matrice du code ; ouverte à la Direction Générale, refusée à un utilisateur (export : 403, refus tracé). Revue des accès : le compte dormant est listé ; validation sans case cochée refusée ; désactivation avec motif tracée « Désactivé — Revue T4 2026 » ; export de 6 lignes. Santé : base, SMTP non configuré (À surveiller), moteur d'alertes, sécurité. Charte : texte trop court refusé ; version 1 publiée ; administrateur, utilisatrice et partenaire renvoyés vers la charte depuis n'importe quelle page jusqu'à l'acceptation, puis ramenés à leur accueil ; suivi « 4 comptes actifs sur 9 » ; version 2 publiée, nouvelle acceptation exigée. Aide : guides recommandés selon les rôles (chef de projet, valideur, direction, administrateur) ; « ? » sur les incidents ouvre la section Risques et incidents, sur la fiche de temps la section Temps ; guide d'administration en 404 pour un chef de projet ; le partenaire ne voit que son guide (les autres en 404) et les nouveautés qui le concernent. IA : désactivée au départ, ni lien ni accès forcé ; aperçu de REC-L2 sans aucun nom, courriel ni numéro (décision de test « Arbitrage porté par [Chef de projet] avec [Membre de l'équipe] — contact [courriel] / [numéro] ») ; projet marqué confidentiel par son formulaire (tracé) puis exclu de l'aperçu ; après activation, le chef de projet obtient l'aperçu avec « rien n'a été envoyé » ; une utilisatrice sans droit de modification est refusée ; chaque aperçu est tracé sans son contenu. |
| Recette lot 7 — parcours intégré sur build de production | 16/12/2026 | Base neuve, migrations depuis zéro et seed, serveur de production autonome. Parcours par l'interface : premier mot de passe de l'administrateur, charte publiée puis acceptée par les cinq comptes, direction, organisme, quatre comptes (manager, agent et valideur avec N+1, partenaire), projet créé par le manager avec équipe, diligence (démarrage, avancement 100 %, pièce PDF, soumission, notification du valideur, validation, téléchargement de la pièce), incident (déclaration, notification du chef, prise en charge, résolution, clôture), fiche de temps (saisie, soumission, validation N+1, notification), partenaire cantonné à « Mes actions » (portefeuille refusé, export 403), tableau de bord, recherche, export, journal, santé (stockage et moteur d'alertes OK). 45/45, puis 44/44 au second passage. |
| Recette lot 7 — mise à jour depuis la version en service | 16/12/2026 | Base créée avec les migrations et le seed du commit `4db7da5`, peuplée en SQL (diligences Non démarrée, En cours, En attente, Réalisée et Annulée ; livrables Prévu, Livré et Validé ; notification non envoyée ; phases de même rang ; fiche soumise ; risque). Migrations du lot 2 au lot 6g appliquées. Reprise : NON_DEMARREE → À faire, EN_ATTENTE → Bloquée, REALISEE → Validée ; 5 contributions à 100 % ; dates de soumission et de validation des livrables ; notification marquée envoyée ; planning renuméroté. Second seed sans effet. 30 pages côté chef de projet (dont les 16 onglets du projet et une fiche diligence) et 15 pages d'administration sans erreur. |
| Recette lot 7 — sauvegarde et restauration | 16/12/2026 | `pg_dump -Fc` et archive des documents ; nom du projet modifié après la sauvegarde ; `pg_restore --clean --if-exists` sur la base en service : comptes identiques (5 utilisateurs, 1 projet, 1 diligence, 1 document, 51 lignes de journal, 1 incident), nom d'origine rétabli, déclencheurs de protection du journal présents (une suppression est toujours refusée), extension `unaccent` présente ; documents restaurés depuis l'archive ; recherche et téléchargement de la pièce OK après redémarrage. |
| T02 à T04, T06, T08 à T11 | — | À exécuter après les lots correspondants ; correspondance des numéros de test avec le cahier à vérifier pour le lot 3. |

## Points à confirmer (§ 14 du cahier)

Les prérequis ci-dessous conditionnent les lots suivants et ne dépendent pas du développement :
paramètres SMTP (serveur, port, compte d'envoi, adresse d'expédition) et adresse publique de
l'application, liens Workflows des canaux Teams à alimenter (l'inscription Microsoft Graph n'est plus
nécessaire avec l'option A), mode d'accès des partenaires depuis l'extérieur, liste des partenaires pilotes, objectifs RPO/RTO, taille maximale des fichiers.
