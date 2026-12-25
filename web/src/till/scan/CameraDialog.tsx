import { Dialog } from '../../ui/index.ts';
import { useCamera, type Formats } from './camera.ts';

export interface CameraDialogProps {
  title: string;
  formats: Formats;
  onCode: (code: string) => void;
  onClose: () => void;
}
export function CameraDialog({ title, formats, onCode, onClose }: CameraDialogProps) {
  const { video, failed } = useCamera(formats, onCode);
  return (
    <Dialog title={title} onClose={onClose}>
      {failed ? (
        <p role="alert">الكاميرا مسكّرة. اسمح لمحلّي يستعملها من إعدادات الجهاز، أو اكتب الرمز بإيدك.</p>
      ) : (
        <>
          <video ref={video} className="scan__video" muted playsInline aria-label="شو عم تشوف الكاميرا" />
          <p>قرّب الكاميرا لحد ما يبيّن الرمز كلّه.</p>
        </>
      )}
    </Dialog>
  );
}
