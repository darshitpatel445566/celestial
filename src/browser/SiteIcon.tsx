import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { hostOf } from '../notes/linkMeta';
import { T } from '../ui/Text';
import { color } from '../ui/theme';

/** A site's small icon (Google's icon service, as Google search shows them), else its first letter. */
export function SiteIcon({ url, size }: { url: string; size: number }) {
  const host = hostOf(url);
  const [failed, setFailed] = useState(false);
  const round = { width: size, height: size, borderRadius: size / 4 };
  if (failed || !host)
    return (
      <View style={[s.letter, round]}>
        <T v="footMedium" c={color.ink2}>
          {(host[0] ?? '?').toUpperCase()}
        </T>
      </View>
    );
  return <Image source={{ uri: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64` }} style={round} onError={() => setFailed(true)} />;
}

const s = StyleSheet.create({ letter: { backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' } });
