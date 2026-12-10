import { getFormattedAllergies, post } from '@bahmni/services';
import { useActivePractitioner } from '@bahmni/widgets';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getDoseSlots, getScheduledOrderUuids } from '../doseService';
import { MedicineRound } from '../MedicineRound';

jest.mock('@bahmni/widgets', () => ({ useActivePractitioner: jest.fn() }));
jest.mock('@bahmni/services', () => ({
  ...jest.requireActual('@bahmni/services'),
  post: jest.fn().mockResolvedValue([]),
  getFormattedAllergies: jest.fn(),
}));
jest.mock('../doseService', () => ({
  ...jest.requireActual('../doseService'),
  getDoseSlots: jest.fn(),
  getScheduledOrderUuids: jest.fn(),
}));

const minutesFromNow = (minutes: number) => Date.now() + minutes * 60_000;
const slot = (
  uuid: string,
  minutes: number,
  status = 'SCHEDULED',
  extra = {},
) => ({
  uuid,
  orderUuid: `order-${uuid}`,
  patientUuid: 'p1',
  time: minutesFromNow(minutes),
  medicine: `Medicine ${uuid}`,
  how: '1 Tablet · Oral',
  status,
  recordedBy: '',
  recordedAt: null,
  reason: '',
  ...extra,
});

const bed = {
  bedId: 1,
  bedNumber: 'GW1-01',
  room: 'Room 1',
  patientUuid: 'p1',
  name: 'Meera Sharma',
  identifier: 'ABC1',
  age: 34,
  gender: 'F',
};
const medicine = (uuid: string, extra = {}) => ({
  uuid,
  name: `Order ${uuid}`,
  dose: '1 Tablet',
  frequency: 'Twice a day',
  route: 'Oral',
  careSetting: 'INPATIENT',
  asNeeded: false,
  durationDays: 3,
  ...extra,
});

const renderRound = (
  medicines = [medicine('order-a')],
  props: { bedsLoading?: boolean; bedsFailed?: boolean } = {},
  client = new QueryClient(),
) =>
  render(
    <QueryClientProvider client={client}>
      <MedicineRound beds={[bed]} medicines={[medicines]} {...props} />
    </QueryClientProvider>,
  );

const todayStart = () => {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  return midnight.getTime();
};

describe('MedicineRound', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useActivePractitioner as jest.Mock).mockReturnValue({
      practitioner: { uuid: 'prov-1' },
    });
    (getDoseSlots as jest.Mock).mockResolvedValue([
      slot('a', 20),
      slot('b', -90),
      slot('c', 300),
      slot('d', -300, 'COMPLETED', {
        recordedBy: 'Kavita Rawat',
        recordedAt: minutesFromNow(-290),
      }),
    ]);
    (getScheduledOrderUuids as jest.Mock).mockResolvedValue(
      new Set(['order-a']),
    );
    (getFormattedAllergies as jest.Mock).mockResolvedValue([]);
  });

  const dueRows = async () =>
    within(
      await screen.findByRole('region', { name: 'Due now and overdue' }),
    ).findAllByRole('listitem');

  it('lists overdue then due doses, and keeps later and recorded ones apart', async () => {
    renderRound();
    const due = await screen.findByRole('region', {
      name: 'Due now and overdue',
    });
    const rows = await within(due).findAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Medicine b'),
      expect.stringContaining('Medicine a'),
    ]);
    expect(within(rows[0]).getByText('Overdue')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Due')).toBeInTheDocument();
    const recorded = screen.getByRole('region', { name: 'Recorded today' });
    expect(within(recorded).getByText(/By Kavita Rawat/)).toBeInTheDocument();
    expect(
      within(recorded).getByText('1 more dose later today'),
    ).toBeInTheDocument();
  });

  it("records a dose as given in the nurse's name", async () => {
    renderRound();
    const due = await screen.findByRole('region', {
      name: 'Due now and overdue',
    });
    const row = (await within(due).findAllByRole('listitem'))[1];
    await userEvent.click(
      within(row).getByRole('button', {
        name: 'Mark Medicine a given for Meera Sharma',
      }),
    );
    const [url, [body]] = (post as jest.Mock).mock.calls[0];
    expect(url).toContain('/ipd/scheduledMedicationAdministrations');
    expect(body).toMatchObject({ slotUuid: 'a', status: 'completed' });
    expect(body.providers[0].providerUuid).toBe('prov-1');
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Saved: Medicine a given.',
    );
  });

  it('asks why before saving a dose as not given', async () => {
    renderRound();
    const due = await screen.findByRole('region', {
      name: 'Due now and overdue',
    });
    const row = (await within(due).findAllByRole('listitem'))[0];
    await userEvent.click(
      within(row).getByRole('button', { name: 'Not given' }),
    );
    await userEvent.selectOptions(
      within(row).getByLabelText('Why not given'),
      'NIL_BY_MOUTH',
    );
    await userEvent.click(
      within(row).getByRole('button', { name: 'Save as not given' }),
    );
    const [, [body]] = (post as jest.Mock).mock.calls[0];
    expect(body).toMatchObject({
      slotUuid: 'b',
      status: 'not-done',
      statusReason: 'Nil by mouth',
    });
  });

  it('offers usual times for inpatient orders that have none, and schedules them', async () => {
    renderRound([
      medicine('order-a'),
      medicine('order-new', { name: 'Ceftriaxone 1 g' }),
      medicine('order-home', { careSetting: 'OUTPATIENT' }),
      medicine('order-sos', { asNeeded: true }),
    ]);
    const section = await screen.findByRole('region', {
      name: 'New orders without times',
    });
    const rows = within(section).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Ceftriaxone 1 g');
    expect(rows[0]).toHaveTextContent('Suggested: 08:00, 20:00');
    await userEvent.click(
      within(rows[0]).getByRole('button', { name: 'Use these times' }),
    );
    const [url, body] = (post as jest.Mock).mock.calls[0];
    expect(url).toContain('/ipd/schedule/type/medication');
    expect(body).toMatchObject({
      orderUuid: 'order-new',
      patientUuid: 'p1',
      providerUuid: 'prov-1',
    });
  });

  it('shows active allergies on each dose', async () => {
    (getFormattedAllergies as jest.Mock).mockResolvedValue([
      { id: '1', display: 'Penicillin', status: 'Active' },
      { id: '2', display: 'Sulfa', status: 'Active' },
      { id: '3', display: 'Peanuts', status: 'Inactive' },
    ]);
    renderRound();
    const rows = await dueRows();
    expect(
      await within(rows[0]).findByText('Allergies: Penicillin, Sulfa'),
    ).toBeInTheDocument();
    expect(getFormattedAllergies).toHaveBeenCalledWith('p1');
  });

  it('says no known allergies only when the lookup worked', async () => {
    renderRound();
    const rows = await dueRows();
    expect(
      await within(rows[0]).findByText('No known allergies'),
    ).toBeInTheDocument();
  });

  it('never shows a failed allergy lookup as no allergies', async () => {
    (getFormattedAllergies as jest.Mock).mockRejectedValue(new Error('down'));
    renderRound();
    const rows = await dueRows();
    expect(
      await within(rows[0]).findByText('Allergies could not be loaded'),
    ).toBeInTheDocument();
    expect(screen.queryByText('No known allergies')).not.toBeInTheDocument();
  });

  it('keeps Given disabled until the list is refreshed', async () => {
    renderRound();
    const row = (await dueRows())[1];
    // The refresh after saving never finishes.
    (getDoseSlots as jest.Mock).mockReturnValue(new Promise(() => {}));
    const given = within(row).getByRole('button', {
      name: 'Mark Medicine a given for Meera Sharma',
    });
    await userEvent.click(given);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Saved: Medicine a given.',
    );
    expect(given).toBeDisabled();
    await userEvent.click(given);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('does not record a dose twice when the refreshed list still shows it', async () => {
    renderRound();
    const row = (await dueRows())[1];
    const given = within(row).getByRole('button', {
      name: 'Mark Medicine a given for Meera Sharma',
    });
    await userEvent.click(given);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Saved: Medicine a given.',
    );
    // The server still lists the slot as due, so the row comes back.
    const again = within((await dueRows())[1]).getByRole('button', {
      name: 'Mark Medicine a given for Meera Sharma',
    });
    expect(again).toBeDisabled();
    await userEvent.click(again);
    expect(post).toHaveBeenCalledTimes(1);
    expect(getDoseSlots).toHaveBeenCalledTimes(2);
  });

  it('lets the nurse try again after a save fails', async () => {
    (post as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    renderRound();
    const given = within((await dueRows())[1]).getByRole('button', {
      name: 'Mark Medicine a given for Meera Sharma',
    });
    await userEvent.click(given);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That could not be saved.',
    );
    expect(given).toBeEnabled();
    await userEvent.click(given);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('does not schedule an order twice', async () => {
    renderRound([medicine('order-a'), medicine('order-new')]);
    const section = await screen.findByRole('region', {
      name: 'New orders without times',
    });
    const button = within(section).getByRole('button', {
      name: 'Use these times',
    });
    await userEvent.click(button);
    expect(await screen.findByRole('status')).toHaveTextContent('Times saved.');
    // The refreshed orders still lack times, so the row stays.
    const again = within(
      await screen.findByRole('region', { name: 'New orders without times' }),
    ).getByRole('button', { name: 'Use these times' });
    expect(again).toBeDisabled();
    await userEvent.click(again);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('shows loading, not nothing due, while the beds load', () => {
    renderRound(undefined, { bedsLoading: true });
    expect(screen.getByText('Loading beds…')).toBeInTheDocument();
    expect(screen.queryByText(/No doses are due/)).not.toBeInTheDocument();
  });

  it('shows an error, not nothing due, when the beds fail to load', () => {
    renderRound(undefined, { bedsFailed: true });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The wards could not be loaded.',
    );
    expect(screen.queryByText(/No doses are due/)).not.toBeInTheDocument();
  });

  it("keeps last night's unrecorded dose after midnight, but not in today's record", async () => {
    // A time last night that is always within the past 24 hours.
    const lastNight = (todayStart() + Date.now() - 86_400_000) / 2;
    (getDoseSlots as jest.Mock).mockResolvedValue([
      slot('night', 0, 'SCHEDULED', { time: lastNight }),
      slot('old', 0, 'SCHEDULED', { time: Date.now() - 25 * 3_600_000 }),
      slot('night-given', 0, 'COMPLETED', { time: lastNight }),
    ]);
    renderRound();
    const rows = await dueRows();
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Medicine night'),
    ]);
    const [, from] = (getDoseSlots as jest.Mock).mock.calls[0];
    expect(from.getTime()).toBe(todayStart() - 86_400_000);
    const recorded = screen.getByRole('region', { name: 'Recorded today' });
    expect(within(recorded).queryByText('Medicine night-given')).toBeNull();
  });

  it('shows a dose of a stopped order as order stopped, not as not given', async () => {
    (getDoseSlots as jest.Mock).mockResolvedValue([
      slot('a', 20),
      slot('s', 10, 'STOPPED', { time: todayStart() + 60_000 }),
    ]);
    renderRound();
    await dueRows();
    const recorded = screen.getByRole('region', { name: 'Recorded today' });
    const row = within(recorded).getByRole('listitem');
    expect(row).toHaveTextContent('Medicine s');
    expect(within(row).getByText('Order stopped')).toBeInTheDocument();
    expect(within(recorded).queryByText('Not given')).toBeNull();
  });

  it("refreshes only the patient's doses and scheduled orders after saving", async () => {
    const client = new QueryClient();
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    renderRound(undefined, {}, client);
    const row = (await dueRows())[1];
    await userEvent.click(
      within(row).getByRole('button', {
        name: 'Mark Medicine a given for Meera Sharma',
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Saved: Medicine a given.',
    );
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(
      [
        ['wards', 'doses', 'p1'],
        ['wards', 'scheduled-orders', 'p1'],
      ],
    );
  });
});
