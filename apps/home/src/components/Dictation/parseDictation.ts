import {
  hasDevanagari,
  KNOWN_MEDICINE_NAMES,
  normaliseHindiMedicineLine,
} from './hindiMedicine';

/**
 * Turns a doctor's typed shorthand into a draft note and prescription. It runs in the
 * browser and follows fixed rules: it understands common Indian prescription shorthand,
 * and anything it cannot read is listed for the doctor instead of being guessed.
 *
 * A line that looks complete but is wrong is the danger, because the print and the
 * saved note are made from the fields read here. So when a line says two different
 * things (two frequencies, a dose that changes part way, a stop instruction), the
 * field is left empty, the words are kept in `instructions`, and the line is flagged.
 */

export const NOTE_SECTIONS = [
  'complaints',
  'findings',
  'diagnosis',
  'advice',
] as const;
export type NoteSection = (typeof NOTE_SECTIONS)[number];
type Section = NoteSection | 'medicines';

export const FREQUENCIES = [
  'OD',
  'BD',
  'TDS',
  'QID',
  'HS',
  'SOS',
  'STAT',
] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export const TIMINGS = ['after_food', 'before_food', 'empty_stomach'] as const;
export type Timing = (typeof TIMINGS)[number];

export type DurationUnit = 'day' | 'week' | 'month';

/**
 * Doses through the day as written: morning, afternoon and night (["1", "0", "1"]),
 * or morning, afternoon, evening and night when four are given.
 */
export type DosePattern = readonly string[];

/** Why a line needs the doctor's eye. */
export type CheckPart =
  /** Not given at all. */
  | 'how_often'
  | 'how_long'
  /** Given more than once with different values, or as a range. */
  | 'unclear_how_often'
  | 'unclear_how_long'
  | 'unclear_when'
  | 'unclear_strength'
  | 'unclear_dose'
  /** A number written as a word that the reader did not turn into a strength or dose. */
  | 'number_words'
  /** The dose or schedule changes part way ("then", taper). */
  | 'changes'
  /** The line says to stop, hold or avoid the medicine. */
  | 'stop'
  /** The line may name more than one medicine. */
  | 'split';

export interface MedicineLine {
  /** The line as the doctor typed it. */
  raw: string;
  form: string | null;
  name: string;
  strength: string | null;
  pattern: DosePattern | null;
  frequency: Frequency | null;
  duration: { count: number; unit: DurationUnit } | null;
  timing: Timing | null;
  /** How much to take each time ("5 ml", "2 drops") when the line gives it apart from the strength. */
  dose?: string;
  /** Words on the line not read into a field above. Kept so nothing is dropped from the print. */
  instructions?: string;
  /** The line tells the patient to stop, hold or avoid this medicine. */
  stop?: true;
  /** What a prescription needs but this line does not say clearly. */
  missing: CheckPart[];
}

export interface DictationDraft {
  sections: Record<NoteSection, string>;
  medicines: MedicineLine[];
  /** Lines under the medicines heading that do not read as a medicine. */
  unread: string[];
}

// A heading starts a line and is followed by a colon or a dash, or by a space for the
// short forms doctors write without one (C/o, O/E, Rx, Dx, Adv).
const HEADINGS: [string[], Section][] = [
  [
    [
      'chief complaints',
      'presenting complaints',
      'complaints',
      'complaint',
      'history',
      'c/o',
      'शिकायत',
      'शिकायतें',
      'तकलीफ',
    ],
    'complaints',
  ],
  [
    [
      'on examination',
      'examination',
      'findings',
      'vitals',
      'o/e',
      'जांच',
      'जाँच',
    ],
    'findings',
  ],
  [
    ['provisional diagnosis', 'diagnosis', 'impression', 'dx', 'imp', 'निदान'],
    'diagnosis',
  ],
  [
    [
      'medicines',
      'medications',
      'prescription',
      'rx',
      'दवाइयाँ',
      'दवाइयां',
      'दवाई',
      'दवा',
    ],
    'medicines',
  ],
  [
    [
      'investigations',
      'follow up',
      'follow-up',
      'advice',
      'adv',
      'plan',
      'सलाह',
    ],
    'advice',
  ],
];
const SHORT_FORMS = new Set(['c/o', 'o/e', 'rx', 'dx', 'adv', 'imp']);

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const HEADING_PATTERNS = HEADINGS.flatMap(([words, section]) =>
  words.map((word) => ({
    section,
    pattern: new RegExp(
      `^${escape(word)}(?:\\s*[:\\-–]\\s*|${SHORT_FORMS.has(word) ? '\\s+' : '(?!)'}|\\s*$)`,
      'i',
    ),
  })),
);

const readHeading = (
  line: string,
): { section: Section; rest: string } | null => {
  for (const { section, pattern } of HEADING_PATTERNS) {
    const match = pattern.exec(line);
    if (match) {
      return { section, rest: line.slice(match[0].length).trim() };
    }
  }
  return null;
};

const FORMS: Record<string, string> = {
  tab: 'Tablet',
  tablet: 'Tablet',
  cap: 'Capsule',
  capsule: 'Capsule',
  syp: 'Syrup',
  syrup: 'Syrup',
  susp: 'Suspension',
  inj: 'Injection',
  injection: 'Injection',
  oint: 'Ointment',
  ointment: 'Ointment',
  cream: 'Cream',
  gel: 'Gel',
  drop: 'Drops',
  drops: 'Drops',
  inhaler: 'Inhaler',
  sachet: 'Sachet',
  powder: 'Powder',
};
const HINDI_FORMS = [
  'गोली',
  'टैबलेट',
  'टेबलेट',
  'टेबलट',
  'कैप्सूल',
  'सिरप',
  'इंजेक्शन',
  'ड्रॉप',
];

// Text after a match must end there: a space, punctuation or the end of the line.
// JavaScript's \b does not work next to Devanagari letters, so this is spelt out.
const END = '(?=$|[\\s,.;:)\\]।])';
const START = '(^|[\\s(,])';
const DOSE = '(?:\\d+(?:\\.\\d+)?|\\d\\/\\d|½)';

// Every amount with a unit. Which of them is the strength and which the dose is
// decided afterwards. "250 mg per 5 ml" is one strength: a syrup's concentration.
const AMOUNT = new RegExp(
  `${START}(${DOSE})\\s?(mcg|mg|µg|ug|gm|g|ml|iu|units?|u|%|tsp|teaspoons?|tablespoons?|tbsp|drops?|puffs?|tabs?|tablets?|caps?|capsules?|sachets?|cups?|कप)(?:\\s?(?:\\/|per)\\s?(\\d+(?:\\.\\d+)?)?\\s?ml)?${END}`,
  'giu',
);
const STRENGTH_UNITS = new Set(['mcg', 'mg', 'g', '%']);
const VOLUME_UNITS = new Set(['ml', 'iu', 'units']);
// A unit word with no number the reader could take with it.
const UNIT_WORD =
  /(^|\s)(mcg|mg|ml|iu|units?|tsp|teaspoons?|tablespoons?|tbsp|drops?|puffs?|chammach|chamach|chamch|boond|चम्मच|बूंद|बूँद|कप)(?=$|[\s,.;:)\]।-])/giu;

// Doses through the day. The left edge must be a space, so "1-0-0-1" is never read
// from its "0-0-1" end.
const PATTERN = new RegExp(
  `${START}(${DOSE})\\s?[-+]\\s?(${DOSE})\\s?[-+]\\s?(${DOSE})(?:\\s?[-+]\\s?(${DOSE}))?${END}`,
  'g',
);
const FREQUENCY_WORDS: [RegExp, Frequency][] = [
  [new RegExp(`(?:^|\\s)(?:od|once (?:a |daily|a day))${END}`, 'gi'), 'OD'],
  [
    new RegExp(`(?:^|\\s)(?:bd|bid|twice (?:a |daily|a day))${END}`, 'gi'),
    'BD',
  ],
  [
    new RegExp(
      `(?:^|\\s)(?:tds|tid|thrice (?:a |daily|a day)|three times (?:a day|daily))${END}`,
      'gi',
    ),
    'TDS',
  ],
  [
    new RegExp(`(?:^|\\s)(?:qid|four times (?:a day|daily))${END}`, 'gi'),
    'QID',
  ],
  [new RegExp(`(?:^|\\s)(?:hs|at bedtime|at night)${END}`, 'gi'), 'HS'],
  [
    new RegExp(`(?:^|\\s)(?:sos|prn|when needed|if needed)${END}`, 'gi'),
    'SOS',
  ],
  [new RegExp(`(?:^|\\s)stat${END}`, 'gi'), 'STAT'],
];
// Words that change how often in a way the frequency codes cannot hold.
const SCHEDULE_WORDS = new RegExp(
  `(?:^|\\s)(?:weekly|fortnightly|monthly|(?:once|twice|thrice|\\d+ times) (?:a|per|in a) (?:week|month)|alternate days?|every (?:other )?\\S+|except \\S+|q\\.?\\d+h|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)${END}`,
  'gi',
);
// A dose or schedule that changes part way: a taper, or one schedule after another.
const CHANGE_WORDS = new RegExp(
  `(?:^|\\s)(?:then|followed by|thereafter|after that|taper(?:ing)?|phir|फिर|उसके बाद)${END}`,
  'giu',
);
const DURATION_UNITS =
  'days?|d|din|दिन|weeks?|wks?|w|hafta|hafte|months?|mo|mahina|mahine|महीने|महीना';
const DURATION = new RegExp(
  `(?:^|\\s)(?:x|×|for)?\\s*(\\d+)\\s*(${DURATION_UNITS})${END}`,
  'giu',
);
const NUMBER_WORD =
  'zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakh|ek|do|teen|char|chaar|paanch|panch|sau|hazaar|hazar';
// "3-5 days", "two to three days": a range is for the doctor to settle.
const DURATION_RANGE = new RegExp(
  `(?:^|\\s)(?:x|×|for)?\\s*(?:\\d+|${NUMBER_WORD})\\s*(?:-|–|to|or|se)\\s*(?:\\d+|${NUMBER_WORD})\\s*(?:${DURATION_UNITS})${END}`,
  'giu',
);
const NUMBER_WORDS = new RegExp(`(?:^|\\s)(?:${NUMBER_WORD}|half)${END}`, 'i');
const TIMING_WORDS: [RegExp, Timing][] = [
  [
    new RegExp(
      `(?:^|\\s)(?:after food|after meals?|af|pc|p\\/c|p\\.c\\.|khana khane ke baad|khane ke baad|खाने के बाद)${END}`,
      'giu',
    ),
    'after_food',
  ],
  [
    new RegExp(
      `(?:^|\\s)(?:before food|before meals?|bf|ac|a\\/c|a\\.c\\.|khane se pehle|khane se pahle|खाने से पहले)${END}`,
      'giu',
    ),
    'before_food',
  ],
  [
    new RegExp(`(?:^|\\s)(?:empty stomach|khali pet|खाली पेट)${END}`, 'giu'),
    'empty_stomach',
  ],
];
// OD, OS and OU are the right eye, left eye and both eyes on an eye or ear drop.
const EYE_SIDE = new RegExp(`(?:^|\\s)(?:od|os|ou)${END}`, 'gi');
const EYE_OR_EAR = new RegExp(
  `(?:^|\\s)(?:eyes?|ears?|ophthalmic|otic|e\\/d)${END}`,
  'i',
);
const NOT_EYE = /nasal|nose|nostril|oral/i;
const STOP_WORDS = new RegExp(
  `(^no|(?:^|\\s|[-–(,])\\s*(?:stop(?:ped)?|discontinue[d]?|withhold|hold|omit|avoid|बंद(?: करें| करो| कर दें)?|band (?:karein|karo|kar do)))${END}`,
  'iu',
);

const unitOf = (word: string): DurationUnit => {
  const lower = word.toLowerCase();
  if (/^(w|wk|wks|week|weeks|hafta|hafte)$/.test(lower)) return 'week';
  if (/^(mo|month|months|mahina|mahine|महीने|महीना)$/.test(lower))
    return 'month';
  return 'day';
};

interface Found<T> {
  value: T;
  start: number;
  end: number;
}

/** Every match of a global pattern. `lead` skips a captured leading space or bracket. */
const findAll = <T>(
  text: string,
  pattern: RegExp,
  value: (match: RegExpMatchArray) => T,
  lead = false,
): Found<T>[] =>
  [...text.matchAll(pattern)].map((match) => ({
    value: value(match),
    start: match.index! + (lead ? match[1].length : 0),
    end: match.index! + match[0].length,
  }));

const findRules = <T>(text: string, rules: [RegExp, T][]) =>
  rules
    .flatMap(([pattern, value]) => findAll(text, pattern, () => value))
    .sort((a, b) => a.start - b.start);

const overlaps = (
  item: { start: number; end: number },
  spans: { start: number; end: number }[],
) => spans.some(({ start, end }) => item.start < end && start < item.end);

const distinct = <T>(items: Found<T>[], key: (value: T) => string) =>
  new Set(items.map(({ value }) => key(value))).size;

// Words that start the dose or instructions rather than continue the name
// ("ORS sachet one litre", "Dolo 650 subah shaam").
const NAME_STOPS = new Set([
  ...Object.keys(FORMS),
  'per',
  'zero',
  'half',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'ek',
  'do',
  'teen',
  'char',
  'paanch',
  'aadha',
  'before',
  'after',
  'at',
  'every',
  'once',
  'twice',
  'thrice',
  'daily',
  'weekly',
  'morning',
  'afternoon',
  'evening',
  'night',
  'bedtime',
  'till',
  'until',
  'continue',
  'if',
  'when',
  'may',
  'then',
  'on',
  'except',
  'max',
  'each',
  'for',
  'local',
  'subah',
  'shaam',
  'sham',
  'dopahar',
  'raat',
  'roz',
  'rozana',
  'din',
  'baar',
  'khali',
  'khane',
  'khana',
  'jab',
  'zarurat',
  'har',
  'bbf',
  'abf',
  'empty',
]);

/** Splits the words before the first dose into the name and what follows it. Nothing is dropped. */
const splitName = (text: string) => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const stop = words.findIndex(
    (word, index) =>
      index > 0 &&
      (NAME_STOPS.has(word.toLowerCase().replace(/[.,;:]+$/, '')) ||
        // A Hindi instruction after a name the reader turned into English.
        hasDevanagari(word) !== hasDevanagari(words[0])),
  );
  if (stop === -1) return { name: words.join(' '), after: '' };
  return {
    name: words.slice(0, stop).join(' '),
    after: words.slice(stop).join(' '),
  };
};

const clean = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .replace(/(^|\s)[,.;:\-–।]+(?=\s|$)/g, '$1')
    .replace(/^[\s,.;:\-–।]+|[\s,;:\-–]+$/g, '')
    .replace(/\s+([,.;:।])/g, '$1')
    .trim();

const unitName = (unit: string) => {
  const lower = unit.toLowerCase();
  if (lower === 'µg' || lower === 'ug') return 'mcg';
  if (lower === 'gm') return 'g';
  if (lower === 'u' || lower === 'unit' || lower === 'units') return 'units';
  return lower;
};

const KNOWN_WORDS = new Set(
  KNOWN_MEDICINE_NAMES.map((name) => name.split(' ')[0].toLowerCase()).filter(
    (word) => word.length >= 4,
  ),
);

// How many times of day each code takes, to check a pattern against a code.
const PATTERN_COUNTS: Partial<Record<Frequency, number>> = {
  OD: 1,
  HS: 1,
  BD: 2,
  TDS: 3,
  QID: 4,
};
const agrees = (pattern: DosePattern, frequency: Frequency) => {
  const taken = pattern.filter((dose) => !/^0+(?:\.0+)?$/.test(dose));
  if (PATTERN_COUNTS[frequency] !== taken.length) return false;
  if (frequency === 'HS') return !/^0+$/.test(pattern[pattern.length - 1]);
  return true;
};

/** Reads one prescription line. Returns null when the line names no medicine at all. */
export const parseMedicineLine = (line: string): MedicineLine | null => {
  const raw = line.trim();
  let text = normaliseHindiMedicineLine(raw).replace(
    /^(?:\d+[.)]|[-•*])\s*/,
    '',
  );
  const missing: CheckPart[] = [];
  const flag = (part: CheckPart) => {
    if (!missing.includes(part)) missing.push(part);
  };

  // "Stop metformin", "No antibiotics", "STOPPED": never an active prescription.
  const stop = STOP_WORDS.test(text);
  if (stop) {
    text = text.replace(new RegExp(STOP_WORDS.source, 'giu'), ' ').trim();
    flag('stop');
  }

  const [firstWord = '', ...others] = text.split(/\s+/);
  let form: string | null =
    FORMS[firstWord.toLowerCase().replace(/\.$/, '')] ?? null;
  const rest = form ? others.join(' ') : text;
  const eyeOrEar =
    EYE_OR_EAR.test(rest) || (form === 'Drops' && !NOT_EYE.test(rest));

  // Everything the line says, wherever it says it.
  const amounts = findAll(
    rest,
    AMOUNT,
    (match) => ({
      count: match[2],
      unit: unitName(match[3]),
      per: /(?:\/|per)\s?[\d.]*\s?ml$/i.test(match[0]),
      perMl: match[4],
    }),
    true,
  );
  const patterns = findAll(
    rest,
    PATTERN,
    (match) =>
      [match[2], match[3], match[4], match[5]].filter(
        (dose): dose is string => dose !== undefined,
      ),
    true,
  );
  const eyeSides = eyeOrEar
    ? findAll(rest, EYE_SIDE, (match) => match[0].trim())
    : [];
  const frequencies = findRules(rest, FREQUENCY_WORDS).filter(
    (found) => !overlaps(found, eyeSides),
  );
  const ranges = findAll(rest, DURATION_RANGE, (match) => match[0]);
  const durations = findAll(rest, DURATION, (match) => ({
    count: Number(match[1]),
    unit: unitOf(match[2]),
  })).filter((found) => !overlaps(found, ranges));
  const timings = findRules(rest, TIMING_WORDS);
  const schedules = findAll(rest, SCHEDULE_WORDS, (match) => match[0]);
  const changes = findAll(rest, CHANGE_WORDS, (match) => match[0]);

  // Strength: mg, mcg, g, % or a concentration. Without one, the first ml or unit
  // amount is the strength, as in "Syp Ascoril 10 ml" or "Insulin 10 units".
  type Amount = (typeof amounts)[number];
  const isStrength = ({ value }: Amount) =>
    STRENGTH_UNITS.has(value.unit) || value.per;
  let strengths = amounts.filter(isStrength);
  let doses = amounts.filter((amount) => !isStrength(amount));
  if (strengths.length === 0) {
    const volume = doses.find(({ value }) => VOLUME_UNITS.has(value.unit));
    if (volume) {
      strengths = [volume];
      doses = doses.filter((amount) => amount !== volume);
    }
  }
  const amountText = ({ value }: Amount) =>
    `${value.count} ${value.unit}${value.per ? `/${value.perMl ? `${value.perMl} ` : ''}ml` : ''}`;
  const accepted: { start: number; end: number }[] = [];
  const accept = <T>(items: Found<T>[]) => {
    accepted.push(...items);
    return items[0]?.value ?? null;
  };

  let strength: string | null = null;
  if (new Set(strengths.map(amountText)).size > 1) {
    flag('unclear_strength');
  } else if (strengths.length) {
    strength = amountText(strengths[0]);
    accept(strengths);
  }
  let dose: string | undefined;
  if (new Set(doses.map(amountText)).size > 1) {
    flag('unclear_dose');
  } else if (doses.length) {
    dose = amountText(doses[0]);
    accept(doses);
  }

  // How often, how long and when. More than one different answer, a schedule the
  // codes cannot hold, or a change part way leaves the field empty and flags it.
  let pattern: DosePattern | null = null;
  let frequency: Frequency | null = null;
  let duration: MedicineLine['duration'] = null;
  if (changes.length) {
    flag('changes');
  } else {
    const oftenUnclear =
      schedules.length > 0 ||
      distinct(patterns, (value) => value.join('-')) > 1 ||
      distinct(frequencies, String) > 1 ||
      (patterns.length > 0 &&
        frequencies.length > 0 &&
        !agrees(patterns[0].value, frequencies[0].value));
    if (oftenUnclear) {
      flag('unclear_how_often');
    } else {
      pattern = accept(patterns);
      frequency = accept(frequencies);
    }
    if (
      ranges.length ||
      distinct(durations, (value) => `${value.count} ${value.unit}`) > 1
    ) {
      flag('unclear_how_long');
    } else {
      duration = accept(durations);
    }
  }
  let timing: Timing | null = null;
  if (distinct(timings, String) > 1) flag('unclear_when');
  else timing = accept(timings);

  // Unit words with no number the reader could take, such as "five hundred mg".
  const looseUnits = [...rest.matchAll(UNIT_WORD)].filter((match) => {
    const start = match.index! + match[1].length;
    if (overlaps({ start, end: start + 1 }, amounts)) return false;
    // "Eye drops" names the form; "two drops" is a dose the reader could not take.
    if (/^drops?$/i.test(match[2])) {
      const before = rest.slice(0, start).trim().split(/\s+/).pop() ?? '';
      return new RegExp(`^(?:${NUMBER_WORD}|half)$`, 'i').test(before);
    }
    return true;
  });
  // A loose unit and the number just before it are not part of the name.
  const looseStarts = looseUnits.map((match) => {
    const start = match.index! + match[1].length;
    const before = /\S+\s*$/.exec(rest.slice(0, start));
    return before && /\d/.test(before[0]) ? before.index : start;
  });

  // The name is whatever comes before the first dose, strength or instruction.
  const cut = Math.min(
    ...looseStarts,
    ...[
      amounts,
      patterns,
      frequencies,
      eyeSides,
      ranges,
      durations,
      timings,
      schedules,
      changes,
    ].flatMap((items) => items.map(({ start }) => start)),
    rest.length,
  );
  const split = splitName(rest.slice(0, cut).replace(/[\s,;:-]+$/, ''));
  const name = split.name.replace(/[\s,;:-]+$/, '');
  if (!name || !/\p{L}/u.test(name)) {
    return null;
  }
  let after = split.after;
  const afterForm =
    FORMS[after.split(' ')[0].toLowerCase().replace(/\.$/, '')];
  if (afterForm && !form) {
    form = afterForm;
    after = after.split(' ').slice(1).join(' ');
  }

  // Whatever was not read into a field stays with the line.
  const tail = [...rest]
    .map((char, index) =>
      index >= cut &&
      !accepted.some(({ start, end }) => index >= start && index < end)
        ? char
        : ' ',
    )
    .join('');
  const instructions = clean(`${after} ${clean(tail)}`);

  if (NUMBER_WORDS.test(`${after} ${tail}`)) flag('number_words');
  for (const match of looseUnits) {
    flag(/^(mcg|mg)$/i.test(match[2]) ? 'unclear_strength' : 'unclear_dose');
  }
  const tailWords = instructions.toLowerCase().split(/[^\p{L}]+/u);
  if (
    tailWords.some((word) => FORMS[word] || KNOWN_WORDS.has(word)) ||
    HINDI_FORMS.some((word) => instructions.includes(word))
  ) {
    flag('split');
  }

  if (!stop) {
    const oftenFlagged =
      missing.includes('unclear_how_often') || missing.includes('changes');
    if (!pattern && !frequency && !oftenFlagged) missing.unshift('how_often');
    const needsDuration = frequency !== 'SOS' && frequency !== 'STAT';
    if (
      !duration &&
      needsDuration &&
      !missing.includes('unclear_how_long') &&
      !missing.includes('changes')
    ) {
      missing.splice(missing.includes('how_often') ? 1 : 0, 0, 'how_long');
    }
  }

  return {
    raw,
    form,
    name,
    strength,
    pattern,
    frequency,
    duration,
    timing,
    ...(dose ? { dose } : {}),
    ...(instructions ? { instructions } : {}),
    ...(stop ? { stop: true as const } : {}),
    missing,
  };
};

const FORM_AHEAD = `(?=(?:${[...Object.keys(FORMS), ...HINDI_FORMS].join('|')})\\.?(?:\\s|$))`;
// A semicolon always ends a medicine. A comma, full stop, "and" or "+" does when the
// next word is a form word, as in "Tab Dolo 650 TDS x 3 days, Tab Cetzine 10 mg HS".
const BETWEEN_MEDICINES = new RegExp(
  `\\s*;\\s*|(?:\\s*[,.।]\\s*|\\s+(?:and|aur|और|\\+|&)\\s+)${FORM_AHEAD}`,
  'iu',
);

/** Splits a line that holds more than one medicine into one line per medicine. */
export const splitMedicineLine = (line: string): string[] => {
  const text = line.trim().replace(/^(?:\d+[.)]|[-•*])\s*/, '');
  const pieces = text
    .split(BETWEEN_MEDICINES)
    .map((piece) => piece.trim())
    .filter(Boolean);
  return pieces.length > 1 ? pieces : [line.trim()];
};

/**
 * Splits the dictation by its headings. Text before the first heading counts as
 * complaints, because that is how most dictations begin.
 */
export const parseDictation = (dictation: string): DictationDraft => {
  const collected: Record<Section, string[]> = {
    complaints: [],
    findings: [],
    diagnosis: [],
    medicines: [],
    advice: [],
  };
  let current: Section = 'complaints';

  for (const rawLine of dictation.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = readHeading(line);
    if (heading) {
      current = heading.section;
      if (heading.rest) collected[current].push(heading.rest);
    } else {
      collected[current].push(line);
    }
  }

  const medicines: MedicineLine[] = [];
  const unread: string[] = [];
  for (const line of collected.medicines.flatMap(splitMedicineLine)) {
    const medicine = parseMedicineLine(line);
    if (medicine) medicines.push(medicine);
    else unread.push(line);
  }

  return {
    sections: Object.fromEntries(
      NOTE_SECTIONS.map((section) => [section, collected[section].join('\n')]),
    ) as Record<NoteSection, string>,
    medicines,
    unread,
  };
};

const SULFA = [
  'sulfamethoxazole',
  'trimethoprim',
  'cotrimoxazole',
  'sulfonamide',
  'sulfa',
  'sulpha',
];
const PARACETAMOL = ['paracetamol', 'acetaminophen'];
/**
 * A short list of common Indian brands and generics, and the drug or group each
 * belongs to. It only helps the allergy prompt; it is far from complete.
 */
export const ALLERGY_GROUPS: Record<string, readonly string[]> = {
  augmentin: ['amoxicillin', 'amoxycillin', 'clavulanate', 'penicillin'],
  amoxyclav: ['amoxicillin', 'amoxycillin', 'clavulanate', 'penicillin'],
  amoxicillin: ['amoxycillin', 'penicillin'],
  amoxycillin: ['amoxicillin', 'penicillin'],
  ampicillin: ['penicillin'],
  cloxacillin: ['penicillin'],
  brufen: ['ibuprofen', 'nsaid'],
  ibuprofen: ['nsaid'],
  combiflam: ['ibuprofen', 'nsaid', ...PARACETAMOL],
  diclofenac: ['nsaid'],
  voveran: ['diclofenac', 'nsaid'],
  aceclofenac: ['nsaid'],
  septran: SULFA,
  bactrim: SULFA,
  cotrimoxazole: SULFA,
  disprin: ['aspirin', 'nsaid'],
  ecosprin: ['aspirin', 'nsaid'],
  aspirin: ['nsaid'],
  dolo: PARACETAMOL,
  calpol: PARACETAMOL,
  crocin: PARACETAMOL,
  paracetamol: ['acetaminophen'],
};

export interface AllergyMatch {
  allergy: string;
  /** True when the allergy is named in the medicine; false when only the brand list links them. */
  direct: boolean;
}

/**
 * Recorded allergies that the medicine's name, or the drug group of a known brand,
 * points to. A prompt to check, not a safety check: most brands are not on the list.
 */
export const allergyMatchDetails = (
  medicine: MedicineLine,
  allergies: readonly string[],
): AllergyMatch[] => {
  const name = medicine.name.toLowerCase();
  const groups = name
    .split(/[^\p{L}]+/u)
    .flatMap((word) => ALLERGY_GROUPS[word] ?? []);
  return allergies.flatMap((allergy) => {
    const word = allergy.trim().toLowerCase();
    if (word.length < 3) return [];
    if (name.includes(word)) return [{ allergy, direct: true }];
    const linked = groups.some(
      (group) =>
        word.includes(group) || (word.length >= 4 && group.includes(word)),
    );
    return linked ? [{ allergy, direct: false }] : [];
  });
};

/** The recorded allergies a medicine may match. See allergyMatchDetails. */
export const allergyMatches = (
  medicine: MedicineLine,
  allergies: readonly string[],
): string[] =>
  allergyMatchDetails(medicine, allergies).map(({ allergy }) => allergy);


/** An example in the format the page understands. Made up; no real patient. */
export const EXAMPLE_DICTATION = `C/o fever and body ache for 3 days, mild cough
O/E: Temp 101 F, pulse 96, BP 124/80, throat congested, chest clear
Dx: Acute viral fever with pharyngitis
Rx:
1. Tab Paracetamol 650 mg 1-1-1 x 3 days after food
2. Tab Cetirizine 10 mg 0-0-1 x 5 days
3. Syp Ascoril 10 ml TDS for 5 days
4. Tab Ondansetron 4 mg SOS
Adv: Plenty of oral fluids, rest. CBC if fever continues after 3 days. Review after 5 days.`;
