#!/usr/bin/env bash
# Prints one output of the cluster stack (repository tech-challenge-infra-k8s).
#
#   .github/scripts/cluster-output.sh k3s_public_ip
#
# The network and the K3s VM live in their own repository. Reading the state
# object straight from S3 avoids checking out that repository just to run
# `terraform output`; the outputs are the contract between the two
# (tech-challenge-infra-k8s/outputs.tf). Same approach as db-output.sh.
#
# Expects AWS credentials, TF_STATE_BUCKET and, optionally, CLUSTER_STATE_KEY.
set -euo pipefail

name=${1:?usage: cluster-output.sh <output name>}
bucket=${TF_STATE_BUCKET:?TF_STATE_BUCKET is not set}
key=${CLUSTER_STATE_KEY:-tech-challenge-soat/terraform.tfstate}

if ! state=$(aws s3 cp "s3://$bucket/$key" - --only-show-errors); then
  echo "::error::Could not read s3://$bucket/$key. Apply tech-challenge-infra-k8s before deploying the application." >&2
  exit 1
fi

if ! printf '%s' "$state" | jq -er --arg name "$name" '.outputs[$name].value'; then
  echo "::error::Output $name is missing from the cluster state. Run the tech-challenge-infra-k8s deploy so its outputs are written." >&2
  exit 1
fi
