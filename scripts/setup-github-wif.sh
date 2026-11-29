#!/usr/bin/env bash
# Run only in an authenticated Google Cloud Shell, after reviewing the PR.
# Dedicated Firebase project only. No keys, billing changes or app deployment.
set -euo pipefail
project='meallife'
repo='tyr-ui/MealLife'
repo_id='1474491403'
owner_id='298743656'
pool='github-firebase-deploy'
provider='github-main'
sa='github-firebase-deploy'
role='githubFirebaseMetadata'
email="$sa@$project.iam.gserviceaccount.com"
condition="assertion.repository_owner_id == '$owner_id' && assertion.repository_id == '$repo_id' && assertion.ref == 'refs/heads/main' && assertion.workflow_ref == '$repo/.github/workflows/deploy-firebase.yml@refs/heads/main' && assertion.event_name == 'workflow_dispatch'"
mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id'
command -v gcloud >/dev/null
command -v jq >/dev/null
number="$(gcloud projects describe "$project" --format='value(projectNumber)')"
[[ "$number" =~ ^[0-9]+$ ]]
billing="$(gcloud billing projects describe "$project" --format='value(billingEnabled)')"
[[ "${billing,,}" == false ]] || { echo 'Billing is enabled or unknown; stop and verify Spark.' >&2; exit 1; }
printf 'Project: %s (%s)\nRepository: %s\nCreate dedicated WIF and deploy-only IAM permissions? Type SETUP: ' "$project" "$number" "$repo"
read -r approval
[[ "$approval" == SETUP ]] || exit 1
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com --project="$project" --quiet
# An existing provider must exactly match our trust policy. Never broaden it.
if existing="$(gcloud iam workload-identity-pools providers describe "$provider" --workload-identity-pool="$pool" --location=global --project="$project" --format=json 2>/dev/null)"; then
  jq -e --arg c "$condition" '.attributeCondition == $c and .oidc.issuerUri == "https://token.actions.githubusercontent.com" and .attributeMapping == {"google.subject":"assertion.sub","attribute.repository_id":"assertion.repository_id"} and (.disabled != true)' <<<"$existing" >/dev/null
else
  if ! gcloud iam workload-identity-pools describe "$pool" --location=global --project="$project" >/dev/null 2>&1; then
    gcloud iam workload-identity-pools create "$pool" --display-name='GitHub Firebase deploy' --location=global --project="$project" --quiet
  fi
  gcloud iam workload-identity-pools providers create-oidc "$provider" --location=global --workload-identity-pool="$pool" --project="$project" --display-name='GitHub main manual deployment' --issuer-uri='https://token.actions.githubusercontent.com' --attribute-mapping="$mapping" --attribute-condition="$condition" --quiet
fi
# Reject any other provider in this dedicated pool.
providers="$(gcloud iam workload-identity-pools providers list --workload-identity-pool="$pool" --location=global --project="$project" --format=json)"
jq -e --arg p "/providers/$provider" 'length == 1 and (.[0].name | endswith($p))' <<<"$providers" >/dev/null
if ! gcloud iam service-accounts describe "$email" --project="$project" >/dev/null 2>&1; then
  gcloud iam service-accounts create "$sa" --display-name='GitHub Firebase deploy only' --project="$project" --quiet
fi
# Existing custom role must contain exactly the required metadata permission.
if existing_role="$(gcloud iam roles describe "$role" --project="$project" --format=json 2>/dev/null)"; then
  jq -e '.includedPermissions == ["datastore.databases.list"] and (.deleted != true)' <<<"$existing_role" >/dev/null
else
  gcloud iam roles create "$role" --project="$project" --title='Firebase database metadata list' --permissions='datastore.databases.list' --stage=GA --quiet
fi
for permission_role in roles/firebasehosting.admin roles/firebaserules.admin roles/datastore.indexAdmin roles/serviceusage.apiKeysViewer "projects/$project/roles/$role"; do
  gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:$email" --role="$permission_role" --condition=None --quiet >/dev/null
done
gcloud iam service-accounts add-iam-policy-binding "$email" --project="$project" --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/attribute.repository_id/$repo_id" --condition=None --quiet >/dev/null
printf '\nSetup finished. Firebase project number: %s\nGitHub variable FIREBASE_PROJECT_NUMBER: %s\nhttps://github.com/%s/settings/variables/actions\nNo app deployment was performed.\n' "$number" "$number" "$repo"
