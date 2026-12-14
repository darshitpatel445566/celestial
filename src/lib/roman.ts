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
  // More English words people say inside Hindi (Hinglish), as the recognizer writes them, so they
  // come back in English spelling ("मीटिंग" → "meeting", not "miting"). Words that are also everyday
  // Hindi words (बस, मिल, गोल) are left out.
  मीटिंग्स: 'meetings',
  ऑफ़िसेज़: 'offices',
  कॉल्स: 'calls',
  मेसेज: 'message',
  मैसेजेस: 'messages',
  मेसेजेस: 'messages',
  ईमेल: 'email',
  ईमेल्स: 'emails',
  मेल: 'mail',
  बिल: 'bill',
  बिल्स: 'bills',
  इनवॉइस: 'invoice',
  इनवॉयस: 'invoice',
  इन्वॉइस: 'invoice',
  पेमेंट्स: 'payments',
  अकाउंट: 'account',
  अकाउंट्स: 'accounts',
  अकाउंटेंट: 'accountant',
  बैंक: 'bank',
  ऑर्डर: 'order',
  ऑर्डर्स: 'orders',
  डिलीवरी: 'delivery',
  ट्रक्स: 'trucks',
  राइस: 'rice',
  ब्रोकर: 'broker',
  ब्रोकर्स: 'brokers',
  रेट: 'rate',
  रेट्स: 'rates',
  मार्केट: 'market',
  प्राइस: 'price',
  स्टॉक: 'stock',
  सैंपल्स: 'samples',
  सेंपल: 'sample',
  क्वालिटी: 'quality',
  रिपोर्ट्स: 'reports',
  फाइल: 'file',
  फ़ाइल: 'file',
  फाइल्स: 'files',
  नोट: 'note',
  नोट्स: 'notes',
  अलार्म: 'alarm',
  रिमाइंडर: 'reminder',
  मिनट: 'minute',
  मिनट्स: 'minutes',
  आवर: 'hour',
  डेट: 'date',
  प्लान: 'plan',
  प्लानिंग: 'planning',
  प्रोजेक्ट: 'project',
  टीम: 'team',
  क्लाइंट: 'client',
  कस्टमर: 'customer',
  कस्टमर्स: 'customers',
  पार्टी: 'party',
  डील: 'deal',
  लोन: 'loan',
  टैक्स: 'tax',
  जीएसटी: 'GST',
  ऑडिट: 'audit',
  बैलेंस: 'balance',
  कैश: 'cash',
  चेक: 'check',
  ट्रांसफर: 'transfer',
  ऑनलाइन: 'online',
  ऑफलाइन: 'offline',
  ऐप: 'app',
  एप: 'app',
  वेबसाइट: 'website',
  लिंक: 'link',
  पासवर्ड: 'password',
  मोबाइल: 'mobile',
  लैपटॉप: 'laptop',
  कंप्यूटर: 'computer',
  सिस्टम: 'system',
  सॉफ्टवेयर: 'software',
  डेटा: 'data',
  डाटा: 'data',
  अपडेट: 'update',
  प्रॉब्लम: 'problem',
  प्रॉब्लम्स: 'problems',
  इशू: 'issue',
  इश्यू: 'issue',
  सॉल्यूशन: 'solution',
  प्रोसेस: 'process',
  मशीन: 'machine',
  फैक्ट्री: 'factory',
  गोडाउन: 'godown',
  वेयरहाउस: 'warehouse',
  पैकिंग: 'packing',
  पैकेट: 'packet',
  बैग: 'bag',
  बैग्स: 'bags',
  ब्रांड: 'brand',
  लेबल: 'label',
  डिजाइन: 'design',
  मार्केटिंग: 'marketing',
  सेल्स: 'sales',
  सेल: 'sale',
  टारगेट: 'target',
  प्रॉफिट: 'profit',
  लॉस: 'loss',
  कॉस्ट: 'cost',
  बजट: 'budget',
  सैलरी: 'salary',
  स्टाफ: 'staff',
  बॉस: 'boss',
  ड्राइवर: 'driver',
  ट्रांसपोर्ट: 'transport',
  ट्रिप: 'trip',
  टिकट: 'ticket',
  ट्रेन: 'train',
  कार: 'car',
  स्टेशन: 'station',
  होटल: 'hotel',
  डॉक्टर: 'doctor',
  हॉस्पिटल: 'hospital',
  मेडिसिन: 'medicine',
  अपॉइंटमेंट: 'appointment',
  जिम: 'gym',
  एक्सरसाइज: 'exercise',
  रनिंग: 'running',
  वॉक: 'walk',
  हेल्थ: 'health',
  डाइट: 'diet',
  थेरेपी: 'therapy',
  सेशन: 'session',
  क्लास: 'class',
  कोर्स: 'course',
  बुक: 'book',
  बुक्स: 'books',
  चैप्टर: 'chapter',
  टॉपिक: 'topic',
  आइडिया: 'idea',
  आइडियाज: 'ideas',
  लिस्ट: 'list',
  टास्क: 'task',
  टास्क्स: 'tasks',
  वर्क: 'work',
  जॉब: 'job',
  इंटरव्यू: 'interview',
  कंपनी: 'company',
  स्टार्टअप: 'startup',
  बिजनेस: 'business',
  बिज़नेस: 'business',
  स्ट्रेटजी: 'strategy',
  फोकस: 'focus',
  एनर्जी: 'energy',
  लेवल: 'level',
  इंपॉर्टेंट: 'important',
  इम्पोर्टेन्ट: 'important',
  अर्जेंट: 'urgent',
  एक्चुअली: 'actually',
  बेसिकली: 'basically',
  नेक्स्ट: 'next',
  लास्ट: 'last',
  वीक: 'week',
  वीकेंड: 'weekend',
  मंडे: 'Monday',
  ट्यूजडे: 'Tuesday',
  ट्यूसडे: 'Tuesday',
  वेडनेसडे: 'Wednesday',
  थर्सडे: 'Thursday',
  फ्राइडे: 'Friday',
  सैटरडे: 'Saturday',
  संडे: 'Sunday',
  मॉर्निंग: 'morning',
  इवनिंग: 'evening',
  नाइट: 'night',
  लंच: 'lunch',
  डिनर: 'dinner',
  ब्रेकफास्ट: 'breakfast',
  कॉफी: 'coffee',
  फैमिली: 'family',
  फ्रेंड: 'friend',
  फ्रेंड्स: 'friends',
  बर्थडे: 'birthday',
  गिफ्ट: 'gift',
  शॉपिंग: 'shopping',
  अमेज़न: 'Amazon',
  अमेजन: 'Amazon',
  गूगल: 'Google',
  व्हाट्सएप: 'WhatsApp',
  व्हाट्सऐप: 'WhatsApp',
  यूट्यूब: 'YouTube',
  वीडियो: 'video',
  फोटो: 'photo',
  फोटोज: 'photos',
  कैमरा: 'camera',
  स्क्रीन: 'screen',
  बटन: 'button',
  सेटिंग: 'setting',
  सेटिंग्स: 'settings',
  फीचर: 'feature',
  फीचर्स: 'features',
  ऑप्शन: 'option',
  ऑप्शंस: 'options',
  पेज: 'page',
  फोल्डर: 'folder',
  डॉक्यूमेंट: 'document',
  पीडीएफ: 'PDF',
  स्कैन: 'scan',
  प्रिंट: 'print',
  कॉपी: 'copy',
  पेस्ट: 'paste',
  शेयर: 'share',
  सेव: 'save',
  डिलीट: 'delete',
  सेंड: 'send',
  डाउनलोड: 'download',
  अपलोड: 'upload',
  इंस्टॉल: 'install',
  ओपन: 'open',
  क्लोज: 'close',
  स्टार्ट: 'start',
  स्टॉप: 'stop',
  टेस्ट: 'test',
  कन्फर्म: 'confirm',
  कैंसिल: 'cancel',
  चेंज: 'change',
  फिक्स: 'fix',
  बिल्ड: 'build',
  वर्जन: 'version',
  वॉइस: 'voice',
  टेक्स्ट: 'text',
  टाइप: 'type',
  सर्च: 'search',
  क्लॉड: 'Claude',
  एआई: 'AI',
  श्योर: 'sure',
  मेबी: 'maybe',
  थैंक: 'thank',
  यू: 'you',
};
// Looked up in one written form: the dot below and the nasal marks can arrive written two ways.
const WORDS: Record<string, string> = Object.fromEntries(
  Object.entries(KNOWN).map(([word, roman]) => [word.normalize('NFC'), roman]),
);
// And without the dot below (फ़ोन and फोन are the same word to a listener).
const noNukta = (w: string) => w.normalize('NFD').replace(/\u093C/g, '').normalize('NFC');
const WORDS_PLAIN: Record<string, string> = Object.fromEntries(
  Object.entries(WORDS).map(([word, roman]) => [noNukta(word), roman]),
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
  const known = WORDS[word] ?? WORDS_PLAIN[noNukta(word)];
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
