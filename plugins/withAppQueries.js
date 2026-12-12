// Lets Celestial see whether certain apps are installed. Since Android 11 an app can only see the
// apps it names in its manifest's <queries>; Ask AI uses this to show which assistants are on the
// phone and their real icons. The list lives in app.json (and matches src/lib/aiApps.ts).
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withAppQueries(config, { packages = [] } = {}) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!Array.isArray(manifest.queries)) manifest.queries = [];
    if (manifest.queries.length === 0) manifest.queries.push({});
    const queries = manifest.queries[0];
    if (!Array.isArray(queries.package)) queries.package = [];
    for (const name of packages) {
      if (!queries.package.some((p) => p.$ && p.$['android:name'] === name)) {
        queries.package.push({ $: { 'android:name': name } });
      }
    }
    return cfg;
  });
};
