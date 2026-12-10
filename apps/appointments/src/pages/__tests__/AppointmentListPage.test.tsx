import type { Appointment } from '@bahmni/services';
import { useUserPrivilege } from '@bahmni/widgets';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  canResetAppointmentStatus,
  getAllowedTransitions,
  type TransitionConfig,
} from '../appointmentActions';

import {
  AppointmentListPage,
  filterAppointments,
} from '../AppointmentListPage';

const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useMutation: jest.fn(),
  useQuery: jest.fn(),
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

jest.mock('@bahmni/widgets', () => ({
  ...jest.requireActual('@bahmni/widgets'),
  useUserPrivilege: jest.fn(),
  UserGlobalAction: () => null,
}));

it('filters appointments by patient, service, provider, location and status', () => {
  const appointments = [
    {
      patient: { name: 'Anita Rao', identifier: 'DEMO-101' },
      service: { uuid: 'service-1' },
      providers: [{ uuid: 'provider-1' }],
      location: { uuid: 'location-1' },
      status: 'Scheduled',
    },
    {
      patient: { name: 'Other Patient', identifier: 'DEMO-202' },
      service: { uuid: 'service-2' },
      providers: [{ uuid: 'provider-2' }],
      location: { uuid: 'location-2' },
      status: 'WaitList',
    },
  ] as Appointment[];

  expect(
    filterAppointments(appointments, {
      patient: 'demo-101',
      serviceUuid: 'service-1',
      providerUuid: 'provider-1',
      locationUuid: 'location-1',
      status: 'Scheduled',
    }),
  ).toEqual([appointments[0]]);
});

it('only exposes transitions allowed by the legacy configuration', () => {
  const config = {
    config: {
      allowedActions: ['CheckedIn', 'Completed', 'Cancelled'],
      allowedActionsByStatus: {
        Scheduled: ['CheckedIn', 'Cancelled', 'Missed'],
        CheckedIn: ['Completed', 'Cancelled'],
      },
    },
  };

  expect(getAllowedTransitions(config, 'Scheduled')).toEqual([
    'CheckedIn',
    'Cancelled',
  ]);
  expect(getAllowedTransitions(config, 'Completed')).toEqual([]);
  expect(getAllowedTransitions(undefined, 'Scheduled')).toEqual([]);
});

it('requires management access, check-in time, and confirmation for other status changes', () => {
  const privileges = useUserPrivilege as jest.Mock;
  const mutate = jest.fn();
  (useMutation as jest.Mock).mockReturnValue({
    mutate,
    isPending: false,
    isError: false,
  });
  (useQuery as jest.Mock).mockImplementation(({ queryKey }) => ({
    data:
      queryKey[0] === 'legacy-appointment-actions'
        ? {
            config: {
              allowedActions: ['CheckedIn', 'Cancelled'],
              allowedActionsByStatus: {
                Scheduled: ['CheckedIn', 'Cancelled', 'Missed'],
              },
            },
          }
        : queryKey[0] === 'appointment-list-day'
          ? [
              {
                uuid: 'appointment-1',
                patient: { uuid: 'patient-1', name: 'Demo Patient' },
                status: 'Scheduled',
                startDateTime: Date.parse('2099-01-01T09:00:00Z'),
              },
            ]
          : [],
    isLoading: false,
    isError: false,
  }));
  privileges.mockReturnValue({
    userPrivileges: [{ name: 'app:appointments' }],
    isLoading: false,
  });
  const { rerender } = render(
    <MemoryRouter initialEntries={['/bahmni-v2/appointments/list']}>
      <AppointmentListPage />
    </MemoryRouter>,
  );
  expect(
    screen.queryByRole('button', { name: 'CheckedIn: Demo Patient' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Edit appointment: Demo Patient' }),
  ).not.toBeInTheDocument();

  privileges.mockReturnValue({
    userPrivileges: [
      { name: 'app:appointments' },
      { name: 'app:appointments:manageAppointmentsTab' },
      { name: 'Manage Appointments' },
    ],
    isLoading: false,
  });
  rerender(
    <MemoryRouter initialEntries={['/bahmni-v2/appointments/list']}>
      <AppointmentListPage />
    </MemoryRouter>,
  );
  expect(
    screen.getByRole('button', { name: 'Edit appointment: Demo Patient' }),
  ).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Missed: Demo Patient' }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'CheckedIn: Demo Patient' }),
  );
  expect(mutate).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Check-in time'), {
    target: { value: '10:45' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm check-in' }));
  const onDate = new Date();
  onDate.setHours(10, 45, 0, 0);
  expect(mutate).toHaveBeenCalledWith({
    uuid: 'appointment-1',
    status: 'CheckedIn',
    onDate,
  });

  const confirmation = jest.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(
    screen.getByRole('button', { name: 'Cancelled: Demo Patient' }),
  );
  expect(mutate).toHaveBeenCalledTimes(1);
  confirmation.mockReturnValue(true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Cancelled: Demo Patient' }),
  );
  expect(mutate).toHaveBeenCalledWith({
    uuid: 'appointment-1',
    status: 'Cancelled',
  });
  confirmation.mockRestore();
});

it('refreshes all appointment views after a status change', async () => {
  mockInvalidateQueries.mockClear();
  (useMutation as jest.Mock).mockReturnValue({
    mutate: jest.fn(),
    isPending: false,
    isError: false,
  });
  (useQuery as jest.Mock).mockReturnValue({
    data: [],
    isLoading: false,
    isError: false,
  });
  (useUserPrivilege as jest.Mock).mockReturnValue({
    userPrivileges: [{ name: 'app:appointments' }],
    isLoading: false,
  });
  render(
    <MemoryRouter initialEntries={['/bahmni-v2/appointments/list']}>
      <AppointmentListPage />
    </MemoryRouter>,
  );
  const mutation = (useMutation as jest.Mock).mock.calls.at(-1)?.[0];
  await act(async () => mutation.onSuccess());
  expect(mockInvalidateQueries).toHaveBeenCalledWith({
    queryKey: ['appointment-list-day'],
  });
  expect(mockInvalidateQueries).toHaveBeenCalledWith({
    queryKey: ['appointment-calendar'],
  });
});

it('offers the configured reset for checked-in appointments only with the reset privilege', () => {
  const mutate = jest.fn();
  (useMutation as jest.Mock).mockReturnValue({
    mutate,
    isPending: false,
    isError: false,
  });
  (useQuery as jest.Mock).mockImplementation(({ queryKey }) => ({
    data:
      queryKey[0] === 'legacy-appointment-actions'
        ? {
            config: {
              allowedActions: ['CheckedIn', 'Completed', 'Missed', 'Cancelled'],
              allowedActionsByStatus: {
                CheckedIn: ['Completed', 'Missed', 'Cancelled'],
              },
              enableResetAppointmentStatuses: ['CheckedIn'],
            },
          }
        : queryKey[0] === 'appointment-list-day'
          ? [
              {
                uuid: 'appointment-1',
                patient: { uuid: 'patient-1', name: 'Demo Patient' },
                status: 'CheckedIn',
                startDateTime: Date.parse('2099-01-01T09:00:00Z'),
              },
            ]
          : [],
    isLoading: false,
    isError: false,
  }));
  const managePrivileges = [
    { name: 'app:appointments' },
    { name: 'app:appointments:manageAppointmentsTab' },
    { name: 'Manage Appointments' },
  ];
  const privileges = useUserPrivilege as jest.Mock;
  privileges.mockReturnValue({
    userPrivileges: managePrivileges,
    isLoading: false,
  });
  const { rerender } = render(
    <MemoryRouter initialEntries={['/bahmni-v2/appointments/list']}>
      <AppointmentListPage />
    </MemoryRouter>,
  );
  expect(
    screen.queryByRole('button', { name: 'Reset: Demo Patient' }),
  ).not.toBeInTheDocument();

  privileges.mockReturnValue({
    userPrivileges: [...managePrivileges, { name: 'Reset Appointment Status' }],
    isLoading: false,
  });
  rerender(
    <MemoryRouter initialEntries={['/bahmni-v2/appointments/list']}>
      <AppointmentListPage />
    </MemoryRouter>,
  );
  const confirmation = jest.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(screen.getByRole('button', { name: 'Reset: Demo Patient' }));
  expect(mutate).not.toHaveBeenCalled();

  confirmation.mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: 'Reset: Demo Patient' }));

  expect(mutate).toHaveBeenCalledWith({
    uuid: 'appointment-1',
    status: 'Scheduled',
  });
  confirmation.mockRestore();
});

const resetConfigCases: Array<{
  name: string;
  statuses: unknown;
  status: string;
  expected: boolean;
}> = [
  {
    name: 'configured status',
    statuses: ['CheckedIn'],
    status: 'CheckedIn',
    expected: true,
  },
  {
    name: 'unconfigured status',
    statuses: ['CheckedIn'],
    status: 'Missed',
    expected: false,
  },
  {
    name: 'Scheduled even if configured',
    statuses: ['Scheduled', 'CheckedIn'],
    status: 'Scheduled',
    expected: false,
  },
  {
    name: 'missing configuration',
    statuses: undefined,
    status: 'CheckedIn',
    expected: false,
  },
  {
    name: 'empty configuration',
    statuses: [],
    status: 'CheckedIn',
    expected: false,
  },
  {
    name: 'string configuration',
    statuses: 'CheckedIn',
    status: 'CheckedIn',
    expected: false,
  },
  {
    name: 'number configuration',
    statuses: 42,
    status: 'CheckedIn',
    expected: false,
  },
  {
    name: 'object configuration',
    statuses: {},
    status: 'CheckedIn',
    expected: false,
  },
];

it.each(resetConfigCases)(
  'decides reset availability for $name without throwing',
  ({ statuses, status, expected }) => {
    const config = {
      config: {
        allowedActions: [],
        allowedActionsByStatus: {},
        enableResetAppointmentStatuses: statuses,
      },
    } as unknown as TransitionConfig;
    expect(() => canResetAppointmentStatus(config, status)).not.toThrow();
    expect(canResetAppointmentStatus(config, status)).toBe(expected);
  },
);

it('does not offer reset when the appointment configuration is unavailable', () => {
  expect(canResetAppointmentStatus(undefined, 'CheckedIn')).toBe(false);
});

it('shows start and end time columns with a fallback for a missing end', () => {
  const start = Date.parse('2099-01-01T09:00:00Z');
  const end = Date.parse('2099-01-01T09:30:00Z');
  const details = {
    service: { name: 'ENT OPD Consultation' },
    provider: { name: 'Demo Provider' },
    location: { name: 'OPD-1' },
    status: 'Scheduled',
  };
  (useMutation as jest.Mock).mockReturnValue({
    mutate: jest.fn(),
    isPending: false,
    isError: false,
  });
  (useQuery as jest.Mock).mockImplementation(({ queryKey }) => ({
    data:
      queryKey[0] === 'appointment-list-day'
        ? [
            {
              ...details,
              uuid: 'appointment-1',
              patient: { uuid: 'patient-1', name: 'Ends Patient' },
              startDateTime: start,
              endDateTime: end,
            },
            {
              ...details,
              uuid: 'appointment-2',
              patient: { uuid: 'patient-2', name: 'Open Patient' },
              startDateTime: start + 60_000,
            },
          ]
        : [],
    isLoading: false,
    isError: false,
  }));
  (useUserPrivilege as jest.Mock).mockReturnValue({
    userPrivileges: [{ name: 'app:appointments' }],
    isLoading: false,
  });
  render(
    <MemoryRouter initialEntries={['/bahmni-v2/appointments/list']}>
      <AppointmentListPage />
    </MemoryRouter>,
  );

  expect(
    screen.getByRole('columnheader', { name: 'Start time' }),
  ).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'End time' })).toBeVisible();
  const endText = new Intl.DateTimeFormat(undefined, {
    timeStyle: 'short',
  }).format(new Date(end));
  expect(
    within(screen.getByRole('row', { name: /Ends Patient/ })).getByText(
      endText,
    ),
  ).toBeVisible();
  expect(
    within(screen.getByRole('row', { name: /Open Patient/ })).getByText(
      'Not specified',
    ),
  ).toBeVisible();
});

it('opens on the day list with the views in a fixed order and Book appointment for staff who book', () => {
  (useMutation as jest.Mock).mockReturnValue({
    mutate: jest.fn(),
    isPending: false,
    isError: false,
  });
  (useQuery as jest.Mock).mockImplementation(() => ({
    data: [],
    isLoading: false,
    isError: false,
  }));
  (useUserPrivilege as jest.Mock).mockReturnValue({
    userPrivileges: [
      { name: 'app:appointments' },
      { name: 'app:appointments:manageAppointmentsTab' },
      { name: 'Manage Appointments' },
    ],
    isLoading: false,
  });
  render(
    <MemoryRouter initialEntries={['/bahmni-v2/appointments/']}>
      <AppointmentListPage />
    </MemoryRouter>,
  );

  const views = within(screen.getByRole('navigation', { name: /views/i }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('aria-current')]);
  expect(views).toEqual([
    ['Day list', 'page'],
    ['Calendar', null],
    ['Weekly summary', null],
    ['Awaiting appointments', null],
  ]);
  expect(
    screen.getByRole('heading', { level: 1, name: "Today's appointments" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Book appointment' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Manage services' }),
  ).not.toBeInTheDocument();
});

it('marks video consultations and offers Join with the Bahmni link', () => {
  (useMutation as jest.Mock).mockReturnValue({
    mutate: jest.fn(),
    isPending: false,
    isError: false,
  });
  (useQuery as jest.Mock).mockImplementation(({ queryKey }) => ({
    data:
      queryKey[0] === 'appointment-list-day'
        ? [
            {
              uuid: 'appointment-1',
              patient: { uuid: 'patient-1', name: 'Demo Patient' },
              status: 'Scheduled',
              appointmentKind: 'Virtual',
              teleconsultationLink: 'https://meet.example.org/abc',
              startDateTime: Date.parse('2099-01-01T09:00:00Z'),
            },
            {
              uuid: 'appointment-2',
              patient: { uuid: 'patient-2', name: 'Walk In' },
              status: 'Scheduled',
              appointmentKind: 'Scheduled',
              teleconsultationLink: 'https://meet.example.org/should-not-show',
              startDateTime: Date.parse('2099-01-01T10:00:00Z'),
            },
          ]
        : [],
    isLoading: false,
    isError: false,
  }));
  (useUserPrivilege as jest.Mock).mockReturnValue({
    userPrivileges: [{ name: 'app:appointments' }],
    isLoading: false,
  });
  render(
    <MemoryRouter initialEntries={['/bahmni-v2/appointments/list']}>
      <AppointmentListPage />
    </MemoryRouter>,
  );
  const join = screen.getByRole('link', {
    name: 'Join video call: Demo Patient',
  });
  expect(join).toHaveAttribute('href', 'https://meet.example.org/abc');
  expect(
    screen.queryByRole('link', { name: /Join video call: Walk In/ }),
  ).toBeNull();
  expect(screen.getAllByText('Video')).toHaveLength(1);
});

it('shows loading and error states for the booking form and keeps it mounted across days', () => {
  (useMutation as jest.Mock).mockReturnValue({
    mutate: jest.fn(),
    isPending: false,
    isError: false,
  });
  let summaryState: { isLoading: boolean; isError: boolean } = {
    isLoading: true,
    isError: false,
  };
  (useQuery as jest.Mock).mockImplementation(({ queryKey }) =>
    queryKey[0] === 'appointment-summary-day'
      ? { data: undefined, ...summaryState }
      : { data: [], isLoading: false, isError: false },
  );
  (useUserPrivilege as jest.Mock).mockReturnValue({
    userPrivileges: [
      { name: 'app:appointments' },
      { name: 'app:appointments:manageAppointmentsTab' },
      { name: 'Manage Appointments' },
    ],
    isLoading: false,
  });
  const page = () => (
    <MemoryRouter initialEntries={['/bahmni-v2/appointments/']}>
      <AppointmentListPage />
    </MemoryRouter>
  );
  const { rerender } = render(page());
  expect(screen.queryByText('Loading appointments...')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Book appointment' }));
  expect(screen.getByText('Loading appointments...')).toHaveAttribute(
    'role',
    'status',
  );

  summaryState = { isLoading: false, isError: true };
  rerender(page());
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Services, locations or providers could not be loaded. Please try again.',
  );

  const summaryOptions = (useQuery as jest.Mock).mock.calls
    .map(([options]) => options)
    .filter((options) => options.queryKey[0] === 'appointment-summary-day')
    .at(-1);
  expect(summaryOptions.placeholderData).toBe(keepPreviousData);
});

it('shows Not specified for a waitlisted appointment without a start time', () => {
  (useMutation as jest.Mock).mockReturnValue({
    mutate: jest.fn(),
    isPending: false,
    isError: false,
  });
  (useQuery as jest.Mock).mockImplementation(({ queryKey }) => ({
    data:
      queryKey[0] === 'appointment-waitlist'
        ? [
            {
              uuid: 'appointment-1',
              patient: { uuid: 'patient-1', name: 'Waiting Patient' },
              service: { name: 'ENT OPD Consultation' },
              provider: { name: 'Demo Provider' },
              location: { name: 'OPD-1' },
              status: 'WaitList',
              startDateTime: null,
            },
          ]
        : [],
    isLoading: false,
    isError: false,
  }));
  (useUserPrivilege as jest.Mock).mockReturnValue({
    userPrivileges: [{ name: 'app:appointments' }],
    isLoading: false,
  });
  render(
    <MemoryRouter initialEntries={['/bahmni-v2/appointments/awaiting']}>
      <AppointmentListPage />
    </MemoryRouter>,
  );

  const row = screen.getByRole('row', { name: /Waiting Patient/ });
  expect(within(row).getAllByRole('cell')[0]).toHaveTextContent(
    'Not specified',
  );
  expect(row).not.toHaveTextContent('1970');
});
