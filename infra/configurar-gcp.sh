#!/usr/bin/env bash
# Configuração única do Radar de Shows no projeto Radares (radaresss), o mesmo do Radar de Leilões.
# Até 26/12/2026 o Radar de Shows ficava no codex-51797; ver docs/DECISOES.md.
# Rodar uma vez no Cloud Shell: https://shell.cloud.google.com/?show=terminal&project=radaresss
#   curl -fsSL https://raw.githubusercontent.com/newtonsanches/radar-de-shows/main/infra/configurar-gcp.sh | bash
# Cria:
#  - radar-de-shows-deploy: conta que o GitHub Actions do repositório newtonsanches/radar-de-shows usa para publicar
#    (só o ramo main desse repositório consegue agir como ela; nenhuma chave guardada em lugar nenhum);
#  - radar-de-shows-servidor: conta do servidor, com acesso SÓ ao banco "radar-de-shows"
#    (não lê o banco do Radar de Leilões);
#  - segredo RADAR_VAPID: par de chaves dos avisos no celular (Web Push), gerado aqui e guardado no Secret Manager.
set -euo pipefail
PROJECT=radaresss
REPO=newtonsanches/radar-de-shows
DEPLOY=radar-de-shows-deploy@$PROJECT.iam.gserviceaccount.com
SERVIDOR=radar-de-shows-servidor@$PROJECT.iam.gserviceaccount.com

gcloud config set project "$PROJECT" --quiet
# O servidor e os avisos (Cloud Functions + Cloud Scheduler) só rodam no plano Blaze.
if [ "$(gcloud billing projects describe "$PROJECT" --format='value(billingEnabled)' 2>/dev/null)" != "True" ]; then
  echo "PAROU: o projeto $PROJECT não está no plano Blaze (ou não consegui conferir)."
  echo "Abra https://console.firebase.google.com/project/$PROJECT/usage/details , toque em Modificar plano → Blaze, e rode esta linha de novo."
  exit 1
fi
NUM=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
tenta(){ for i in 1 2 3 4 5 6; do "$@" && return 0; echo "  (aguardando o Google, tentativa $i)"; sleep 15; done; return 1; }

echo "1/6 APIs (funções, agendador dos avisos, cofre de segredos, login do GitHub)..."
gcloud services enable cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com eventarc.googleapis.com \
  cloudscheduler.googleapis.com secretmanager.googleapis.com firestore.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --quiet

echo "2/6 Contas de serviço..."
gcloud iam service-accounts describe "$DEPLOY" >/dev/null 2>&1 || gcloud iam service-accounts create radar-de-shows-deploy --display-name="radar-de-shows-deploy (GitHub Actions)" --quiet
gcloud iam service-accounts describe "$SERVIDOR" >/dev/null 2>&1 || gcloud iam service-accounts create radar-de-shows-servidor --display-name="radar-de-shows-servidor (Cloud Functions do Radar de Shows)" --quiet

echo "3/6 Papéis de publicação (os mesmos do Painel PF)..."
for ROLE in roles/editor roles/firebase.admin roles/iam.serviceAccountUser roles/secretmanager.admin; do
  tenta gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$DEPLOY" --role="$ROLE" --condition=None --quiet >/dev/null
done

echo "4/6 Servidor: acesso só ao banco radar-de-shows..."
tenta gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SERVIDOR" --role=roles/datastore.user \
  --condition="expression=resource.name.startsWith(\"projects/$PROJECT/databases/radar-de-shows\"),title=so-banco-radar-de-shows" --quiet >/dev/null

echo "5/6 Chaves dos avisos no celular (VAPID)..."
if ! gcloud secrets describe RADAR_VAPID >/dev/null 2>&1; then
  npx -y web-push@3.6.7 generate-vapid-keys --json | gcloud secrets create RADAR_VAPID --replication-policy=automatic --data-file=- --quiet
fi
tenta gcloud secrets add-iam-policy-binding RADAR_VAPID --member="serviceAccount:$SERVIDOR" --role=roles/secretmanager.secretAccessor --quiet >/dev/null

echo "6/6 Federação com o GitHub (só $REPO, ramo main)..."
gcloud iam workload-identity-pools describe github --location=global >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools create github --location=global --display-name="GitHub" --quiet
gcloud iam workload-identity-pools providers describe radar-de-shows --location=global --workload-identity-pool=github >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools providers create-oidc radar-de-shows --location=global --workload-identity-pool=github \
    --display-name="GitHub radar-de-shows" --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
    --attribute-condition="assertion.repository=='$REPO' && assertion.ref=='refs/heads/main'" --quiet
tenta gcloud iam service-accounts add-iam-policy-binding "$DEPLOY" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUM/locations/global/workloadIdentityPools/github/attribute.repository/$REPO" --quiet >/dev/null

echo
echo "PRONTO. Valor do provedor (o publicar.yml já usa este por padrão; só crie a variável WIF_PROVEDOR se for diferente):"
echo "projects/$NUM/locations/global/workloadIdentityPools/github/providers/radar-de-shows"
