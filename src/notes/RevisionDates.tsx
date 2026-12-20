/**
 * Revision dates, drawn: a row of a note's days (behind it, next, coming) for the Revision page, and
 * the full list with the gaps between them for one note. ✓ done, – skipped, a ring for the next one
 * (red when late), plain rings for the days after it.
 */
import { StyleSheet, View } from 'react-native';

import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';
import { shortDay, type DateEntry, type DateKind } from './revision';

/** Small text in red needs a deeper shade than the ring to stay readable. */
export const LATE_INK = '#B42318';
const RULE = '#D9D8E2';

const now = (k: DateKind) => k === 'late' || k === 'today' || k === 'next';

function Dot({ kind, size = 22 }: { kind: DateKind; size?: number }) {
  const ring =
    kind === 'late'
      ? { borderWidth: 3, borderColor: color.red, backgroundColor: color.redSoft }
      : kind === 'today'
        ? { borderWidth: 3, borderColor: color.yellow, backgroundColor: color.yellowSoft }
        : kind === 'next'
          ? { borderWidth: 3, borderColor: color.yellow, backgroundColor: color.white }
          : kind === 'done'
            ? { borderWidth: 0, backgroundColor: color.yellowDeep }
            : kind === 'skip'
              ? { borderWidth: 2, borderColor: '#C9C8D3', backgroundColor: color.white }
              : kind === 'start'
                ? { borderWidth: 2, borderColor: RULE, backgroundColor: color.fill }
                : { borderWidth: 2, borderColor: RULE, backgroundColor: color.white };
  return (
    <View style={[s.dot, { width: size, height: size, borderRadius: size / 2 }, ring]}>
      {kind === 'done' ? <Icon name="check" size={size * 0.62} c={color.white} /> : null}
      {kind === 'skip' ? <View style={s.dash} /> : null}
    </View>
  );
}

/** One line of days across a list row. */
export function DateRow({ dates, at }: { dates: DateEntry[]; at: Date }) {
  return (
    <View style={s.row}>
      {dates.map((e, i) => {
        const ink = e.kind === 'late' ? LATE_INK : now(e.kind) ? color.ink : color.ink2;
        return (
          <View key={`${e.day}-${i}`} style={s.cell}>
            <View style={[s.half, s.left, { backgroundColor: i === 0 ? 'transparent' : RULE }]} />
            <View style={[s.half, s.right, { backgroundColor: i === dates.length - 1 ? 'transparent' : RULE }]} />
            <Dot kind={e.kind} />
            <T v="foot" c={ink} style={[s.date, now(e.kind) && s.strong]} numberOfLines={1}>
              {shortDay(e.day, at)}
            </T>
            {e.short ? (
              <T v="foot" c={ink} style={s.small} numberOfLines={1}>
                {e.short}
              </T>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** Every day of one note, top to bottom, with the gap to the next; `children` sits in the current one. */
export function DateList({ dates, at, children }: { dates: DateEntry[]; at: Date; children?: React.ReactNode }) {
  return (
    <View>
      {dates.map((e, i) => {
        const current = now(e.kind);
        const ink = e.kind === 'late' ? LATE_INK : e.kind === 'future' || e.kind === 'start' ? color.ink2 : color.ink;
        const card = e.kind === 'late' ? s.lateCard : current ? s.nextCard : null;
        return (
          <View key={`${e.day}-${i}`} style={s.item}>
            <View style={s.rail}>
              <View style={[s.railTop, { backgroundColor: i === 0 ? 'transparent' : RULE }]} />
              <Dot kind={e.kind} size={24} />
              <View style={[s.railBottom, { backgroundColor: i === dates.length - 1 ? 'transparent' : RULE }]} />
            </View>
            <View style={s.itemBody}>
              <View style={card}>
                <View style={s.itemHead}>
                  <T v="sub" style={current && s.strong}>
                    {e.name}
                  </T>
                  <T v="sub" c={ink} style={current && s.strong}>
                    {fmtLong(e.day, at)}
                  </T>
                </View>
                {e.long ? (
                  <T v="foot" c={e.kind === 'late' ? LATE_INK : color.ink2}>
                    {e.long}
                  </T>
                ) : null}
                {current && children ? <View style={s.actions}>{children}</View> : null}
              </View>
              {e.gapAfter ? (
                <T v="foot" c={color.ink3} style={s.gap}>
                  {e.gapAfter}
                </T>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "Thu 17 Dec" (and the year when it isn't this one). */
function fmtLong(day: string, at: Date): string {
  const [y, m, d] = day.split('-').map(Number);
  const wd = WD[new Date(y, m - 1, d).getDay()];
  const short = shortDay(day, at);
  return short === 'Today' ? 'Today' : `${wd} ${short}`;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  cell: { flex: 1, minWidth: 0, alignItems: 'center' },
  half: { position: 'absolute', top: 10, height: 2, width: '50%' },
  left: { left: 0 },
  right: { right: 0 },
  dot: { alignItems: 'center', justifyContent: 'center' },
  dash: { width: 9, height: 2.5, borderRadius: 1, backgroundColor: color.ink2 },
  date: { marginTop: 5, fontSize: 13, lineHeight: 17 },
  small: { fontSize: 11, lineHeight: 14 },
  strong: { fontWeight: '600' },
  item: { flexDirection: 'row', gap: 14 },
  rail: { width: 24, alignItems: 'center' },
  railTop: { width: 2, height: 10 },
  railBottom: { width: 2, flex: 1, minHeight: 12 },
  itemBody: { flex: 1, minWidth: 0, paddingTop: 6, paddingBottom: 4 },
  itemHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  lateCard: { backgroundColor: color.redSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  nextCard: { backgroundColor: color.yellowSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  gap: { paddingTop: 6, fontSize: 12, lineHeight: 16 },
});
