#!/usr/bin/env bash
# One-time: create the stable Android signing key for i-tutor, then print the
# GitHub secrets you need. Run this ONCE on any machine with Java (Java 21 via
# Android Studio is fine). Keep itutor-release.jks and the passwords safe in a
# password manager — if you lose this key you can never update the installed app
# without uninstalling (which wipes local data).
#
# NOTE: a ready-made PKCS12 key is already in the repo workspace as
# android/itutor-release.p12 (git-ignored) with its values in
# SIGNING-SECRETS.txt — you only need this script if you want a fresh key.
set -euo pipefail

OUT_DIR="${1:-.}"
JKS="$OUT_DIR/itutor-release.jks"
PROPS="$OUT_DIR/keystore.properties"

if [ -f "$JKS" ]; then
  echo "Refusing to overwrite existing $JKS — back it up instead." >&2
  exit 1
fi

KEYSTORE_PASSWORD="${ITUTOR_KEYSTORE_PASSWORD:-$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)}"
KEY_PASSWORD="${ITUTOR_KEY_PASSWORD:-$KEYSTORE_PASSWORD}"
KEY_ALIAS="itutor"

keytool -genkeypair \
  -keystore "$JKS" \
  -storetype PKCS12 \
  -alias "$KEY_ALIAS" \
  -keyalg RSA -keysize 4096 \
  -validity 10000 \
  -storepass "$KEYSTORE_PASSWORD" \
  -keypass "$KEY_PASSWORD" \
  -dname "CN=i-tutor, OU=i-tutor, O=i-tutor, L=Gaborone, C=BW"

cat > "$PROPS" <<EOF
ITUTOR_KEYSTORE_FILE=../itutor-release.jks
ITUTOR_KEYSTORE_TYPE=PKCS12
ITUTOR_KEYSTORE_PASSWORD=$KEYSTORE_PASSWORD
ITUTOR_KEY_ALIAS=$KEY_ALIAS
ITUTOR_KEY_PASSWORD=$KEY_PASSWORD
EOF

echo
echo "Created $JKS and $PROPS"
echo
echo "The CI build expects the key ENCRYPTED at android/signing/itutor-keystore.enc."
echo "To replace it with this new key, run from the repo root:"
echo "  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \\"
echo "    -in $JKS -out android/signing/itutor-keystore.enc -pass pass:$KEYSTORE_PASSWORD"
echo
echo "Add ONE GitHub repository secret (Settings -> Secrets and variables -> Actions):"
echo "  ITUTOR_KEYSTORE_PASSWORD = $KEYSTORE_PASSWORD"
echo
echo "Keep $JKS and $PROPS in a password manager. They are git-ignored."
