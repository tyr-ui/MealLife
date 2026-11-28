#!/usr/bin/env bash
set -euo pipefail
project=meallife
pool=meallife-actions
provider=github
account=meallife-deploy
account_email="$account@$project.iam.gserviceaccount.com"
repo_id=1474491403
owner_id=298743656
workflow='tyr-ui/MealLife/.github/workflows/ci.yml@refs/heads/main'
condition="assertion.repository_id=='$repo_id' && assertion.repository_owner_id=='$owner_id' && assertion.ref=='refs/heads/main' && assertion.event_name=='push' && assertion.workflow_ref=='$workflow'"
directory=$(cd "$(dirname "$0")" && pwd)

bash "$directory/check-spark.sh"
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
[[ "$number" =~ ^[1-9][0-9]+$ ]]

gcloud services enable --project="$project" iam.googleapis.com iamcredentials.googleapis.com \
  sts.googleapis.com firebasehosting.googleapis.com firebaserules.googleapis.com \
  firestore.googleapis.com firebase.googleapis.com cloudresourcemanager.googleapis.com \
  apikeys.googleapis.com cloudbilling.googleapis.com

location=(--project="$project" --location=global)
in_pool=("${location[@]}" --workload-identity-pool="$pool")
issuer=https://token.actions.githubusercontent.com
if ! gcloud iam workload-identity-pools describe "$pool" "${location[@]}" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$pool" "${location[@]}" --display-name='MealLife GitHub Actions'
fi
# A service account binding trusts subjects from every provider in this pool.
gcloud iam workload-identity-pools providers list "${in_pool[@]}" --format=json |
  jq -e --arg id "$provider" 'all(.[]; (.name | split("/") | last) == $id)' >/dev/null

if ! gcloud iam workload-identity-pools providers describe "$provider" "${in_pool[@]}" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers create-oidc "$provider" "${in_pool[@]}" \
    --issuer-uri="$issuer" --attribute-mapping='google.subject=assertion.repository_id' \
    --attribute-condition="$condition"
fi
gcloud iam workload-identity-pools providers describe "$provider" "${in_pool[@]}" --format=json |
  jq -e --arg issuer "$issuer" --arg condition "$condition" '
    .state == "ACTIVE" and (.disabled != true) and .oidc.issuerUri == $issuer and
    ((.oidc.allowedAudiences // []) | length == 0) and
    .attributeMapping == {"google.subject":"assertion.repository_id"} and
    .attributeCondition == $condition' >/dev/null

if ! gcloud iam service-accounts describe "$account_email" --project="$project" >/dev/null 2>&1; then
  gcloud iam service-accounts create "$account" --project="$project" --display-name='MealLife production deployment'
fi

# Only project metadata, SDK settings, Hosting releases, Rules and indexes.
# No household document access or billing, API-enablement or IAM administration.
permissions=(
  resourcemanager.projects.get firebase.projects.get firebase.clients.list firebase.clients.get
  serviceusage.services.get serviceusage.services.use apikeys.keys.get apikeys.keys.getKeyString apikeys.keys.list
  firebasehosting.sites.get firebasehosting.sites.list firebasehosting.sites.update
  firebaserules.releases.get firebaserules.releases.list firebaserules.releases.create firebaserules.releases.update
  firebaserules.rulesets.get firebaserules.rulesets.list firebaserules.rulesets.test firebaserules.rulesets.create
  datastore.databases.list datastore.databases.getMetadata datastore.indexes.create datastore.indexes.delete
  datastore.indexes.get datastore.indexes.list datastore.indexes.update datastore.operations.get datastore.operations.list
)
role=mealLifeProductionDeploy
permissions_csv=$(IFS=,; echo "${permissions[*]}")
if ! gcloud iam roles describe "$role" --project="$project" >/dev/null 2>&1; then
  gcloud iam roles create "$role" --project="$project" --title='MealLife production deploy' \
    --permissions="$permissions_csv" --stage=GA
fi
gcloud iam roles describe "$role" --project="$project" --format=json |
  jq -e --arg permissions "$permissions_csv" '
    (.deleted != true) and (.includedPermissions | sort) == ($permissions | split(",") | sort)' >/dev/null
gcloud projects add-iam-policy-binding "$project" --condition=None \
  --member="serviceAccount:$account_email" --role="projects/$project/roles/$role" --format=none
gcloud iam service-accounts add-iam-policy-binding "$account_email" --project="$project" --condition=None \
  --role=roles/iam.workloadIdentityUser \
  --member="principal://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/subject/$repo_id" --format=none
echo "MEALLIFE_PROJECT_NUMBER=$number"
