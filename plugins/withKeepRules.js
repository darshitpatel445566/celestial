// Keep rules for Android's code shrinker (R8), which Expo turns on for release builds.
//
// Google's ML Kit (the document scanner) finds its parts by name when the app starts: the app's
// manifest lists `com.google.mlkit.common.internal.CommonComponentRegistrar`, and ML Kit builds it
// by reflection. R8 can't see that use, so in build 22 it removed the class's constructor and its
// `ComponentRegistrar` interface; ML Kit then registered nothing and the scanner crashed with a
// NullPointerException. Google's logging transport (used by ML Kit) loads its backend the same way.
//
// Never add `-dontobfuscate` here. Builds 23 and 26 had it and closed on open: without renaming, a
// class R8 merged into the bundled HTML parser kept the name `org.ccil.cowan.tagsoup.Element`, which
// Android itself also has (in /system/framework), so the phone loaded Android's copy and the app
// crashed while starting (NoSuchMethodError in expo-updates' database). R8's renaming keeps
// bundled copies of such libraries apart from Android's.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const MARK = '# Celestial: keep rules (plugins/withKeepRules.js)';

const RULES = `${MARK}
-keep class com.google.mlkit.** { *; }
-keep interface com.google.firebase.components.ComponentRegistrar { *; }
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); *; }
-keep class com.google.firebase.components.** { *; }
-keep class com.google.android.datatransport.** { *; }
-keep class expo.modules.celestialassist.** { *; }
`;

module.exports = function withKeepRules(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const file = path.join(cfg.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (!before.includes(MARK)) fs.writeFileSync(file, `${before.trimEnd()}\n\n${RULES}`);
      return cfg;
    },
  ]);
};
