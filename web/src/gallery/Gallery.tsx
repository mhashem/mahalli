import { Logo } from '../ui/index.ts';
import './gallery.css';
import { Seeing } from './Seeing.tsx';
import { Selling } from './Selling.tsx';
import { Typing } from './Typing.tsx';

/** Every component in every state, for development and tests. It is not in the built app. */
export default function Gallery() {
  return (
    <main className="gallery">
      <header className="gallery__head">
        <Logo size={64} />
        <div>
          <h1>مكوّنات محلّي</h1>
          <p>كل قطعة بكل حالاتها. القواعد بـ design/README.md</p>
        </div>
      </header>
      <Selling />
      <Typing />
      <Seeing />
    </main>
  );
}
