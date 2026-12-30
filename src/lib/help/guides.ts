/**
 * Guides d'utilisation intégrés (SF-14, formation). Le contenu suit les règles appliquées par la
 * plateforme : le mettre à jour en même temps que la fonctionnalité qu'il décrit.
 */

export type GuideAudience = "interne" | "externe";

export type GuideSection = { id: string; title: string; steps: string[]; tip?: string };

export type Guide = {
  slug: string;
  title: string;
  summary: string;
  audience: GuideAudience;
  /** Profils ou rôles pour lesquels le guide est recommandé */
  for: ("tous" | "agent" | "chef" | "valideur" | "direction" | "admin")[];
  sections: GuideSection[];
};

export const GUIDES: Guide[] = [
  {
    slug: "premiers-pas",
    title: "Premiers pas",
    summary: "Se connecter, s’orienter, trouver une information et régler ses notifications.",
    audience: "interne",
    for: ["tous"],
    sections: [
      {
        id: "connexion",
        title: "Se connecter",
        steps: [
          "Connectez-vous avec votre adresse professionnelle et le mot de passe provisoire transmis par l’administrateur.",
          "À la première connexion, choisissez un mot de passe personnel : la plateforme ne s’ouvre pas avant.",
          "Lisez puis acceptez la charte d’utilisation. Elle vous est présentée à nouveau à chaque nouvelle version.",
          "Après plusieurs échecs, le compte est verrouillé quelques minutes : attendez ou contactez l’administrateur.",
        ],
      },
      {
        id: "orientation",
        title: "S’orienter",
        steps: [
          "« Accueil » résume vos échéances ; « Mes actions » liste tout ce qui attend une action de votre part.",
          "« Portefeuille » donne accès aux projets que vous pouvez voir. Chaque projet est organisé en onglets : Synthèse, Planification, Diligences, Risques, Incidents, Budget, Livrables, Réunions, Documents, Équipe…",
          "Le bouton « ? » en bas à droite de chaque écran ouvre l’aide correspondante.",
        ],
      },
      {
        id: "recherche",
        title: "Rechercher",
        steps: [
          "La barre « Rechercher… » du menu interroge projets, diligences, livrables, documents, risques, incidents, réunions, décisions et activités du PTBA.",
          "Les accents et les majuscules sont ignorés. Seuls les éléments que vous avez le droit de voir apparaissent.",
        ],
      },
      {
        id: "notifications",
        title: "Notifications",
        steps: [
          "La cloche du menu indique les notifications non lues : échéances, retards, validations attendues, décisions sur vos fiches de temps…",
          "Dans « Mon compte », choisissez les familles d’alertes pour lesquelles vous ne voulez pas de courriel. Les alertes critiques sont toujours envoyées.",
        ],
      },
    ],
  },
  {
    slug: "agent",
    title: "Réaliser ses diligences et saisir son temps",
    summary: "Mettre à jour une diligence, la soumettre à validation, déposer un livrable, saisir et soumettre sa fiche de temps.",
    audience: "interne",
    for: ["agent"],
    sections: [
      {
        id: "diligences",
        title: "Traiter une diligence",
        steps: [
          "Ouvrez la diligence depuis « Mes actions » ou l’onglet Diligences du projet.",
          "« Démarrer » la fait passer à En cours. Renseignez l’avancement et ajoutez les pièces justificatives.",
          "En cas d’obstacle, « Signaler un blocage » avec un motif : le chef de projet est prévenu.",
          "Quand le travail est fait, « Soumettre à validation ». La diligence est alors verrouillée jusqu’à la décision du valideur.",
          "Si elle revient « À corriger », lisez le motif puis « Reprendre les corrections ».",
        ],
        tip: "Une échéance intenable ? Demandez un report depuis la fiche, avec un motif : le chef de projet accepte ou refuse.",
      },
      {
        id: "livrables",
        title: "Déposer un livrable",
        steps: [
          "Dans l’onglet Livrables, déposez le document puis soumettez-le à validation.",
          "Un livrable validé est verrouillé : seule une réouverture motivée par le chef de projet permet de le remplacer.",
        ],
      },
      {
        id: "temps",
        title: "Saisir sa fiche de temps",
        steps: [
          "« Ma fiche de temps » : choisissez la semaine, puis ajoutez vos heures par jour, sur un projet dont vous êtes membre ou « Hors projet ».",
          "En fin de semaine, « Soumettre la semaine » : votre N+1 reçoit la fiche.",
          "Une fiche rejetée vous est notifiée avec le motif : corrigez puis soumettez à nouveau.",
        ],
      },
      {
        id: "incidents",
        title: "Déclarer un incident",
        steps: [
          "Dans l’onglet Incidents du projet, « Déclarer » : date de survenue, gravité, description, impact et mesures déjà prises.",
          "Les responsables du projet sont prévenus ; un incident critique leur parvient en alerte critique.",
        ],
      },
    ],
  },
  {
    slug: "chef-de-projet",
    title: "Piloter un projet",
    summary: "Équipe, planning, diligences, livrables, risques, incidents, budget, réunions et rapport.",
    audience: "interne",
    for: ["chef"],
    sections: [
      {
        id: "projet",
        title: "Mettre en place le projet",
        steps: [
          "Renseignez l’onglet Informations : direction porteuse, dates, budget, rattachement au plan stratégique et au PTBA.",
          "Composez l’équipe (onglet Équipe) : chef de projet, responsables, membres, observateurs. Un partenaire externe peut être invité comme membre ou observateur.",
          "Construisez le planning (onglet Planification) : phases, activités, dépendances, jalons. Le Gantt se met à jour automatiquement.",
        ],
      },
      {
        id: "diligences",
        title: "Confier et suivre les diligences",
        steps: [
          "Créez une diligence avec un responsable, une échéance et un valideur (une personne ou un comité).",
          "Suivez l’avancement dans l’onglet Diligences ; les retards sont signalés, puis escaladés au N+1 et à la direction.",
          "Vous seul pouvez suspendre, annuler, clôturer ou rouvrir une diligence, toujours avec un motif.",
          "Traitez les demandes de report depuis la fiche de la diligence.",
        ],
      },
      {
        id: "risques",
        title: "Risques et incidents",
        steps: [
          "Onglet Risques : probabilité et impact donnent la criticité, visible dans la matrice.",
          "Onglet Incidents : affectez un responsable de traitement, rattachez les diligences correctives, clôturez une fois la résolution vérifiée. Une réouverture exige un motif.",
        ],
      },
      {
        id: "budget",
        title: "Budget",
        steps: [
          "Onglet Budget : lignes prévues, engagées et consommées. L’alerte de dépassement suit le seuil fixé par l’administrateur.",
          "Les montants alimentent le PTBA au prorata des activités auxquelles le projet est rattaché.",
        ],
      },
      {
        id: "reunions",
        title: "Réunions et décisions",
        steps: [
          "Onglet Réunions : ordre du jour, participants, compte rendu, puis les décisions prises, chacune avec son statut.",
        ],
      },
    ],
  },
  {
    slug: "valideur",
    title: "Valider",
    summary: "Valider ou retourner une diligence ou un livrable, valider les fiches de temps de son équipe.",
    audience: "interne",
    for: ["valideur", "chef"],
    sections: [
      {
        id: "diligences",
        title: "Diligences et livrables",
        steps: [
          "Les éléments à valider apparaissent dans « Mes actions » et vous sont notifiés.",
          "« Valider » ou « Retourner à corriger » avec un motif, qui est transmis au responsable.",
          "Sans réponse dans le délai fixé, vous êtes relancé, puis la validation est escaladée.",
        ],
      },
      {
        id: "temps",
        title: "Fiches de temps",
        steps: [
          "« Validation des temps » liste les fiches soumises par vos collaborateurs directs.",
          "Validez, ou rejetez avec un motif : la personne est notifiée et peut corriger.",
          "Une fiche validée peut être rouverte exceptionnellement pour correction.",
        ],
      },
    ],
  },
  {
    slug: "direction",
    title: "Suivre le portefeuille",
    summary: "Tableau de bord, retards et escalades, PTBA, plan stratégique et exports.",
    audience: "interne",
    for: ["direction"],
    sections: [
      {
        id: "tableau-de-bord",
        title: "Tableau de bord",
        steps: [
          "Santé des projets, circuits des diligences et des livrables, retards et escalades, incidents ouverts, temps consacré.",
          "Filtrez par direction ; chaque ligne mène à la fiche concernée. L’export reprend le filtre en cours.",
        ],
      },
      {
        id: "ptba",
        title: "PTBA et stratégie",
        steps: [
          "Chaque exercice PTBA a sa structure : axe → objectif → résultat attendu → IOV → activité. Les codes (1, 1.2, 1.2.3, 1.2.3-IOV1, 1.2.3.4) sont attribués automatiquement selon la position.",
          "L’onglet « Assistant de construction » guide la saisie en 9 étapes ; « Arborescence » permet d’ajouter, réordonner, désactiver ou supprimer un élément.",
          "Une activité est obligatoirement rattachée à un résultat attendu, avec une direction pilote, un responsable principal et une période incluse dans l’exercice ; les trimestres en sont déduits.",
          "Une fois l’exercice soumis au CA, les codes sont figés. « Dupliquer la structure » prépare l’exercice suivant à partir de l’exercice en cours.",
          "Sur la fiche d’une activité : rôles datés (principal, secondaire, superviseur, validateur, participants) avec historique des remplacements ; livrables avec preuve (fichier ou lien) soumise puis validée par un tiers ; préalables catégorisés, dont les bloquants non levés signalent un risque ; budget par nature, avec ventilation trimestrielle facultative et source des montants.",
          "Le responsable principal ou secondaire d’une activité gère ses livrables et préalables même sans droit « Gérer le PTBA ». Quand un compte est désactivé, ses engagements PTBA restent et se réaffectent depuis le bandeau du tableau (« Réaffecter »).",
          "Le PTBA suit son circuit : préparation, validation DGA, validation DG, soumission au CA, exécution, clôture. Chaque activité consolide ses dépenses directes et la part des projets qui lui sont rattachés.",
        ],
      },
      {
        id: "exports",
        title: "Rapports et exports",
        steps: ["« Rapports & exports » fournit les jeux de données au format Excel, toujours limités à ce que vous pouvez voir. Chaque export est tracé."],
      },
    ],
  },
  {
    slug: "administrateur",
    title: "Administrer la plateforme",
    summary: "Comptes, organisation, référentiels, notifications, gouvernance des accès et supervision.",
    audience: "interne",
    for: ["admin"],
    sections: [
      {
        id: "comptes",
        title: "Comptes",
        steps: [
          "« Utilisateurs » : créez les comptes, définissez le profil, la direction et le N+1. Un mot de passe provisoire est généré.",
          "Un compte externe exige un organisme partenaire et une date de fin d’accès.",
          "« Import de données » crée des comptes en masse depuis un fichier.",
        ],
      },
      {
        id: "gouvernance",
        title: "Gouvernance des accès",
        steps: [
          "« Revue des accès » : à mener chaque trimestre. Désactivez les comptes dormants et les accès externes échus, avec un motif repris dans le journal.",
          "« Matrice des droits » : ce que chaque profil peut faire. Elle est en lecture seule.",
          "« Charte d’utilisation » : publiez une nouvelle version quand les règles changent ; chacun devra l’accepter.",
          "« Journal » : toutes les actions, consultations et refus d’accès, conservés dix ans.",
        ],
      },
      {
        id: "parametrage",
        title: "Paramétrage",
        steps: [
          "« Directions & pôles », « Organismes partenaires », « Équipes et comités », « Référentiels » et « Rubriques » alimentent les listes de choix.",
          "« Paramètres » : pondération de la santé des projets et seuils d’alerte.",
          "« Notifications et envois » : rythme des analyses, relances, escalades, canaux Teams, suivi des envois.",
        ],
      },
      {
        id: "supervision",
        title: "Santé de la plateforme",
        steps: [
          "Vérifiez régulièrement « Santé de la plateforme » : stockage, courriel, moteur d’alertes, échecs d’envoi, refus d’accès.",
          "Un indicateur orange ou rouge précise l’action à mener.",
        ],
      },
    ],
  },
  {
    slug: "partenaire",
    title: "Guide du partenaire",
    summary: "Ce que vous pouvez faire en tant que partenaire externe.",
    audience: "externe",
    for: ["tous"],
    sections: [
      {
        id: "acces",
        title: "Votre accès",
        steps: [
          "Vous voyez uniquement les diligences et documents qui vous sont confiés, dans les projets où vous êtes invité.",
          "Votre accès prend fin à la date fixée par l’administrateur.",
          "À la première connexion, choisissez votre mot de passe puis acceptez la charte d’utilisation.",
        ],
      },
      {
        id: "diligences",
        title: "Vos diligences",
        steps: [
          "« Mes actions » liste ce qui vous est confié et les échéances.",
          "Ouvrez une diligence pour la mettre à jour, déposer vos pièces et la soumettre à validation.",
          "Si elle vous revient « À corriger », le motif est indiqué sur la fiche.",
        ],
      },
    ],
  },
];

/** Aide contextuelle : l'écran courant ouvre la section de guide correspondante. */
export const CONTEXT_HELP: { pattern: RegExp; href: string }[] = [
  { pattern: /^\/projets\/[^/]+\/diligences/, href: "/aide/agent#diligences" },
  { pattern: /^\/projets\/[^/]+\/livrables/, href: "/aide/agent#livrables" },
  { pattern: /^\/projets\/[^/]+\/incidents/, href: "/aide/chef-de-projet#risques" },
  { pattern: /^\/projets\/[^/]+\/risques/, href: "/aide/chef-de-projet#risques" },
  { pattern: /^\/projets\/[^/]+\/budget/, href: "/aide/chef-de-projet#budget" },
  { pattern: /^\/projets\/[^/]+\/reunions/, href: "/aide/chef-de-projet#reunions" },
  { pattern: /^\/projets\/[^/]+\/(equipe|planification|informations|jalons)/, href: "/aide/chef-de-projet#projet" },
  { pattern: /^\/projets/, href: "/aide/chef-de-projet" },
  { pattern: /^\/temps\/validation/, href: "/aide/valideur#temps" },
  { pattern: /^\/temps/, href: "/aide/agent#temps" },
  { pattern: /^\/tableau-de-bord/, href: "/aide/direction#tableau-de-bord" },
  { pattern: /^\/(ptba|strategie)/, href: "/aide/direction#ptba" },
  { pattern: /^\/rapports/, href: "/aide/direction#exports" },
  { pattern: /^\/recherche/, href: "/aide/premiers-pas#recherche" },
  { pattern: /^\/(notifications|compte)/, href: "/aide/premiers-pas#notifications" },
  { pattern: /^\/admin\/(acces|droits|charte|journal)/, href: "/aide/administrateur#gouvernance" },
  { pattern: /^\/admin\/supervision/, href: "/aide/administrateur#supervision" },
  { pattern: /^\/admin\/(utilisateurs|import)/, href: "/aide/administrateur#comptes" },
  { pattern: /^\/admin/, href: "/aide/administrateur#parametrage" },
];

export function contextHelpHref(pathname: string, external: boolean) {
  if (external) return "/aide/partenaire";
  return CONTEXT_HELP.find((c) => c.pattern.test(pathname))?.href ?? "/aide";
}

/** Nouveautés, de la plus récente à la plus ancienne. */
export const RELEASE_NOTES: { date: string; title: string; audience: GuideAudience | "tous"; items: string[] }[] = [
  {
    date: "2026-12-30",
    title: "PTBA : rôles, livrables, préalables et budget des activités",
    audience: "interne",
    items: [
      "Rôles sur chaque activité (responsable principal et secondaire, superviseur, validateur, participants), datés, avec l’historique des remplacements.",
      "Livrables : preuve à déposer (fichier ou lien), soumission puis validation ou demande de correction par le validateur désigné.",
      "Préalables catégorisés (décision, budget, ressource humaine…) ; un préalable bloquant non levé signale un risque.",
      "Budget prévu par nature administrable, ventilation trimestrielle facultative, source et date des montants ; taux « non calculable » quand rien n’est prévu.",
      "Les livrables et préalables du PTBA 2026 sont repris en fiches ; les engagements d’un compte désactivé se réaffectent sans perte d’historique.",
    ],
  },
  {
    date: "2026-12-30",
    title: "PTBA : structure hiérarchique et assistant de construction",
    audience: "interne",
    items: [
      "Chaque exercice PTBA porte sa propre structure : axes, objectifs, résultats attendus, indicateurs (IOV) et activités, codifiés automatiquement.",
      "Nouvel assistant de construction en 9 étapes et vue arborescente de l’exercice.",
      "Une activité doit désormais être rattachée à un résultat attendu ; ses trimestres sont déduits de ses dates.",
      "Les activités existantes ont été reprises : celles qui n’avaient pas de résultat attendu sont regroupées sous « À classer », à reclasser.",
      "Duplication d’un exercice pour préparer le suivant.",
    ],
  },
  {
    date: "2026-12-16",
    title: "Gouvernance, aide en ligne",
    audience: "tous",
    items: [
      "Charte d’utilisation à accepter, à chaque nouvelle version.",
      "Aide intégrée : guides par profil et bouton « ? » sur chaque écran.",
    ],
  },
  {
    date: "2026-12-16",
    title: "Registre des incidents, fiches de temps",
    audience: "interne",
    items: [
      "Nouvel onglet Incidents dans chaque projet : déclaration, traitement, résolution, actions correctives.",
      "Vous êtes notifié de la validation ou du rejet de votre fiche de temps, avec le motif.",
    ],
  },
  {
    date: "2026-12-16",
    title: "Tableau de bord, recherche, PTBA",
    audience: "interne",
    items: [
      "Tableau de bord des circuits de validation, des retards et des escalades, avec filtre par direction et exports.",
      "Recherche globale depuis le menu, dans le respect de vos droits.",
      "PTBA : rattachement des projets aux activités et consolidation budgétaire.",
    ],
  },
  {
    date: "2026-12-16",
    title: "Livrables",
    audience: "tous",
    items: ["Circuit de validation des livrables ; un livrable validé est verrouillé jusqu’à une réouverture motivée."],
  },
];
