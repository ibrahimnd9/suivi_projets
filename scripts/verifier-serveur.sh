#!/usr/bin/env bash
# SYNAP-SUIVI — vérification d'un serveur avant installation ou mise à jour.
# Utilisation, depuis le dossier du projet :  bash scripts/verifier-serveur.sh [.env.production]
# Ne modifie rien. Code de sortie 1 si un point bloquant échoue.

ENV_FILE="${1:-.env.production}"
BLOQUANTS=0
AVERTISSEMENTS=0

ok()   { printf '  OK      %s\n' "$1"; }
ko()   { printf '  BLOQUANT %s\n' "$1"; BLOQUANTS=$((BLOQUANTS + 1)); }
warn() { printf '  ATTENTION %s\n' "$1"; AVERTISSEMENTS=$((AVERTISSEMENTS + 1)); }

valeur() {
  # Dernière valeur d'une variable du fichier, sans guillemets
  grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'
}

joignable() {
  # Accès HTTPS sortant (le proxy éventuel de la machine est utilisé)
  curl -s -o /dev/null --max-time 10 "https://$1/" 2>/dev/null
}

echo "1. Docker"
if command -v docker > /dev/null 2>&1; then
  ok "Docker Engine $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo '(démon injoignable)')"
  docker info > /dev/null 2>&1 || ko "Le démon Docker ne répond pas (droits, service arrêté ?)"
  if docker compose version > /dev/null 2>&1; then
    ok "Greffon $(docker compose version --short 2>/dev/null | sed 's/^/docker compose /')"
  else
    ko "Greffon « docker compose » absent"
  fi
else
  ko "Docker n'est pas installé"
fi

echo "2. Ressources"
CPUS=$(nproc 2>/dev/null || echo 0)
[ "$CPUS" -ge 2 ] && ok "$CPUS processeurs" || warn "$CPUS processeur(s) : 2 au minimum recommandés"
MEM_MO=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 0)
[ "$MEM_MO" -ge 3800 ] && ok "$MEM_MO Mo de mémoire" || warn "$MEM_MO Mo de mémoire : 4 Go recommandés"
DISQUE_GO=$(df -Pk . | awk 'NR==2 {print int($4/1048576)}')
[ "$DISQUE_GO" -ge 20 ] && ok "$DISQUE_GO Go libres" || warn "$DISQUE_GO Go libres : prévoir trois fois le volume de documents attendu"

echo "3. Fichier de configuration ($ENV_FILE)"
if [ ! -f "$ENV_FILE" ]; then
  ko "Fichier absent : cp .env.production.example $ENV_FILE puis le renseigner"
else
  DROITS=$(stat -c %a "$ENV_FILE" 2>/dev/null)
  [ "$DROITS" = "600" ] && ok "Droits 600" || warn "Droits $DROITS : chmod 600 $ENV_FILE"

  PG=$(valeur POSTGRES_PASSWORD)
  if [ -z "$PG" ] || [ "$PG" = "motdepasse-long-et-aleatoire" ]; then
    ko "POSTGRES_PASSWORD vide ou laissé à la valeur d'exemple"
  elif [ ${#PG} -lt 20 ]; then
    warn "POSTGRES_PASSWORD court (${#PG} caractères) : 20 au minimum conseillés"
  else
    ok "POSTGRES_PASSWORD renseigné"
  fi

  ADMIN_PW=$(valeur SEED_ADMIN_PASSWORD)
  if [ -z "$ADMIN_PW" ] || [ "$ADMIN_PW" = "ChangerCeMotDePasse1!" ]; then
    ko "SEED_ADMIN_PASSWORD vide ou laissé à la valeur d'exemple"
  else
    ok "SEED_ADMIN_PASSWORD renseigné (il sera changé à la première connexion)"
  fi

  ADMIN_MAIL=$(valeur SEED_ADMIN_EMAIL)
  case "$ADMIN_MAIL" in
    *@synap-suivi.local|"") warn "SEED_ADMIN_EMAIL à remplacer par une adresse réelle de l'organisation" ;;
    *@*) ok "SEED_ADMIN_EMAIL = $ADMIN_MAIL" ;;
    *) ko "SEED_ADMIN_EMAIL invalide" ;;
  esac

  URL=$(valeur APP_URL)
  case "$URL" in
    *exemple.sn*|"") ko "APP_URL vide ou laissé à la valeur d'exemple (liens des courriels)" ;;
    https://*) ok "APP_URL = $URL" ;;
    http://*) warn "APP_URL en HTTP : réservé à une instance de recette sans proxy HTTPS" ;;
    *) ko "APP_URL doit commencer par https://" ;;
  esac

  INSECURE=$(valeur INSECURE_COOKIES)
  case "$URL" in
    https://*) [ "$INSECURE" = "true" ] && ko "INSECURE_COOKIES=true alors que l'adresse est en HTTPS" ;;
    http://*) [ "$INSECURE" = "true" ] || warn "Adresse en HTTP : INSECURE_COOKIES=true est nécessaire pour se connecter" ;;
  esac

  MAXMO=$(valeur MAX_UPLOAD_MB)
  case "$MAXMO" in
    ''|*[!0-9]*) [ -n "$MAXMO" ] && ko "MAX_UPLOAD_MB doit être un nombre entier" ;;
    *) ok "Taille maximale des documents : $MAXMO Mo (le proxy doit l'accepter)" ;;
  esac

  SMTP=$(valeur SMTP_HOST)
  if [ -z "$SMTP" ]; then
    warn "SMTP_HOST vide : aucune alerte par courriel ne sera envoyée"
  else
    PORT=$(valeur SMTP_PORT); PORT=${PORT:-587}
    if timeout 5 bash -c "exec 3<>/dev/tcp/$SMTP/$PORT" 2>/dev/null; then
      ok "Serveur SMTP $SMTP:$PORT joignable"
    else
      ko "Serveur SMTP $SMTP:$PORT injoignable depuis ce serveur"
    fi
    FROM=$(valeur SMTP_FROM)
    case "$FROM" in *exemple.sn*|"") warn "SMTP_FROM laissé à la valeur d'exemple" ;; esac
  fi

  APP_PORT=$(valeur APP_PORT); APP_PORT=${APP_PORT:-3000}
  if (exec 3<>/dev/tcp/127.0.0.1/"$APP_PORT") 2>/dev/null; then
    if docker ps --format '{{.Names}}' 2>/dev/null | grep -q '^synap-suivi-app'; then
      ok "Port $APP_PORT occupé par SYNAP-SUIVI (mise à jour)"
    else
      ko "Port $APP_PORT déjà utilisé par un autre programme (changer APP_PORT)"
    fi
  else
    ok "Port $APP_PORT libre"
  fi
fi

echo "4. Accès sortants nécessaires à la construction des images"
for hote in registry-1.docker.io cdn.alpinelinux.org registry.npmjs.org fonts.googleapis.com fonts.gstatic.com; do
  if joignable "$hote"; then ok "$hote"; else ko "$hote injoignable (ou fournir un miroir interne)"; fi
done

echo
if [ "$BLOQUANTS" -eq 0 ]; then
  echo "Résultat : prêt ($AVERTISSEMENTS point(s) d'attention)."
  exit 0
fi
echo "Résultat : $BLOQUANTS point(s) bloquant(s), $AVERTISSEMENTS point(s) d'attention."
exit 1
