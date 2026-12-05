import {
  allergyMatchDetails,
  allergyMatches,
  EXAMPLE_DICTATION,
  parseDictation,
  parseMedicineLine,
} from '../parseDictation';
import { formatSpokenText } from '../spokenDictation';

const medicinesOf = (lines: string) =>
  parseDictation(`Rx:\n${lines}`).medicines;

describe('parseMedicineLine', () => {
  it('reads form, name, strength, dose pattern, duration and timing', () => {
    expect(
      parseMedicineLine('1. Tab Paracetamol 650 mg 1-0-1 x 5 days after food'),
    ).toEqual({
      raw: '1. Tab Paracetamol 650 mg 1-0-1 x 5 days after food',
      form: 'Tablet',
      name: 'Paracetamol',
      strength: '650 mg',
      pattern: ['1', '0', '1'],
      frequency: null,
      duration: { count: 5, unit: 'day' },
      timing: 'after_food',
      missing: [],
    });
  });

  it.each([
    ['Syp Ascoril 10 ml TDS for 5 days', 'TDS', { count: 5, unit: 'day' }],
    [
      'Cap Omeprazole 20 mg OD x 2 weeks before food',
      'OD',
      { count: 2, unit: 'week' },
    ],
    ['Tab Metformin 500 mg BD for 1 month', 'BD', { count: 1, unit: 'month' }],
    [
      'Tab Amlodipine 5 mg once a day 30 days',
      'OD',
      { count: 30, unit: 'day' },
    ],
    ['Tab Cetirizine 10 mg HS 5 दिन', 'HS', { count: 5, unit: 'day' }],
  ])('reads the frequency and duration of %j', (line, frequency, duration) => {
    expect(parseMedicineLine(line)).toMatchObject({
      frequency,
      duration,
      missing: [],
    });
  });

  it('reads half-tablet patterns', () => {
    expect(
      parseMedicineLine('Tab Propranolol 40 mg 1/2-0-1/2 x 1 month')?.pattern,
    ).toEqual(['1/2', '0', '1/2']);
  });

  it('needs no duration for a when-needed or one-off medicine', () => {
    expect(parseMedicineLine('Tab Ondansetron 4 mg SOS')).toMatchObject({
      name: 'Ondansetron',
      frequency: 'SOS',
      missing: [],
    });
    expect(parseMedicineLine('Inj Diclofenac 75 mg stat')?.missing).toEqual([]);
  });

  it('says what is missing instead of guessing', () => {
    expect(parseMedicineLine('Tab Azithromycin 500 mg')).toMatchObject({
      name: 'Azithromycin',
      missing: ['how_often', 'how_long'],
    });
    expect(parseMedicineLine('Tab Azithromycin 500 mg OD')?.missing).toEqual([
      'how_long',
    ]);
  });

  it('keeps a medicine without a form word, and does not take mg as months', () => {
    expect(
      parseMedicineLine('Pantoprazole 40 mg 1-0-0 x 7 days'),
    ).toMatchObject({
      form: null,
      name: 'Pantoprazole',
      strength: '40 mg',
      duration: { count: 7, unit: 'day' },
    });
  });

  it('does not mistake letters inside a name for an instruction', () => {
    expect(parseMedicineLine('Tab Ondansetron 4 mg 1-0-1 x 2 days')?.name).toBe(
      'Ondansetron',
    );
  });

  it('returns null for a line that names no medicine', () => {
    expect(parseMedicineLine('x 5 days')).toBeNull();
    expect(parseMedicineLine('1-0-1')).toBeNull();
  });
});

describe('parseDictation', () => {
  it('splits the example into note sections and medicines', () => {
    const draft = parseDictation(EXAMPLE_DICTATION);

    expect(draft.sections.complaints).toBe(
      'fever and body ache for 3 days, mild cough',
    );
    expect(draft.sections.findings).toMatch(/^Temp 101 F/);
    expect(draft.sections.diagnosis).toBe('Acute viral fever with pharyngitis');
    expect(draft.sections.advice).toMatch(/^Plenty of oral fluids/);
    expect(draft.medicines.map(({ name }) => name)).toEqual([
      'Paracetamol',
      'Cetirizine',
      'Ascoril',
      'Ondansetron',
    ]);
    expect(draft.unread).toEqual([]);
  });

  it('understands Hindi headings and full words', () => {
    const draft = parseDictation(
      'शिकायत: 2 दिन से बुखार\nनिदान - Viral fever\nदवा:\nTab Paracetamol 500 mg 1-1-1 x 2 days\nसलाह: आराम करें',
    );

    expect(draft.sections).toEqual({
      complaints: '2 दिन से बुखार',
      findings: '',
      diagnosis: 'Viral fever',
      advice: 'आराम करें',
    });
    expect(draft.medicines).toHaveLength(1);
  });

  it('treats text before any heading as complaints, and keeps several lines', () => {
    const draft = parseDictation(
      'Headache since morning\nNo vomiting\nDiagnosis: Tension headache',
    );

    expect(draft.sections.complaints).toBe(
      'Headache since morning\nNo vomiting',
    );
  });

  it('does not take an ordinary sentence for a heading', () => {
    const draft = parseDictation(
      'History of diabetes for 5 years\nPlan to review',
    );

    expect(draft.sections.complaints).toBe(
      'History of diabetes for 5 years\nPlan to review',
    );
    expect(draft.sections.advice).toBe('');
  });

  it('lists lines under Rx that are not medicines', () => {
    const draft = parseDictation(
      'Rx:\nTab Paracetamol 650 mg SOS\n--\nx 5 days',
    );

    expect(draft.medicines).toHaveLength(1);
    expect(draft.unread).toEqual(['--', 'x 5 days']);
  });

  it('returns an empty draft for empty text', () => {
    expect(parseDictation('  \n ')).toEqual({
      sections: { complaints: '', findings: '', diagnosis: '', advice: '' },
      medicines: [],
      unread: [],
    });
  });
});

describe('allergyMatches', () => {
  it('flags a recorded allergy named in the medicine, ignoring case', () => {
    const medicine = parseMedicineLine('Cap Amoxicillin 500 mg TDS x 5 days')!;

    expect(allergyMatches(medicine, ['amoxicillin', 'Dust'])).toEqual([
      'amoxicillin',
    ]);
    expect(allergyMatches(medicine, ['Dust'])).toEqual([]);
  });
});

describe('lines that look complete but are not', () => {
  it.each([
    'Tab Amoxicillin 500 mg TDS x 5 days; Tab Pan 40 OD x 5 days',
    'Tab Amoxicillin 500 mg TDS x 5 days, Tab Pan 40 OD x 5 days',
    'Tab Amoxicillin 500 mg TDS x 5 days. Tab Pan 40 OD x 5 days',
    'Tab Amoxicillin 500 mg TDS x 5 days and Tab Pan 40 OD x 5 days',
  ])('splits two medicines on one line: %j', (line) => {
    expect(medicinesOf(line)).toMatchObject([
      { name: 'Amoxicillin', strength: '500 mg', frequency: 'TDS' },
      { name: 'Pan 40', frequency: 'OD', missing: [] },
    ]);
  });

  it('splits two spoken medicines joined by a comma', () => {
    const text = formatSpokenText(
      'Prescription tablet dolo 650 one zero one for five days, tablet cetirizine 10 mg zero zero one for five days',
    );
    expect(parseDictation(text).medicines).toMatchObject([
      { name: 'dolo 650', strength: null, pattern: ['1', '0', '1'] },
      { name: 'cetirizine', strength: '10 mg', pattern: ['0', '0', '1'] },
    ]);
  });

  it('flags a second medicine it cannot split off', () => {
    const [line] = medicinesOf(
      'एजिथ्रोमाइसिन 500 दिन में एक बार तीन दिन, पेरासिटामोल 650 बुखार होने पर',
    );
    expect(line.frequency).toBeNull();
    expect(line.missing).toEqual(
      expect.arrayContaining(['unclear_how_often', 'split']),
    );
    expect(line.instructions).toContain('Paracetamol 650 SOS');
  });

  it('does not pick one of two different frequencies', () => {
    const line = parseMedicineLine(
      'Tab Cetirizine 10 mg HS x 5 days, may take BD if severe',
    );
    expect(line).toMatchObject({
      frequency: null,
      missing: ['unclear_how_often'],
      instructions: 'HS may take BD if severe',
    });
  });

  it.each([
    'Tab Pan 40 mg BD x 5 days then OD x 1 month',
    'Tab Prednisolone 40 mg OD x 5 days then 20 mg OD x 5 days',
    'Tab Dolo 650 1-0-1 for 5 days then SOS',
  ])('keeps a changing schedule as written and flags it: %j', (text) => {
    const line = parseMedicineLine(text)!;
    expect(line).toMatchObject({
      pattern: null,
      frequency: null,
      duration: null,
    });
    expect(line.missing).toContain('changes');
    expect(line.instructions).toMatch(/then/);
  });

  it('flags a pattern that disagrees with the frequency code', () => {
    expect(parseMedicineLine('Tab Dolo 650 1-0-1 TDS x 3 days')).toMatchObject({
      pattern: null,
      frequency: null,
      missing: ['unclear_how_often'],
    });
    expect(
      parseMedicineLine('Tab Metformin 500 mg 1-0-1 BD x 1 month')?.missing,
    ).toEqual([]);
  });

  it.each([
    ['Tab Methotrexate 7.5 mg OD every Monday x 3 months', 'OD every Monday'],
    ['Tab Warfarin 5 mg OD except Sunday x 1 month', 'OD except Sunday'],
    ['Tab Vitamin D3 60000 IU once a week x 8 weeks', 'once a week'],
  ])('does not read %j as every day', (text, kept) => {
    const line = parseMedicineLine(text)!;
    expect(line.frequency).toBeNull();
    expect(line.missing).toContain('unclear_how_often');
    expect(line.instructions).toBe(kept);
  });

  it('reads four-dose patterns whole and never just their end', () => {
    expect(parseMedicineLine('Tab Dolo 650 1-0-0-1 x 3 days')?.pattern).toEqual(
      ['1', '0', '0', '1'],
    );
    expect(
      parseMedicineLine('Tab Ondansetron 4 mg 1-1-1-1 x 3 days')?.pattern,
    ).toEqual(['1', '1', '1', '1']);
    expect(parseMedicineLine('Tab Dolo 650 1-0-1-1-1 x 3 days')).toMatchObject({
      pattern: null,
      missing: ['how_often'],
    });
  });

  it('reads OD, OS and OU on eye drops as the eye, not once a day', () => {
    expect(
      parseMedicineLine('Moxifloxacin eye drops 1 drop OD QID x 7 days'),
    ).toMatchObject({
      form: 'Drops',
      name: 'Moxifloxacin eye',
      dose: '1 drop',
      frequency: 'QID',
      instructions: 'OD',
      missing: [],
    });
    expect(
      parseMedicineLine('Moxifloxacin eye drops 1 drop OD x 7 days'),
    ).toMatchObject({ frequency: null, missing: ['how_often'] });
    expect(
      parseMedicineLine('Drops Saline nasal 2 drops OD x 5 days')?.frequency,
    ).toBe('OD');
  });

  it.each([
    ['Stop metformin', 'metformin'],
    ['No antibiotics', 'antibiotics'],
    ['Tab Metformin 500 mg BD x 1 month - STOPPED', 'Metformin'],
    ['Stop Tab Metformin 500 mg BD', 'Metformin'],
    ['Hold Tab Losartan 50 mg till BP review', 'Losartan'],
    ['मेटफॉर्मिन बंद करें', 'Metformin'],
  ])('marks %j as a stop instruction', (text, name) => {
    expect(parseMedicineLine(text)).toMatchObject({
      name,
      stop: true,
      missing: ['stop'],
    });
  });

  it('reads insulin units and keeps the dose to take each time', () => {
    expect(
      parseMedicineLine('Inj Insulin Glargine 10 units HS x 1 month'),
    ).toMatchObject({ strength: '10 units', frequency: 'HS', missing: [] });
    expect(
      parseMedicineLine('Inj Human Actrapid 6 U before meals TDS x 1 month'),
    ).toMatchObject({ strength: '6 units', timing: 'before_food' });
    expect(parseMedicineLine('Syp Calpol 1 tsp TDS x 3 days')).toMatchObject({
      strength: null,
      dose: '1 tsp',
    });
    expect(
      parseMedicineLine('Syp Amoxyclav 228 mg/5 ml 5 ml BD x 5 days'),
    ).toMatchObject({ strength: '228 mg/5 ml', dose: '5 ml', missing: [] });
    expect(
      parseMedicineLine('सिरप पैरासिटामोल 250 mg per 5 ml एक चम्मच SOS'),
    ).toMatchObject({ strength: '250 mg/5 ml', dose: '1 tsp' });
  });

  it('flags a dose it cannot read instead of dropping it', () => {
    expect(
      parseMedicineLine('Inj Mixtard 30/70 20 IU-0-10 IU before food')?.missing,
    ).toContain('unclear_dose');
  });

  it.each([
    ['Tab Calpol 650 1-1-1 x 3 days', 'Calpol 650'],
    ['Tab Azithral 500 OD x 3 days', 'Azithral 500'],
    ['Tab Ecosprin 75 OD x 1 month', 'Ecosprin 75'],
    ['Tab Glycomet GP 1 1-0-1 x 1 month', 'Glycomet GP 1'],
    ['Tab Augmentin 625 Duo 1-0-1 x 5 days', 'Augmentin 625 Duo'],
    ['Tab Calcium, Vitamin D3 OD x 1 month', 'Calcium, Vitamin D3'],
  ])('keeps the number in %j', (text, name) => {
    expect(parseMedicineLine(text)).toMatchObject({ name, missing: [] });
  });

  it('flags a strength said in words', () => {
    for (const spoken of [
      'Prescription tablet azithromycin five hundred once daily for three days',
      'Prescription tablet metformin five hundred mg twice a day for one month',
    ]) {
      const [line] = parseDictation(formatSpokenText(spoken)).medicines;
      expect(line.instructions).toMatch(/^five hundred/);
      expect(line.missing).toContain('number_words');
    }
  });

  it('flags a spoken range of days, as it does a typed one', () => {
    const [spoken] = parseDictation(
      formatSpokenText(
        'Prescription tablet dolo 650 one zero one for two to three days',
      ),
    ).medicines;
    expect(spoken).toMatchObject({ duration: null });
    expect(spoken.missing).toContain('unclear_how_long');
    expect(parseMedicineLine('Tab Dolo 650 1-0-1 x 3-5 days')).toMatchObject({
      duration: null,
      instructions: 'x 3-5 days',
      missing: ['unclear_how_long'],
    });
  });

  it('keeps timing words it does not code', () => {
    expect(parseMedicineLine('Tab Pan 40 BBF OD x 1 month')).toMatchObject({
      name: 'Pan 40',
      instructions: 'BBF',
    });
    expect(
      parseMedicineLine('Tab Pan 40 1-0-0 before breakfast x 1 month'),
    ).toMatchObject({ timing: null, instructions: 'before breakfast' });
    expect(parseMedicineLine('Tab Pan 40 1-0-0 a/c x 1 month')?.timing).toBe(
      'before_food',
    );
    expect(parseMedicineLine('Tab Dolo 650 1-0-1 p/c x 3 days')?.timing).toBe(
      'after_food',
    );
    expect(
      parseMedicineLine('Tab Dolo 650 subah shaam khane ke baad 3 din'),
    ).toMatchObject({
      timing: 'after_food',
      instructions: 'subah shaam',
      missing: ['how_often'],
    });
    expect(parseMedicineLine('Tab Pan 40 khali pet OD x 1 month')?.timing).toBe(
      'empty_stomach',
    );
  });
});

describe('allergy groups for common brands', () => {
  it.each([
    ['Tab Augmentin 625 1-0-1 x 5 days', 'Penicillin'],
    ['Tab Amoxycillin 500 mg TDS x 5 days', 'Penicillin'],
    ['Tab Brufen 400 TDS x 3 days', 'Ibuprofen'],
    ['Tab Combiflam 1-1-1 x 3 days', 'NSAIDs'],
    ['Tab Septran DS BD x 5 days', 'Sulfa drugs'],
    ['Tab Disprin 325 OD x 3 days', 'Aspirin'],
    ['Tab Ecosprin 75 OD x 1 month', 'Aspirin'],
    ['Tab Dolo 650 TDS x 3 days', 'Paracetamol'],
    ['Tab Crocin 500 SOS', 'Paracetamol'],
  ])('links %j to a recorded %s allergy', (text, allergy) => {
    expect(
      allergyMatchDetails(parseMedicineLine(text)!, [allergy, 'Dust']),
    ).toEqual([{ allergy, direct: false }]);
  });

  it('does not link a medicine outside the group', () => {
    expect(
      allergyMatches(parseMedicineLine('Tab Cefixime 200 mg BD')!, [
        'Penicillin',
      ]),
    ).toEqual([]);
  });
});
