import { StyleSheet, View } from 'react-native';

import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';

export function Placeholder({ name }: { name: string }) {
  return (
    <View style={s.box}>
      <Icon name="cellphone" size={32} c={color.ink3} />
      <T v="sub" c={color.ink2} style={s.text}>
        {name} runs in the phone app. Open this screen there to try it.
      </T>
    </View>
  );
}

const s = StyleSheet.create({
  box: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  text: { textAlign: 'center' },
});
