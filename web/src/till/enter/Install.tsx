import { canFillScreen, fillScreen, useInstall } from '../../app/install.ts';
import { Button, Logo } from '../../ui/index.ts';

/** Once, right after this browser became a till: put it on the home screen. */
export function Install({ onDone }: { onDone: () => void }) {
  const { install, how } = useInstall();
  return (
    <main className="install">
      <div className="install__app">
        <Logo size={156} />
        <h1>محلّي</h1>
        <p>كبسة وحدة، وبيفتح على كل الشاشة. بلا متصفّح، وبلا عنوان فوق.</p>
      </div>
      {install ? (
        <Button kind="sun" wide onClick={() => void install().then(onDone)}>
          نزّله على هالجهاز
        </Button>
      ) : (
        <p className="install__how">{how}</p>
      )}
      {canFillScreen() && !install && (
        <Button
          kind="sun"
          wide
          onClick={() => {
            fillScreen();
            onDone();
          }}
        >
          افتحه على كل الشاشة
        </Button>
      )}
      <Button kind="link" wide onClick={onDone}>
        بعدين
      </Button>
    </main>
  );
}
