import i18next from 'i18next';
import en from '../../public/locales/locale_en.json';
import es from '../../public/locales/locale_es.json';

const translator = async (lng: 'en' | 'es') => {
  const instance = i18next.createInstance();
  await instance.init({
    lng,
    resources: { en: { home: en }, es: { home: es } },
    ns: ['home'],
    defaultNS: 'home',
    interpolation: { escapeValue: false },
  });
  return instance.t;
};

describe('home locales', () => {
  it('counts patients and wards separately in the wards lead', async () => {
    const t = await translator('en');

    expect(t('WARDS_LEAD', { count: 1, wards: 1 })).toBe(
      '1 patient admitted across 1 ward',
    );
    expect(t('WARDS_LEAD', { count: 5, wards: 1 })).toBe(
      '5 patients admitted across 1 ward',
    );
    expect(t('WARDS_LEAD', { count: 1, wards: 3 })).toBe(
      '1 patient admitted across 3 wards',
    );
  });

  it('counts wards in Spanish too', async () => {
    const t = await translator('es');

    expect(t('WARDS_LEAD', { count: 2, wards: 1 })).toBe(
      '2 pacientes ingresados en 1 sala',
    );
    expect(t('WARDS_LEAD', { count: 1, wards: 4 })).toBe(
      '1 paciente ingresado en 4 salas',
    );
  });
});
