#!/usr/bin/env bash
# Fills in the operator name and contact email on the Privacy Policy, Terms and Support pages.
# Run from the smartspend-ai folder:  bash scripts/set-legal-details.sh
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -p "Your name or registered business name (shown as the app operator): " NAME
read -r -p "Support / privacy contact email (shown publicly): " EMAIL
[[ -n "$NAME" && "$EMAIL" == *@*.* ]] || { echo "Please enter a name and a valid email."; exit 1; }
NAME="$NAME" EMAIL="$EMAIL" perl -pi -e 's/\{\{OPERATOR_NAME\}\}/$ENV{NAME}/g; s/\{\{CONTACT_EMAIL\}\}/$ENV{EMAIL}/g' hosting/*.html
echo "Done. Publish the pages with:  firebase deploy --only hosting"
