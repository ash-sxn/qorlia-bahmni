/**
 * Checks a medicine line written by the AI tidy against what the doctor actually
 * said. The tidy may only rewrite; anything on the line that cannot be found in the
 * part of the dictation about that medicine is reported, so the doctor looks at it.
 */
import { KNOWN_MEDICINE_NAMES } from './hindiMedicine';
import { ALLERGY_GROUPS, MedicineLine } from './parseDictation';

export type UnsupportedPart =
  | 'name'
  | 'strength'
  | 'how_often'
  | 'how_long'
  | 'when';

const NUMBER_WORDS: Record<string, string[]> = {
  '1': ['one', 'ek', 'एक', 'once'],
  '2': ['two', 'do', 'दो', 'twice'],
  '3': ['three', 'teen', 'तीन', 'thrice'],
  '4': ['four', 'char', 'chaar', 'चार'],
  '5': ['five', 'paanch', 'panch', 'पांच', 'पाँच'],
  '6': ['six', 'chhe', 'che', 'chah', 'छह', 'छः'],
  '7': ['seven', 'saat', 'सात'],
  '8': ['eight', 'aath', 'आठ'],
  '9': ['nine', 'nau', 'नौ'],
  '10': ['ten', 'das', 'दस'],
  '14': ['fourteen', 'chaudah', 'चौदह'],
  '15': ['fifteen', 'pandrah', 'पंद्रह'],
  '20': ['twenty', 'bees', 'बीस'],
  '30': ['thirty', 'tees', 'तीस'],
};

const WHEN_WORDS: Record<string, RegExp> = {
  after_food:
    /after (food|meals?|breakfast|lunch|dinner)|khane ke baad|khana khane ke baad|nashte ke baad|naashte ke baad|खाने के बाद/iu,
  before_food:
    /before (food|meals?|breakfast|lunch|dinner)|khane se pehle|naashte se pehle|nashte se pehle|खाने से पहले/iu,
  empty_stomach: /empty stomach|khali pet|खाली पेट/iu,
};

// The stretch is compared as words, so a spoken 1-0-1 reads "1 0 1" here.
const HOW_OFTEN_WORDS =
  /\b\d+ \d+ \d+\b|\b(od|bd|bid|tds|tid|qid|hs|sos|stat)\b|once|twice|thrice|times|daily|morning|afternoon|evening|night|bedtime|needed|subah|shaam|sham|dopahar|raat|baar|roz|jab|zarurat|turant|सुबह|शाम|रात|बार|रोज़|रोज/iu;

const DURATION_WORDS =
  /days?|weeks?|months?|din|hafte|hafta|mahine|mahina|दिन|हफ्ते|महीने/iu;

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const distance = (a: string, b: string) => {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        previous + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      previous = current;
    }
  }
  return row[b.length];
};

/** Where in the dictation a name was said, allowing small speech-recognition slips. */
const findName = (name: string, said: string[]) => {
  const target = words(name).join('');
  if (!target) return -1;
  const allowed = Math.max(1, Math.floor(target.length / 4));
  // The closest match wins, so "90 metformin" does not beat "metformin".
  let best = { index: -1, cost: allowed + 1 };
  for (let index = 0; index < said.length; index++) {
    for (const span of [1, 2, 3]) {
      const cost = distance(said.slice(index, index + span).join(''), target);
      if (cost < best.cost) best = { index, cost };
    }
  }
  return best.index;
};

const hasNumber = (value: string, segment: string[]) =>
  segment.some(
    (word) =>
      word === value ||
      word.replace(/\D/g, '') === value ||
      (NUMBER_WORDS[value] ?? []).includes(word),
  );

/**
 * Compares each medicine line with the stretch of the dictation that starts where
 * that medicine was named and ends at the next medicine or the end of the sentence.
 */
export const checkAgainstDictation = (
  medicines: MedicineLine[],
  dictation: string,
): UnsupportedPart[][] => {
  const said = words(dictation);
  const starts = medicines.map(({ name }) => findName(name, said));
  // Sentence ends, as word positions, so a stretch does not run into the advice.
  const sentenceEnds: number[] = [];
  let position = 0;
  for (const piece of dictation.toLowerCase().split(/([.।\n])/u)) {
    if (/^[.।\n]$/u.test(piece)) sentenceEnds.push(position);
    else position += words(piece).length;
  }

  return medicines.map((medicine, index) => {
    const start = starts[index];
    if (start < 0) return ['name'];
    const end = Math.min(
      ...starts.filter((other) => other > start),
      ...sentenceEnds.filter((stop) => stop > start),
      said.length,
    );
    const segment = said.slice(start, end);
    const stretch = segment.join(' ');
    const problems: UnsupportedPart[] = [];

    const strength = medicine.strength?.match(/\d+(?:\.\d+)?/)?.[0];
    if (strength && !hasNumber(strength.replace(/\.0+$/, ''), segment)) {
      problems.push('strength');
    }
    if (
      (medicine.pattern || medicine.frequency) &&
      !HOW_OFTEN_WORDS.test(stretch)
    ) {
      problems.push('how_often');
    }
    if (
      medicine.duration &&
      (!DURATION_WORDS.test(stretch) ||
        !hasNumber(String(medicine.duration.count), segment))
    ) {
      problems.push('how_long');
    }
    if (medicine.timing && !WHEN_WORDS[medicine.timing].test(stretch)) {
      problems.push('when');
    }
    return problems;
  });
};

/**
 * Whether the diagnosis written by the AI tidy was named in the dictation: at least
 * one of its longer words must have been said. A diagnosis worked out from the
 * complaints or the medicines fails this check.
 */
export const diagnosisWasSaid = (diagnosis: string, dictation: string) => {
  const said = words(dictation);
  const named = words(diagnosis).filter((word) => word.length >= 4);
  if (named.length === 0) return true;
  return named.some((word) => findName(word, said) >= 0);
};

// Medicine names the reader knows, as single words, for spotting a medicine written
// into the complaints, findings or advice.
const MEDICINE_WORDS = new Set(
  [...KNOWN_MEDICINE_NAMES, ...Object.keys(ALLERGY_GROUPS)]
    .map((name) => name.split(' ')[0].toLowerCase())
    .filter((word) => word.length >= 4),
);
const FORM_THEN_NAME =
  /(?:^|[^\p{L}])(?:tab|tablet|cap|capsule|syp|syrup|inj|injection|oint|ointment|drops?)\.?\s+(\p{L}[\p{L}\p{N}-]{2,})/giu;

/**
 * Medicines named in a note section (complaints, findings or advice) that were not in
 * what the doctor said: a known medicine name, or any word after a form word such as
 * "Tab". The AI tidy may only rewrite, so these are for the doctor to check.
 */
export const medicinesNotSaid = (section: string, dictation: string) => {
  const said = words(dictation);
  const named = new Map<string, string>();
  for (const match of section.matchAll(FORM_THEN_NAME)) {
    named.set(match[1].toLowerCase(), match[1]);
  }
  for (const word of section.split(/[^\p{L}\p{N}]+/u)) {
    if (MEDICINE_WORDS.has(word.toLowerCase())) {
      named.set(word.toLowerCase(), word);
    }
  }
  return [...named.values()].filter((name) => findName(name, said) < 0);
};
