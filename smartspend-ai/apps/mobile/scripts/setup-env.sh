#!/usr/bin/env bash
# Writes apps/mobile/.env from your Firebase web config, asking for one value at a time.
# Find the values in Firebase console → Settings (gear) → General → Your apps → Config.
set -euo pipefail
cd "$(dirname "$0")/.."

ask() {
  local name="$1" label="$2" example="$3" value=""
  while [ -z "$value" ]; do
    printf '\n%s\n  (example: %s)\n  Paste and press Enter: ' "$label" "$example" >&2
    IFS= read -r value
    # Strip quotes, commas, spaces and a leading "key:" in case a whole config line was pasted.
    value="$(printf '%s' "$value" | sed -E 's/^[[:space:]]*[A-Za-z]+:[[:space:]]*//; s/[",;[:space:]]//g')"
    [ -z "$value" ] && echo "  Please enter a value." >&2
  done
  printf '%s=%s\n' "$name" "$value"
}

echo "Belanja Bijak — connect the app to your Firebase project"
{
  ask EXPO_PUBLIC_FIREBASE_API_KEY "apiKey" "AIzaSyB..."
  ask EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN "authDomain" "smartspend-ai-14211.firebaseapp.com"
  ask EXPO_PUBLIC_FIREBASE_PROJECT_ID "projectId" "smartspend-ai-14211"
  ask EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET "storageBucket" "smartspend-ai-14211.firebasestorage.app"
  ask EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID "messagingSenderId" "326770730544"
  ask EXPO_PUBLIC_FIREBASE_APP_ID "appId" "1:326770730544:web:abc123"
} > .env.new

[ -f .env ] && cp .env .env.backup
mv .env.new .env
echo
echo "Saved apps/mobile/.env:"
sed -E 's/=(.{4}).*/=\1… (filled)/' .env
echo
echo "Next: npx expo start --tunnel --clear"
