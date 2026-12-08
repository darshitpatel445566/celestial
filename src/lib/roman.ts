/**
 * Hindi as the phone's recognizer writes it (Devanagari) turned into the Roman letters people use for
 * Hinglish in chats: "मुझे कल ऑफिस जाना है" → "mujhe kal office jana hai". Anything already in Roman
 * letters (English words) passes through. Rules first, then a small list of everyday words whose
 * usual spelling the rules can't guess (है → hai, नहीं → nahi, यह → yeh).
 */

const VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
  ऍ: 'e',
  ऎ: 'e',
  ऒ: 'o',
};

const SIGNS: Record<string, string> = {
  'ा': 'aa',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'e',
  'ॆ': 'e',
  'ॊ': 'o',
};

const CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'n',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'n',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  ळ: 'l',
};
// The same letters with the dot below written as one character (क़ ख़ ग़ ज़ ड़ ढ़ फ़ य़, U+0958–U+095F).
['q', 'kh', 'gh', 'z', 'd', 'dh', 'f', 'y'].forEach((sound, k) => {
  CONSONANTS[String.fromCharCode(0x0958 + k)] = sound;
});

/** The same sounds when the dot below (nukta) comes as a separate mark after the letter. */
const WITH_DOT: Record<string, string> = { क: 'q', ख: 'kh', ग: 'gh', ज: 'z', ड: 'd', ढ: 'dh', फ: 'f', य: 'y' };

const VIRAMA = '्';
const NUKTA = '़';
const NASAL = new Set(['ं', 'ँ']);
const VISARGA = 'ः';
const DIGITS = '०१२३४५६७८९';

/** Everyday words whose usual Hinglish spelling the rules don't produce. */
const KNOWN: Record<string, string> = {
  है: 'hai',
  हैं: 'hain',
  था: 'tha',
  थी: 'thi',
  थे: 'the',
  हूँ: 'hoon',
  हूं: 'hoon',
  हो: 'ho',
  मैं: 'main',
  में: 'mein',
  नहीं: 'nahi',
  नही: 'nahi',
  क्या: 'kya',
  क्यों: 'kyun',
  क्यूँ: 'kyun',
  क्यूं: 'kyun',
  यह: 'yeh',
  वह: 'woh',
  ये: 'ye',
  वो: 'wo',
  यहाँ: 'yahan',
  यहां: 'yahan',
  वहाँ: 'wahan',
  वहां: 'wahan',
  कहाँ: 'kahan',
  कहां: 'kahan',
  और: 'aur',
  पर: 'par',
  कि: 'ki',
  की: 'ki',
  भी: 'bhi',
  ही: 'hi',
  तो: 'to',
  अच्छा: 'accha',
  अच्छी: 'acchi',
  अच्छे: 'acche',
  ठीक: 'theek',
  हाँ: 'haan',
  हां: 'haan',
  जी: 'ji',
  आप: 'aap',
  हम: 'hum',
  तुम्हें: 'tumhe',
  उन्हें: 'unhe',
  इन्हें: 'inhe',
  गई: 'gayi',
  गए: 'gaye',
  गये: 'gaye',
  नई: 'nayi',
  नए: 'naye',
  वाला: 'wala',
  वाली: 'wali',
  वाले: 'wale',
  वापस: 'wapas',
  पांच: 'paanch',
  पाँच: 'paanch',
  चार: 'char',
  // English words the recognizer writes in Hindi letters.
  ऑफिस: 'office',
  ऑफ़िस: 'office',
  मीटिंग: 'meeting',
  फोन: 'phone',
  फ़ोन: 'phone',
  टाइम: 'time',
  प्लांट: 'plant',
  मैनेजर: 'manager',
  रिपोर्ट: 'report',
  सैंपल: 'sample',
  ट्रक: 'truck',
  पेमेंट: 'payment',
  मैसेज: 'message',
  कॉल: 'call',
  ओके: 'ok',
  सॉरी: 'sorry',
  थैंक्स: 'thanks',
  प्लीज: 'please',
  प्लीज़: 'please',
};
// Looked up in one written form: the dot below and the nasal marks can arrive written two ways.
const WORDS: Record<string, string> = Object.fromEntries(
  Object.entries(KNOWN).map(([word, roman]) => [word.normalize('NFC'), roman]),
);

type Unit = {
  /** Consonant sound(s), '' for a vowel on its own */
  c: string;
  /** Vowel sound; '' when there is none (dropped, or ended with a virama) */
  v: string;
  /** The vowel is the unwritten "a" every consonant carries */
  inherent: boolean;
  /** A vowel written on its own (no consonant in front) */
  alone: boolean;
  /** More than one consonant joined (half letters) */
  joined: boolean;
  nasal: boolean;
  tail: string;
};

function isDevanagari(ch: string) {
  const code = ch.charCodeAt(0);
  return code >= 0x0900 && code <= 0x097f;
}

/** Splits a Hindi word into letter units: consonants (joined ones together) with their vowel. */
function units(word: string): Unit[] {
  const out: Unit[] = [];
  let i = 0;
  while (i < word.length) {
    const ch = word[i];
    if (CONSONANTS[ch] !== undefined) {
      let c = '';
      let joined = false;
      // Half letters: a consonant, a virama, then another consonant.
      for (;;) {
        const base = word[i];
        let sound = CONSONANTS[base];
        i++;
        if (word[i] === NUKTA) {
          sound = WITH_DOT[base] ?? sound;
          i++;
        }
        c += sound;
        if (word[i] === VIRAMA && i + 1 < word.length && CONSONANTS[word[i + 1]] !== undefined) {
          joined = true;
          i++;
          continue;
        }
        break;
      }
      const unit: Unit = { c, v: 'a', inherent: true, alone: false, joined, nasal: false, tail: '' };
      if (word[i] === VIRAMA) {
        unit.v = '';
        unit.inherent = false;
        i++;
      } else if (SIGNS[word[i]] !== undefined) {
        unit.v = SIGNS[word[i]];
        unit.inherent = false;
        i++;
      }
      out.push(unit);
    } else if (VOWELS[ch] !== undefined) {
      out.push({ c: '', v: VOWELS[ch], inherent: false, alone: true, joined: false, nasal: false, tail: '' });
      i++;
    } else if (NASAL.has(ch)) {
      if (out.length) out[out.length - 1].nasal = true;
      i++;
    } else if (ch === VISARGA) {
      if (out.length) out[out.length - 1].tail += 'h';
      i++;
    } else {
      i++;
    }
  }
  return out;
}

const hasVowel = (u: Unit) => u.v !== '';

/** Hindi doesn't say every written "a": "करना" is karna, not karana. */
function dropSilentA(us: Unit[]) {
  const n = us.length;
  if (n === 0) return;
  // At the end of a word ("कल" kal), unless the word is one letter ("न" na) or ends in joined letters ("मित्र" mitra).
  const last = us[n - 1];
  if (n > 1 && last.inherent && !last.nasal && !last.joined) last.v = '';
  // Between a vowel and a consonant with its vowel ("कमरा" kamra), from the end backwards.
  for (let i = n - 2; i >= 1; i--) {
    const u = us[i];
    if (!u.inherent || u.nasal || u.v === '') continue;
    const before = us[i - 1];
    const after = us[i + 1];
    if (hasVowel(before) && !after.alone && hasVowel(after)) u.v = '';
  }
}

const LIPS = /^(p|ph|b|bh|m)/;

function spell(us: Unit[]): string {
  const syllables = us.filter(hasVowel).length;
  let out = '';
  us.forEach((u, i) => {
    const end = i === us.length - 1 || us.slice(i + 1).every((x) => !hasVowel(x) && x.c === '');
    const closed = !end && us.slice(i + 1).every((x) => !hasVowel(x));
    let v = u.v;
    if (v === 'aa') {
      // Long a: "aa" to start a word (aaj, aap) and in short closed words (kaam, baat); else "a" (jana, hamara).
      v = u.alone && i === 0 ? 'aa' : syllables === 1 && closed ? 'aa' : 'a';
    } else if (v === 'ee' && end) v = 'i';
    else if (v === 'oo' && end) v = 'u';
    let s = u.c + v;
    if (u.nasal) {
      const next = us[i + 1];
      if (end && (v === 'e' || v === 'ai')) s += v === 'e' ? 'in' : 'n';
      else if (next && LIPS.test(next.c)) s += 'm';
      else s += 'n';
    }
    out += s + u.tail;
  });
  // च्छ and च्च are said "cch" (accha, bacche).
  return out.replace(/chchh/g, 'cch').replace(/chch/g, 'cch');
}

function romanWord(raw: string): string {
  const word = raw.normalize('NFC');
  const known = WORDS[word];
  if (known) return known;
  // ज्ञ is said "gy" (gyan).
  const us = units(word.replace(/ज्ञ/g, 'ग्य'));
  dropSilentA(us);
  return spell(us);
}

/** Roman letters for Hindi text; Roman text, digits and punctuation pass through. */
export function romanize(text: string): string {
  let out = '';
  let word = '';
  const flush = () => {
    if (word) out += romanWord(word);
    word = '';
  };
  for (const ch of text) {
    const digit = DIGITS.indexOf(ch);
    if (digit >= 0) {
      flush();
      out += String(digit);
    } else if (ch === '।' || ch === '॥') {
      flush();
      out += '.';
    } else if (isDevanagari(ch)) word += ch;
    else {
      flush();
      out += ch;
    }
  }
  flush();
  return out;
}

/** Whether text has any Hindi letters (so there is something to turn into Roman letters). */
export function hasDevanagari(text: string): boolean {
  for (const ch of text) if (isDevanagari(ch)) return true;
  return false;
}
