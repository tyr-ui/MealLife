#!/usr/bin/env bash
set -euo pipefail

# A linked billing account upgrades Firebase to Blaze. Fail closed on API errors.
gcloud billing projects describe meallife --project=meallife --format=json |
  jq -e '.projectId == "meallife" and .billingEnabled == false and
         ((.billingAccountName // "") == "")' > /dev/null
