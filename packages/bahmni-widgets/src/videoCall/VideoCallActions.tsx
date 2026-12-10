import { Button } from '@carbon/react';
import { Copy, Share, VideoChat } from '@carbon/icons-react';
import { safeWebLink, useTranslation } from '@bahmni/services';
import React, { useEffect, useRef, useState } from 'react';
import styles from './VideoCallActions.module.scss';

export interface VideoCallActionsProps {
  /** The link Bahmni made for the call. Anything that is not a web address is ignored. */
  link: string | null | undefined;
  /** Names the patient in button labels for screen readers, where a list shows several. */
  patientName?: string;
  size?: 'sm' | 'md';
  /** Show only Join, for a crowded table row. */
  joinOnly?: boolean;
}

/** The WhatsApp share address. It carries only the link and a short line, never patient details. */
export const whatsAppShareUrl = (message: string): string =>
  `https://wa.me/?text=${encodeURIComponent(message)}`;

const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

/**
 * Join, copy and share for a video consultation. The link itself comes from Bahmni,
 * which builds it from the hospital's video-server setting.
 */
export const VideoCallActions: React.FC<VideoCallActionsProps> = ({
  link,
  patientName,
  size = 'sm',
  joinOnly = false,
}) => {
  const { t } = useTranslation();
  const label = (key: string, fallback: string, options = {}) =>
    t(key, { defaultValue: fallback, ...options });
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>(
    'idle',
  );
  const linkField = useRef<HTMLInputElement>(null);
  const safeLink = safeWebLink(link);

  useEffect(() => {
    if (copyState === 'failed') linkField.current?.select();
  }, [copyState]);

  if (!safeLink) {
    return (
      <p className={styles.note}>
        {label('VIDEO_CALL_NO_LINK', 'The video link is not ready yet.')}
      </p>
    );
  }

  const forPatient = (text: string) =>
    patientName ? `${text}: ${patientName}` : text;
  const message = label(
    'VIDEO_CALL_SHARE_MESSAGE',
    'Your video consultation link: {{link}}',
    { link: safeLink },
  );

  return (
    <div className={styles.actions}>
      <Button
        kind="primary"
        size={size}
        href={safeLink}
        target="_blank"
        rel="noopener noreferrer"
        renderIcon={VideoChat}
        aria-label={forPatient(label('VIDEO_CALL_JOIN', 'Join video call'))}
      >
        {label('VIDEO_CALL_JOIN', 'Join video call')}
      </Button>
      {!joinOnly && (
        <>
          <Button
            kind="tertiary"
            size={size}
            renderIcon={Copy}
            aria-label={forPatient(label('VIDEO_CALL_COPY', 'Copy link'))}
            onClick={async () =>
              setCopyState((await copyText(safeLink)) ? 'copied' : 'failed')
            }
          >
            {label('VIDEO_CALL_COPY', 'Copy link')}
          </Button>
          <Button
            kind="ghost"
            size={size}
            href={whatsAppShareUrl(message)}
            target="_blank"
            rel="noopener noreferrer"
            renderIcon={Share}
            aria-label={forPatient(
              label('VIDEO_CALL_WHATSAPP', 'Share on WhatsApp'),
            )}
          >
            {label('VIDEO_CALL_WHATSAPP', 'Share on WhatsApp')}
          </Button>
        </>
      )}
      <span className={styles.status} role="status">
        {copyState === 'copied' &&
          label('VIDEO_CALL_COPIED', 'Link copied. Paste it into a message.')}
      </span>
      {copyState === 'failed' && (
        <label className={styles.manual}>
          {label(
            'VIDEO_CALL_COPY_FAILED',
            'This browser blocked copying. Select the link and copy it.',
          )}
          <input ref={linkField} readOnly value={safeLink} />
        </label>
      )}
    </div>
  );
};
