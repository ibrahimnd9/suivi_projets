# Mise à jour v2.1 — suivi des corrections

Référence : *Cahier des charges — Corrections, évolutions fonctionnelles et techniques SYNAP-SUIVI v2.1*,
consolidation du 12 novembre 2026, et sa *Matrice de suivi des exigences et de recette*.
Ce tableau est le relevé des anomalies, des causes racines et des preuves de test demandé au § 13.

## Avancement par lot

| Lot | Contenu | Exigences | État |
|---|---|---|---|
| 1 | Téléversement, stockage, contrôles, rattachements documentaires | SF-01 | Développé, **à déployer** |
| 2 | Mise à jour autonome des diligences, contributions, validation | SF-06 bis, SF-06, SF-04 (socle) | Développé, **à recetter** |
| 3 | Comptes externes, organismes, cloisonnement | SF-02 | À faire |
| 4 | Moteur de notification serveur, courriel, Teams | SF-03 | À faire |
| 5 | Équipes et comités, ordonnancement hiérarchique | SF-04, SF-05 | À faire |
| 6 | Livrables, tableaux de bord, PTBA, recherche, audit, administration | SF-07 à SF-14 | À faire |
| 7 | Recette intégrée, documentation, formation, mise en service | — | À faire |

## État par exigence

| Exigence | Priorité | État | Reste à faire |
|---|---|---|---|
| SF-01 Téléversement et gestion documentaire | P0 | Corrigé | Recette sur le serveur après reconstruction |
| SF-02 Utilisateurs externes et partenaires | P0 | À construire | Lot 3 |
| SF-03 Notifications, alertes et escalades | P0 | Partiel | Moteur serveur, courriel, Teams, journal d'envoi (lot 4) |
| SF-04 Affectations multiples, équipes et comités | P0 | Partiel | Contributions pondérées livrées ; référentiel d'équipes et de comités au lot 5 |
| SF-05 Ordonnancement hiérarchique | P0 | À corriger | Lot 5 |
| SF-06 / 06 bis Diligences, statuts, validation | P0 | Corrigé | Blocage des livrables requis à la soumission, lié au lot 6 |
| SF-07 Livrables et validation documentaire | P1 | Partiel | Lot 6 |
| SF-08 Tableaux de bord et reporting | P1 | Partiel | Lot 6 |
| SF-09 PTBA et articulation budgétaire | P1 | Partiel | Liaison PTBA ↔ projets (lot 6) |
| SF-10 Risques, difficultés, décisions, incidents | P1 | En place | Registre des incidents, vérification en recette |
| SF-11 Feuilles de temps | P1 | En place | Vérification en recette |
| SF-12 Recherche globale | P2 | Partiel | Lot 6 |
| SF-13 Audit, historique et traçabilité | P1 | Partiel | Traçage des consultations, rétention 10 ans (lot 6) |
| SF-14 Administration, IA, gouvernance, formation | P1 | Partiel | Découpage en sous-lots (lot 6) |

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

**Correction prévue (lot 5).** Rang attribué automatiquement à la création, tri naturel des nombres
contenus dans les libellés, numérotation hiérarchique et réordonnancement par glisser-déposer.

### A5 — Mise à jour des diligences réservée aux responsables de projet (SF-06 bis)

**Cause racine.** Toutes les écritures sur une diligence passaient par `canEditProject`, qui
n'autorise que l'administrateur, le responsable ou le chef du projet et le manager de la direction
porteuse. Un agent à qui une diligence est confiée ne pouvait rien saisir, d'où le passage
systématique par l'administrateur que le cahier veut supprimer.

**Correction (lot 2).** Les droits sont désormais portés par l'affectation : responsable principal,
contributeur et validateur disposent chacun des actions qui les concernent, contrôlées côté serveur
à chaque appel.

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

## Preuves de test

| Test | Date | Résultat |
|---|---|---|
| T01 — Dépôt documentaire | 06/11/2026 | PDF de 300 Ko et de 2,5 Mo déposés ; téléchargement vérifié octet pour octet (2 621 440 o déposés = 2 621 440 o récupérés), nom et type conservés ; fichier de 30 Mo et fichier `.exe` refusés avec un message explicite avant envoi. À rejouer en production. |
| T07 — Validation d'une diligence | 12/11/2026 | Cycle complet joué avec deux comptes. Une utilisatrice ordinaire, responsable principale, a démarré la diligence, saisi 60 % puis 100 % d'avancement, déposé un justificatif de 1,8 Mo et soumis à validation — sans aucun droit de chef de projet. La soumission à 60 % a été refusée avec la liste des éléments manquants. Le validateur a été notifié, a retourné la diligence avec un motif obligatoire, puis l'a validée après resoumission. La responsable n'a jamais eu accès aux actions de validation. Historique complet par acteur. |
| T05 — Affectation multiple (partiel) | 12/11/2026 | Contribution du responsable créée automatiquement à 100 % ; pondération cumulée contrôlée à l'ajout ; avancement consolidé recalculé à chaque saisie. Équipes et comités au lot 5. |
| Report d'échéance | 12/11/2026 | Demande motivée enregistrée « En attente », approbation du chef de projet, échéance passée du 16/11 au 04/12/2026 et décision tracée. |
| T02, T03, T04, T06, T08 à T11 | — | À exécuter après les lots correspondants. |

## Points à confirmer (§ 14 du cahier)

Les prérequis ci-dessous conditionnent les lots suivants et ne dépendent pas du développement :
paramètres SMTP, inscription d'application Microsoft Graph pour Teams, mode d'accès des partenaires
depuis l'extérieur, liste des partenaires pilotes, objectifs RPO/RTO, taille maximale des fichiers.
