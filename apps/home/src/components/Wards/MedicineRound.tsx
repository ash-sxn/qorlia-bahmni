import { Button, InlineLoading } from '@bahmni/design-system';
import {
  AllergyStatus,
  getFormattedAllergies,
  useTranslation,
} from '@bahmni/services';
import { useActivePractitioner } from '@bahmni/widgets';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import React, { useRef, useState } from 'react';
import today from '../Today/Today.module.scss';
import {
  buildSchedule,
  DoseSlot,
  doseState,
  getDoseSlots,
  getScheduledOrderUuids,
  NOT_GIVEN_REASONS,
  recordDose,
  scheduleOrder,
  suggestedHours,
} from './doseService';
import styles from './Wards.module.scss';
import type { CurrentMedicine, WardBed } from './wardService';

const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});

const DAY_MS = 86_400_000;

/**
 * Slots are read from yesterday's midnight, so a dose left unrecorded late last
 * night is still offered for 24 hours after its time. The window starts at a
 * midnight so the query key stays the same all day.
 */
const roundBounds = (now: Date) => {
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const from = new Date(todayStart);
  from.setDate(from.getDate() - 1);
  const to = new Date(todayStart);
  to.setDate(to.getDate() + 1);
  return { todayStart, from, to };
};

interface MedicineRoundProps {
  beds: WardBed[];
  /** True while the ward's beds are still loading. */
  bedsLoading?: boolean;
  /** True when the ward's beds could not be loaded. */
  bedsFailed?: boolean;
  /** Current medicines per bed, in the same order as beds. */
  medicines: (CurrentMedicine[] | undefined)[];
}

/**
 * Today's doses for the ward: what is due or overdue, with Given and Not given,
 * and new inpatient orders that still need times. Everything is recorded through
 * Bahmni's IPD module, with the nurse as the person who gave it.
 */
export const MedicineRound: React.FC<MedicineRoundProps> = ({
  beds,
  bedsLoading = false,
  bedsFailed = false,
  medicines,
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { practitioner } = useActivePractitioner();
  const providerUuid = practitioner?.uuid ?? '';
  const now = new Date();
  const { todayStart, from, to } = roundBounds(now);
  const [askingWhy, setAskingWhy] = useState('');
  const [reason, setReason] = useState<string>(NOT_GIVEN_REASONS[0]);
  const [message, setMessage] = useState('');
  // Slots and orders already sent from this screen. A tap is ignored once its row
  // was sent, even if the refreshed list still shows it, so a dose is never
  // recorded twice and an order is never scheduled twice.
  const sent = useRef(new Set<string>());
  const [, setSentCount] = useState(0);
  const markSent = (key: string) => {
    if (sent.current.has(key)) return false;
    sent.current.add(key);
    setSentCount(sent.current.size);
    return true;
  };
  const unmarkSent = (key: string) => {
    sent.current.delete(key);
    setSentCount(sent.current.size);
  };

  const slots = useQueries({
    queries: beds.map((bed) => ({
      queryKey: ['wards', 'doses', bed.patientUuid, from.toDateString()],
      queryFn: () => getDoseSlots(bed.patientUuid, from, to),
      retry: false,
      refetchInterval: 120_000,
    })),
  });
  const scheduled = useQueries({
    queries: beds.map((bed) => ({
      queryKey: ['wards', 'scheduled-orders', bed.patientUuid],
      queryFn: () => getScheduledOrderUuids(bed.patientUuid),
      retry: false,
    })),
  });
  // The same allergy lookup as the patient banner, so a nurse sees allergies
  // before giving a dose. A failed lookup is shown as such, never as none.
  const allergies = useQueries({
    queries: beds.map((bed) => ({
      queryKey: ['banner', 'allergies', bed.patientUuid],
      queryFn: () => getFormattedAllergies(bed.patientUuid),
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });

  // Only the patient whose dose or order changed is read again.
  const refresh = (patientUuid: string) =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['wards', 'doses', patientUuid],
      }),
      queryClient.invalidateQueries({
        queryKey: ['wards', 'scheduled-orders', patientUuid],
      }),
    ]);

  const record = useMutation({
    mutationFn: ({
      slot,
      given,
      why,
    }: {
      slot: DoseSlot;
      given: boolean;
      why?: string;
    }) =>
      recordDose(
        slot,
        providerUuid,
        given ? { given: true } : { given: false, reason: why ?? '' },
      ),
    onSuccess: (_data, { slot, given }) => {
      setAskingWhy('');
      setMessage(
        t(given ? 'WARDS_DOSE_GIVEN_SAVED' : 'WARDS_DOSE_SKIPPED_SAVED', {
          medicine: slot.medicine,
        }),
      );
      // Returned so the buttons stay disabled until the list is refreshed.
      return refresh(slot.patientUuid);
    },
    onError: (_error, { slot }) => unmarkSent(`slot:${slot.uuid}`),
  });

  const schedule = useMutation({
    mutationFn: ({
      medicine,
      bed,
      hours,
    }: {
      medicine: CurrentMedicine;
      bed: WardBed;
      hours: number[];
    }) =>
      scheduleOrder(
        buildSchedule(medicine, bed.patientUuid, providerUuid, hours),
      ),
    onSuccess: (_data, { bed }) => {
      setMessage(t('WARDS_TIMES_SAVED'));
      return refresh(bed.patientUuid);
    },
    onError: (_error, { medicine }) => unmarkSent(`order:${medicine.uuid}`),
  });

  const recordSlot = (slot: DoseSlot, given: boolean, why?: string) => {
    if (record.isPending || !markSent(`slot:${slot.uuid}`)) return;
    record.mutate({ slot, given, why });
  };
  const scheduleMedicine = (
    medicine: CurrentMedicine,
    bed: WardBed,
    hours: number[],
  ) => {
    if (schedule.isPending || !markSent(`order:${medicine.uuid}`)) return;
    schedule.mutate({ medicine, bed, hours });
  };

  const bedOf = (patientUuid: string) =>
    beds.find((bed) => bed.patientUuid === patientUuid);

  const allergyLine = (patientUuid: string) => {
    const query =
      allergies[beds.findIndex((b) => b.patientUuid === patientUuid)];
    if (!query || query.isPending) {
      return { text: t('WARDS_ALLERGIES_LOADING'), alert: false };
    }
    if (query.isError) {
      return { text: t('WARDS_ALLERGIES_ERROR'), alert: true };
    }
    const active = query.data
      .filter(({ status }) => status === AllergyStatus.Active)
      .map(({ display }) => display);
    return active.length > 0
      ? { text: t('WARDS_ALLERGIES', { list: active.join(', ') }), alert: true }
      : { text: t('WARDS_NO_KNOWN_ALLERGIES'), alert: false };
  };
  const allSlots = slots.flatMap((query) => query.data ?? []);
  const open = allSlots
    .filter(
      (slot) =>
        ['due', 'overdue'].includes(doseState(slot, now)) &&
        slot.time >= now.getTime() - DAY_MS,
    )
    .sort((a, b) => a.time - b.time);
  const later = allSlots.filter((slot) => doseState(slot, now) === 'later');
  const recorded = allSlots
    .filter(
      (slot) =>
        ['given', 'not-given', 'stopped'].includes(doseState(slot, now)) &&
        slot.time >= todayStart.getTime(),
    )
    .sort((a, b) => b.time - a.time);

  const needTimes = beds.flatMap((bed, index) =>
    (medicines[index] ?? [])
      .filter(
        (medicine) =>
          medicine.careSetting === 'INPATIENT' &&
          !medicine.asNeeded &&
          scheduled[index]?.data &&
          !scheduled[index].data.has(medicine.uuid),
      )
      .map((medicine) => ({
        bed,
        medicine,
        hours: suggestedHours(medicine.frequency),
      })),
  );

  const loading = slots.some((query) => query.isPending);
  const failed = slots.some((query) => query.isError);

  const recordedLabel = (slot: DoseSlot) => {
    const state = doseState(slot, now);
    if (state === 'given') return t('WARDS_DOSE_GIVEN');
    if (state === 'stopped') return t('WARDS_DOSE_STOPPED');
    return t('WARDS_DOSE_SKIPPED');
  };

  if (bedsLoading) {
    return <InlineLoading description={t('WARDS_LOADING')} />;
  }
  if (bedsFailed) {
    return (
      <p role="alert" className={today.error}>
        {t('WARDS_ERROR')}
      </p>
    );
  }

  const stateLabel = (slot: DoseSlot) =>
    doseState(slot, now) === 'overdue'
      ? { text: t('WARDS_DOSE_OVERDUE'), tone: styles.toneAlert }
      : { text: t('WARDS_DOSE_DUE'), tone: today.waiting };

  return (
    <div className={styles.round}>
      {message && (
        <p role="status" className={styles.saved}>
          {message}
        </p>
      )}
      {(record.isError || schedule.isError) && (
        <p role="alert" className={today.error}>
          {t('WARDS_DOSE_SAVE_ERROR')}
        </p>
      )}

      <section className={styles.boardPanel} aria-labelledby="doses-due">
        <div className={styles.roundHeading}>
          <h2 id="doses-due">{t('WARDS_DOSES_DUE')}</h2>
          <span className={today.meta}>
            {t('WARDS_DOSES_DUE_LEAD', { count: open.length })}
          </span>
        </div>
        {loading && <InlineLoading description={t('WARDS_LOADING')} />}
        {failed && (
          <p role="alert" className={today.error}>
            {t('WARDS_DOSES_ERROR')}
          </p>
        )}
        {!loading && !failed && open.length === 0 && (
          <p className={today.empty}>{t('WARDS_NOTHING_DUE')}</p>
        )}
        <ul className={styles.doseList}>
          {open.map((slot) => {
            const bed = bedOf(slot.patientUuid);
            const state = stateLabel(slot);
            const allergy = allergyLine(slot.patientUuid);
            const busy =
              !providerUuid ||
              record.isPending ||
              sent.current.has(`slot:${slot.uuid}`);
            return (
              <li key={slot.uuid} className={styles.dose}>
                <span className={styles.doseTime}>
                  <strong>{clock.format(slot.time)}</strong>
                  <span className={`${today.status} ${state.tone}`}>
                    {state.text}
                  </span>
                </span>
                <span>
                  <strong>{slot.medicine}</strong>
                  <span className={today.meta}>{slot.how}</span>
                </span>
                <span>
                  {bed?.name}
                  <span className={today.meta}>
                    {t('WARDS_BED', { bed: bed?.bedNumber ?? '' })}
                  </span>
                  <span
                    className={
                      allergy.alert ? styles.allergyAlert : styles.allergy
                    }
                  >
                    {allergy.text}
                  </span>
                </span>
                <span className={styles.doseActions}>
                  {askingWhy === slot.uuid ? (
                    <>
                      <label className={styles.reason}>
                        <span>{t('WARDS_NOT_GIVEN_WHY')}</span>
                        <select
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                        >
                          {NOT_GIVEN_REASONS.map((code) => (
                            <option key={code} value={code}>
                              {t(`WARDS_REASON_${code}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button
                        kind="ghost"
                        size="md"
                        onClick={() => setAskingWhy('')}
                      >
                        {t('WARDS_CANCEL')}
                      </Button>
                      <Button
                        size="md"
                        disabled={busy}
                        onClick={() =>
                          recordSlot(slot, false, t(`WARDS_REASON_${reason}`))
                        }
                      >
                        {t('WARDS_SAVE_NOT_GIVEN')}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        kind="ghost"
                        size="md"
                        disabled={busy}
                        onClick={() => {
                          setReason(NOT_GIVEN_REASONS[0]);
                          setAskingWhy(slot.uuid);
                        }}
                      >
                        {t('WARDS_NOT_GIVEN')}
                      </Button>
                      <Button
                        size="md"
                        disabled={busy}
                        aria-label={t('WARDS_GIVEN_LABEL', {
                          medicine: slot.medicine,
                          patient: bed?.name ?? '',
                        })}
                        onClick={() => recordSlot(slot, true)}
                      >
                        {t('WARDS_GIVEN')}
                      </Button>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        {!providerUuid && (
          <p className={styles.note}>{t('WARDS_NO_PROVIDER')}</p>
        )}
      </section>

      {needTimes.length > 0 && (
        <section className={styles.boardPanel} aria-labelledby="need-times">
          <div className={styles.roundHeading}>
            <h2 id="need-times">{t('WARDS_NEED_TIMES')}</h2>
            <span className={today.meta}>{t('WARDS_NEED_TIMES_LEAD')}</span>
          </div>
          <ul className={styles.doseList}>
            {needTimes.map(({ bed, medicine, hours }) => (
              <li key={medicine.uuid} className={styles.needTimes}>
                <span>
                  <strong>{medicine.name}</strong>
                  <span className={today.meta}>
                    {[medicine.dose, medicine.route, medicine.frequency]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span>
                  {bed.name}
                  <span className={today.meta}>
                    {t('WARDS_BED', { bed: bed.bedNumber })}
                  </span>
                </span>
                {hours ? (
                  <span className={styles.doseActions}>
                    <span className={today.meta}>
                      {t('WARDS_SUGGESTED_TIMES', {
                        times: hours
                          .map((h) => `${String(h).padStart(2, '0')}:00`)
                          .join(', '),
                      })}
                    </span>
                    <Button
                      size="md"
                      disabled={
                        !providerUuid ||
                        schedule.isPending ||
                        sent.current.has(`order:${medicine.uuid}`)
                      }
                      onClick={() => scheduleMedicine(medicine, bed, hours)}
                    >
                      {t('WARDS_USE_TIMES')}
                    </Button>
                  </span>
                ) : (
                  <span className={today.meta}>
                    {t('WARDS_NO_USUAL_TIMES')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.boardPanel} aria-labelledby="doses-done">
        <div className={styles.roundHeading}>
          <h2 id="doses-done">{t('WARDS_DOSES_RECORDED')}</h2>
          <span className={today.meta}>
            {t('WARDS_DOSES_LATER', { count: later.length })}
          </span>
        </div>
        {recorded.length === 0 ? (
          <p className={today.empty}>{t('WARDS_NOTHING_RECORDED')}</p>
        ) : (
          <ul className={styles.doseList}>
            {recorded.map((slot) => {
              const bed = bedOf(slot.patientUuid);
              const skipped = doseState(slot, now) === 'not-given';
              return (
                <li key={slot.uuid} className={styles.dose}>
                  <span className={styles.doseTime}>
                    <strong>{clock.format(slot.time)}</strong>
                    <span className={`${today.status} ${today.done}`}>
                      {recordedLabel(slot)}
                    </span>
                  </span>
                  <span>
                    <strong>{slot.medicine}</strong>
                    <span className={today.meta}>{slot.how}</span>
                  </span>
                  <span>
                    {bed?.name}
                    <span className={today.meta}>
                      {t('WARDS_BED', { bed: bed?.bedNumber ?? '' })}
                    </span>
                  </span>
                  <span className={today.meta}>
                    {[
                      slot.recordedBy &&
                        t('WARDS_RECORDED_BY', {
                          name: slot.recordedBy,
                          time: slot.recordedAt
                            ? clock.format(slot.recordedAt)
                            : '',
                        }),
                      skipped && slot.reason,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

export default MedicineRound;
