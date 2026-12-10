#!/usr/bin/env bash
# Prints one output of the database stack (repository tech-challenge-infra-db).
#
#   .github/scripts/db-output.sh db_host
#
# The database lives in its own repository and its own state. Reading the
# state object straight from S3 avoids checking out that repository just to
# run `terraform output`; the outputs are the contract between the two
# (tech-challenge-infra-db/outputs.tf).
#
# Expects AWS credentials, TF_STATE_BUCKET and, optionally, DB_STATE_KEY.
# The state holds the password in plain text: it is streamed, never written to
# disk.
set -euo pipefail

name=${1:?usage: db-output.sh <output name>}
bucket=${TF_STATE_BUCKET:?TF_STATE_BUCKET is not set}
key=${DB_STATE_KEY:-tech-challenge-soat/database.tfstate}

if ! state=$(aws s3 cp "s3://$bucket/$key" - --only-show-errors); then
  echo "::error::Could not read s3://$bucket/$key. Apply tech-challenge-infra-db before deploying the application." >&2
  exit 1
fi

if ! printf '%s' "$state" | jq -er --arg name "$name" '.outputs[$name].value'; then
  echo "::error::Output $name is missing from the database state. Run the tech-challenge-infra-db deploy so its outputs are written." >&2
  exit 1
fi
