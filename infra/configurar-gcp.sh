#!/usr/bin/env bash
# Configuração única do Radar de Shows no projeto Radares (radaresss), o mesmo do Radar de Leilões.
# Até 26/12/2026 o Radar de Shows ficava no codex-51797; ver docs/DECISOES.md.
# Rodar uma vez no Cloud Shell: https://shell.cloud.google.com/?show=terminal&project=radaresss
#   curl -fsSL https://raw.githubusercontent.com/newtonsanches/radar-de-shows/main/infra/configurar-gcp.sh | bash
# Plano grátis (Spark): não pede faturamento e não liga nenhum serviço pago.
# Cria só a conta radar-de-shows-deploy, que o GitHub Actions do repositório newtonsanches/radar-de-shows usa para publicar,
# ler os ídolos e mandar os avisos (só o ramo main desse repositório age como ela; nenhuma chave guardada).
# O banco é o mesmo do Radar de Leilões (coleções "shows_*"). A chave dos avisos é criada na publicação.
set -euo pipefail
PROJECT=radaresss
REPO=newtonsanches/radar-de-shows
DEPLOY=radar-de-shows-deploy@$PROJECT.iam.gserviceaccount.com

gcloud config set project "$PROJECT" --quiet
gcloud firestore databases describe --database='(default)' >/dev/null 2>&1 || { echo "PAROU: não achei o banco do projeto (o Radar de Leilões cria)."; exit 1; }
NUM=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
tenta(){ for i in 1 2 3 4 5 6; do "$@" && return 0; echo "  (aguardando o Google, tentativa $i)"; sleep 15; done; return 1; }

echo "1/3 Serviços grátis..."
tenta gcloud services enable firestore.googleapis.com firebasehosting.googleapis.com firebaserules.googleapis.com identitytoolkit.googleapis.com \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com firebase.googleapis.com --quiet

echo "2/3 Conta de publicação (só Firebase deste projeto)..."
gcloud iam service-accounts describe "$DEPLOY" >/dev/null 2>&1 || gcloud iam service-accounts create radar-de-shows-deploy --display-name="radar-de-shows-deploy (GitHub Actions)" --quiet
for ROLE in roles/firebase.admin roles/serviceusage.serviceUsageConsumer; do
  tenta gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$DEPLOY" --role="$ROLE" --condition=None --quiet >/dev/null
done

echo "3/3 Federação com o GitHub (só $REPO, ramo main)..."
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
