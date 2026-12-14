// Expo config plugin: signs Android release builds with your own keystore.
//
// The keystore and its passwords never live in the repo. Gradle reads them from
// ~/.gradle/gradle.properties (or ORG_GRADLE_PROJECT_* environment variables):
//
//   OFIT_UPLOAD_STORE_FILE=/home/<you>/keystores/ofit-release.jks
//   OFIT_UPLOAD_STORE_PASSWORD=...
//   OFIT_UPLOAD_KEY_ALIAS=ofit
//   OFIT_UPLOAD_KEY_PASSWORD=...
//
// Without those properties the release build falls back to the debug key, so it still builds.
// See docs/distribucion.md.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// ofit-release-signing';

const RELEASE_CONFIG = `
        ${MARKER}
        release {
            if (findProperty('OFIT_UPLOAD_STORE_FILE')) {
                storeFile file(findProperty('OFIT_UPLOAD_STORE_FILE'))
                storePassword findProperty('OFIT_UPLOAD_STORE_PASSWORD')
                keyAlias findProperty('OFIT_UPLOAD_KEY_ALIAS')
                keyPassword findProperty('OFIT_UPLOAD_KEY_PASSWORD')
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes(MARKER)) return cfg;

    // 1. Use the release key in the release build type when the keystore is configured.
    //    (Done first: the template's only "release {" block is still the build type.)
    gradle = gradle.replace(
      /(release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig findProperty('OFIT_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug`
    );

    // 2. Declare that "release" signing config next to the debug one.
    gradle = gradle.replace(/signingConfigs\s*\{/, (m) => `${m}${RELEASE_CONFIG}`);

    cfg.modResults.contents = gradle;
    return cfg;
  });
};
