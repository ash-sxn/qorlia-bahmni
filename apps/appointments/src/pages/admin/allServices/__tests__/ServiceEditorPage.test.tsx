import {
  get,
  getAllAppointmentServices,
  getAppointmentService,
  getLocationByTag,
  saveAppointmentService,
} from '@bahmni/services';
import { useUserPrivilege } from '@bahmni/widgets';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { mockAppointmentServices } from '../__mocks__/mocks';
import { MANAGE_APPOINTMENT_SERVICES_PRIVILEGE } from '../constants';
import { ServiceEditorPage } from '../ServiceEditorPage';

jest.mock('@bahmni/services', () => ({
  ...jest.requireActual('@bahmni/services'),
  get: jest.fn(),
  getAllAppointmentServices: jest.fn(),
  getAppointmentService: jest.fn(),
  getLocationByTag: jest.fn(),
  saveAppointmentService: jest.fn(),
}));

jest.mock('@bahmni/widgets', () => ({
  ...jest.requireActual('@bahmni/widgets'),
  useUserPrivilege: jest.fn(),
  UserGlobalAction: () => null,
}));

describe('ServiceEditorPage', () => {
  const service = mockAppointmentServices[2];

  beforeEach(() => {
    jest.clearAllMocks();
    (useUserPrivilege as jest.Mock).mockReturnValue({
      userPrivileges: [
        { name: 'app:appointments:adminTab' },
        { name: MANAGE_APPOINTMENT_SERVICES_PRIVILEGE },
      ],
      isLoading: false,
    });
    (get as jest.Mock).mockImplementation((url: string) =>
      Promise.resolve(url.endsWith('app.json') ? { config: {} } : []),
    );
    (getAllAppointmentServices as jest.Mock).mockResolvedValue(
      mockAppointmentServices,
    );
    (getAppointmentService as jest.Mock).mockResolvedValue(service);
    (getLocationByTag as jest.Mock).mockResolvedValue([]);
    (saveAppointmentService as jest.Mock).mockResolvedValue(service);
  });

  it('returns to the services list inside the router basename after saving', async () => {
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter
          basename="/bahmni-v2"
          initialEntries={[
            `/bahmni-v2/appointments/admin/services/${service.uuid}`,
          ]}
        >
          <Routes>
            <Route
              path="/appointments/admin/services/:uuid"
              element={<ServiceEditorPage />}
            />
            <Route
              path="/appointments/admin/services"
              element={<p>Services list</p>}
            />
            <Route path="*" element={<p>Not found</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await userEvent.click(
      await screen.findByRole('button', { name: 'Save service' }),
    );

    expect(await screen.findByText('Services list')).toBeInTheDocument();
    expect(screen.queryByText('Not found')).not.toBeInTheDocument();
    expect(saveAppointmentService).toHaveBeenCalledTimes(1);
  });
});
