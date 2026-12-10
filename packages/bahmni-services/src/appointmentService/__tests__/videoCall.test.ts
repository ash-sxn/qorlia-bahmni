import { get } from '../../api';
import {
  safeWebLink,
  startAdhocVideoCall,
  videoCallLink,
} from '../appointmentService';

jest.mock('../../api');

describe('video consultation links', () => {
  it('returns the link of a Virtual appointment', () => {
    expect(
      videoCallLink({
        appointmentKind: 'Virtual',
        teleconsultationLink: 'https://meet.jit.si/abc',
      }),
    ).toBe('https://meet.jit.si/abc');
  });

  it('ignores links on appointments that are not Virtual', () => {
    expect(
      videoCallLink({
        appointmentKind: 'Scheduled',
        teleconsultationLink: 'https://meet.jit.si/abc',
      }),
    ).toBeNull();
  });

  it.each([
    [undefined, null],
    ['', null],
    ['javascript:alert(1)', null],
    ['data:text/html,hi', null],
    ['meet.jit.si/abc', null],
    ['http://video.local/room', 'http://video.local/room'],
  ])('safeWebLink(%p) is %p', (input, expected) => {
    expect(safeWebLink(input)).toBe(expected);
  });

  it('asks Bahmni for an ad hoc link for the patient and doctor', async () => {
    (get as jest.Mock).mockResolvedValue({ uuid: 'id', link: 'https://x/y' });
    await expect(
      startAdhocVideoCall('patient-1', 'provider-1'),
    ).resolves.toEqual({ uuid: 'id', link: 'https://x/y' });
    expect(get).toHaveBeenCalledWith(
      expect.stringContaining(
        '/adhocTeleconsultation/generateAdhocTeleconsultationLink?patientUuid=patient-1&provider=provider-1',
      ),
    );
  });
});
