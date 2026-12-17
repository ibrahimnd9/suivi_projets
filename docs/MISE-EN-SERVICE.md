# SYNAP-SUIVI — mise en service

Ce document sert de feuille de route pour la bascule en production de la version 2.1 (lots 1 à 7).
Les étapes techniques renvoient au [guide d'exploitation](EXPLOITATION.md).

## 1. Prérequis à fournir par l'organisation

| Élément | Usage | État |
|---|---|---|
| Serveur et accès administrateur, Docker installé, accès sortants pour la construction (§ 2 du guide) | Hébergement ; `scripts/verifier-serveur.sh` doit répondre « prêt » | À confirmer |
| Nom de domaine et certificat HTTPS, configuration du proxy | Accès sécurisé (§ 5 du guide) | À fournir |
| Paramètres SMTP : serveur, port, compte d'envoi, adresse d'expédition | Courriels d'alerte (SF-03) | À fournir |
| Adresse publique (`APP_URL`) | Liens des courriels et de Teams | À fournir |
| Liens Workflows des canaux Teams | Diffusion Teams (option A) | À fournir si des canaux sont souhaités |
| Mode d'accès des partenaires depuis l'extérieur | Comptes externes (SF-02) | À décider |
| Liste des partenaires pilotes | Ouverture progressive | À fournir |
| Objectifs RPO/RTO et copie des sauvegardes hors serveur | Continuité | À fixer |
| Taille maximale des fichiers | `MAX_UPLOAD_MB` (20 Mo par défaut) | À confirmer |
| Texte de la charte d'utilisation | Publication au démarrage | À rédiger ou valider |
| Choix du service d'IA et des données autorisées | Assistant IA (désactivé d'ici là) | Décision de la direction |

## 2. Calendrier type

| Échéance | Étape | Responsable |
|---|---|---|
| J-15 | Instance de recette installée avec la configuration cible (§ 3 et 4 du guide) | Exploitation |
| J-15 | `recette/parcours-integre.mjs` exécuté sur l'instance de recette : tous les contrôles OK | Exploitation |
| J-14 à J-5 | Recette utilisateurs : PV ci-dessous, une ligne par famille | Référents métier |
| J-10 | Formation des formateurs (S1 à S6) | Administrateur fonctionnel |
| J-5 | Décision de mise en service sur la base du PV signé | Direction |
| J-1 | Annonce aux utilisateurs : date, durée de l'interruption, nouveautés | Direction / administrateur |
| J | Bascule (§ 3) | Exploitation et administrateur |
| J à J+5 | Sessions de formation par profil | Formateurs |
| J+1 à J+30 | Permanence hebdomadaire, suivi de la page Santé, première revue des accès à J+30 | Administrateur |

## 3. Procédure de bascule (jour J)

1. Interrompre l'accès des utilisateurs : message, puis arrêt du proxy ou de `app`.
2. Sauvegarde manuelle de la base et des documents (§ 7.2 du guide), copiée hors du serveur.
3. Mise à jour (§ 6 du guide) :
   ```bash
   docker compose --env-file .env.production up -d --build
   ```
4. Lire le journal de reprise :
   ```bash
   docker compose logs migrate
   ```
   Noter les nombres de diligences reprises, de contributions et d'éléments renumérotés.
5. Contrôles techniques :
   - `GET /api/sante` renvoie `{"statut":"ok"}` ;
   - `docker compose ps` montre `app` en état `healthy` ;
   - Santé de la plateforme est au vert, courriel compris.
6. Configuration fonctionnelle :
   - publier la charte ;
   - vérifier les paramètres d'alerte et les canaux Teams ;
   - mettre le N+1 des agents à jour : la page Revue des accès liste les comptes sans N+1.
7. Contrôles fonctionnels rapides, avec un compte de chaque profil :
   - un projet existant s'ouvre dans tous ses onglets ;
   - une diligence reprise affiche le bon statut et son avancement ;
   - un document existant se télécharge ;
   - la recherche répond ;
   - un courriel de test arrive (« Envoyer un courriel de test » dans Notifications et envois).
8. Rouvrir l'accès et annoncer la disponibilité.

**Retour arrière** : si un contrôle bloquant échoue, restaurer la sauvegarde de l'étape 2
(§ 7.3 du guide) et redéployer la version précédente du code.

## 4. Procès-verbal de recette

| N° | Famille | Exigences | Scénario | Résultat | Observations |
|---|---|---|---|---|---|
| R1 | Documents | SF-01 | Dépôt jusqu'à la taille maximale, formats refusés, téléchargement avec contrôle des droits | ☐ OK ☐ KO | |
| R2 | Comptes externes | SF-02 | Invitation, périmètre limité, fin d'accès, désactivation de l'organisme | ☐ OK ☐ KO | |
| R3 | Notifications | SF-03 | Alerte de retard, courriel reçu, préférences, canal Teams | ☐ OK ☐ KO | |
| R4 | Équipes et comités | SF-04 | Affectation d'une équipe, validation collégiale | ☐ OK ☐ KO | |
| R5 | Planning | SF-05 | Ordonnancement des phases et des activités, Gantt | ☐ OK ☐ KO | |
| R6 | Diligences | SF-06, SF-06 bis | Cycle complet, contributions, report, escalade | ☐ OK ☐ KO | |
| R7 | Livrables | SF-07 | Dépôt, validation, verrouillage, réouverture motivée | ☐ OK ☐ KO | |
| R8 | Tableaux de bord | SF-08 | Indicateurs, filtre direction, exports conformes à l'écran | ☐ OK ☐ KO | |
| R9 | PTBA | SF-09 | Rattachement projet ↔ activité, consolidation budgétaire | ☐ OK ☐ KO | |
| R10 | Risques et incidents | SF-10 | Matrice, déclaration, traitement et clôture d'un incident | ☐ OK ☐ KO | |
| R11 | Temps | SF-11 | Saisie, soumission, rejet motivé, validation N+1 | ☐ OK ☐ KO | |
| R12 | Recherche | SF-12 | Recherche sans accents, respect des droits | ☐ OK ☐ KO | |
| R13 | Traçabilité | SF-13 | Journal, historique d'un objet, export, journal non modifiable | ☐ OK ☐ KO | |
| R14 | Administration | SF-14 | Charte, revue des accès, matrice, santé, aide, assistant IA désactivé | ☐ OK ☐ KO | |
| R15 | Exploitation | — | Sauvegarde, restauration, mise à jour, sonde `/api/sante` | ☐ OK ☐ KO | |

Les numéros de test du cahier (T02 à T04, T06, T08 à T11) restent à rapprocher de ces familles
avec le cahier des charges, qui n'est pas dans le dépôt.

**Décision**

☐ Mise en service autorisée
☐ Mise en service autorisée avec réserves (liste jointe)
☐ Mise en service refusée

| Rôle | Nom | Date | Signature |
|---|---|---|---|
| Direction | | | |
| Référent métier | | | |
| Responsable de l'exploitation | | | |
