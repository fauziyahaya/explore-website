// Guard: this folder is the monorepo root, not the app. Starting Expo here makes the
// phone show "Unable to resolve module ../../App". Point people to the right folder.
throw new Error(
  '\n\n  SmartSpend AI: Expo must be started from the app folder.\n\n' +
    '    cd apps/mobile\n' +
    '    npx expo start --tunnel\n\n' +
    '  (Firebase commands such as "firebase deploy" still run from this folder.)\n',
);
