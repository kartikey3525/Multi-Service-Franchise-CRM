#!/bin/bash
set -euo pipefail

until mongosh --quiet \
  --host db --port 27017 \
  --username "$MONGO_ROOT_USERNAME" \
  --password "$MONGO_ROOT_PASSWORD" \
  --authenticationDatabase admin \
  --eval 'db.adminCommand({ ping: 1 }).ok' | grep -q 1; do
  sleep 1
done

mongosh --quiet \
  --host db --port 27017 \
  --username "$MONGO_ROOT_USERNAME" \
  --password "$MONGO_ROOT_PASSWORD" \
  --authenticationDatabase admin \
  --file /scripts/01-replica.js
