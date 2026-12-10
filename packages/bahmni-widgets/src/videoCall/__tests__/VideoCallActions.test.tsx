import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { VideoCallActions, whatsAppShareUrl } from '../VideoCallActions';

const LINK = 'https://meet.example.org/abc-123';

describe('VideoCallActions', () => {
  it('opens the call in a new tab', () => {
    render(<VideoCallActions link={LINK} />);
    const join = screen.getByRole('link', { name: 'Join video call' });
    expect(join).toHaveAttribute('href', LINK);
    expect(join).toHaveAttribute('target', '_blank');
    expect(join).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('shares only the link and a short line on WhatsApp', () => {
    render(<VideoCallActions link={LINK} />);
    const share = screen.getByRole('link', { name: 'Share on WhatsApp' });
    const href = share.getAttribute('href') ?? '';
    expect(href.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(href.split('text=')[1])).toBe(
      `Your video consultation link: ${LINK}`,
    );
  });

  it('copies the link and says so', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<VideoCallActions link={LINK} />);
    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(await screen.findByRole('status')).toHaveTextContent('Link copied');
  });

  it('shows the link to copy by hand when the browser blocks copying', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: jest.fn().mockRejectedValue(new Error('no')) },
    });
    render(<VideoCallActions link={LINK} />);
    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByDisplayValue(LINK)).toBeInTheDocument();
  });

  it('names the patient for screen readers in a list', () => {
    render(<VideoCallActions link={LINK} patientName="Asha Verma" />);
    expect(
      screen.getByRole('link', { name: 'Join video call: Asha Verma' }),
    ).toBeInTheDocument();
  });

  it('shows Join alone when asked', () => {
    render(<VideoCallActions link={LINK} joinOnly />);
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Join video call' })).toBeVisible();
  });

  it.each([null, '', 'javascript:alert(1)', 'not a link', 'ftp://x.org/a'])(
    'offers no buttons for %p',
    (link) => {
      render(<VideoCallActions link={link} />);
      expect(screen.queryByRole('link')).toBeNull();
      expect(
        screen.getByText('The video link is not ready yet.'),
      ).toBeInTheDocument();
    },
  );

  it('encodes the WhatsApp text', () => {
    expect(whatsAppShareUrl('a & b?')).toBe('https://wa.me/?text=a%20%26%20b%3F');
  });
});
