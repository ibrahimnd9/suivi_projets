# SYNAP-SUIVI — plan de formation

La formation s'appuie sur les guides intégrés à la plateforme (menu « Aide et formation » et bouton
« ? » de chaque écran). Ils restent disponibles après la session. Chaque session alterne
démonstration et exercices sur l'**instance de recette**, jamais sur la production.

## 1. Sessions

| Session | Public | Durée | Guide intégré de référence |
|---|---|---|---|
| S1 — Prise en main | Tous les utilisateurs internes | 1 h 30 | Premiers pas |
| S2 — Réaliser ses diligences et saisir son temps | Agents, contributeurs | 2 h | Réaliser ses diligences et saisir son temps |
| S3 — Piloter un projet | Chefs de projet, responsables | 3 h | Piloter un projet |
| S4 — Valider | Valideurs, N+1, membres des comités | 1 h | Valider |
| S5 — Suivre le portefeuille | Direction Générale, directeurs, managers | 1 h 30 | Suivre le portefeuille |
| S6 — Administrer | Administrateurs fonctionnels | 3 h | Administrer la plateforme, et le guide d'exploitation pour la partie technique |
| S7 — Accueil des partenaires | Partenaires externes (à distance) | 45 min | Guide du partenaire |

Parcours conseillés :
- un agent suit S1 et S2 ;
- un chef de projet suit S1, S2, S3 et S4 ;
- la direction suit S1 et S5 ;
- un administrateur suit toutes les sessions.

## 2. Contenu et exercices

### S1 — Prise en main
- Première connexion, changement de mot de passe, acceptation de la charte.
- Menu, « Mes actions », recherche globale, notifications et préférences de courriel.
- **Exercice** : retrouver une diligence par la recherche, ouvrir sa fiche, couper les courriels
  d'une famille d'alertes.

### S2 — Réaliser ses diligences et saisir son temps
- Cycle d'une diligence : démarrer, mettre à jour sa contribution, déposer une pièce, soumettre,
  reprendre après un retour « À corriger ».
- Demande de report et signalement d'un blocage.
- Fiche de temps : saisie, soumission, correction après rejet.
- Déclaration d'un incident.
- **Exercice** : traiter une diligence de bout en bout jusqu'à la soumission ; saisir et
  soumettre sa semaine.

### S3 — Piloter un projet
- Fiche projet, équipe (y compris l'invitation d'un partenaire externe), planning et Gantt,
  jalons.
- Création et affectation des diligences, choix du valideur (personne ou comité), suivi des
  retards et des escalades.
- Livrables et verrouillage après validation.
- Risques et matrice de criticité ; registre des incidents (affectation, actions correctives,
  clôture).
- Budget, réunions et décisions, rattachement au PTBA.
- **Exercice** : monter un projet de démonstration avec deux diligences et un livrable, traiter
  un incident jusqu'à sa clôture.

### S4 — Valider
- Valider ou retourner une diligence ou un livrable, avec un motif.
- Validation des fiches de temps, réouverture exceptionnelle.
- Relances et escalades en cas d'attente.
- **Exercice** : traiter une file de validations préparée par le formateur.

### S5 — Suivre le portefeuille
- Tableau de bord : santé des projets, circuits, retards et escalades, incidents, temps.
- Filtre par direction, exports Excel.
- PTBA et plan stratégique.
- **Exercice** : identifier les trois projets les plus en difficulté et exporter le tableau.

### S6 — Administrer
- Comptes internes et externes, import, organisation, équipes et comités, référentiels,
  paramètres.
- Notifications et envois : rythme, relances, canaux Teams, suivi des échecs.
- Gouvernance : charte, revue des accès, matrice des droits, journal.
- Santé de la plateforme ; aperçu de l'assistant IA (désactivé).
- Partie technique (avec l'équipe d'exploitation) : sauvegarde et restauration, mise à jour,
  dépannage (guide d'exploitation).
- **Exercice** : créer un compte externe avec date de fin d'accès ; mener une revue des accès ;
  publier une version de charte sur l'instance de recette.

### S7 — Accueil des partenaires
- Périmètre d'accès, première connexion, charte.
- Mettre à jour une diligence confiée, déposer une pièce, la soumettre.

## 3. Organisation

- **Formateurs** : l'administrateur fonctionnel et un chef de projet référent, formés en premier
  (S1 à S6).
- **Données** : sur l'instance de recette, un jeu de projets fictifs.
  `recette/parcours-integre.mjs` crée en quelques minutes un projet complet, avec comptes,
  diligence, incident et temps.
- **Comptes** : un compte de formation par participant sur l'instance de recette, désactivé
  après la session (Revue des accès).
- **Évaluation** : à la fin de chaque session, l'exercice est réalisé seul. Les difficultés
  sont notées pour enrichir les guides intégrés (`src/lib/help/guides.ts`).
- **Après la mise en service** : une permanence d'une heure par semaine pendant le premier mois ;
  la page « Nouveautés » annonce les évolutions.
