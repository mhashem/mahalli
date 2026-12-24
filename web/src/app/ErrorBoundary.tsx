import { Component, type ReactNode } from 'react';
import { Button, Logo } from '../ui/index.ts';
import './app.css';

/** When a screen breaks: first calm about the sales, then one button. React writes the error to the console. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div role="alert" className="app-broken">
        <Logo />
        <h1>كل شي سجّلته محفوظ</h1>
        <p>هالشاشة علّقت. افتحها من جديد وكمّل.</p>
        <Button kind="main" onClick={() => location.reload()}>
          افتح من جديد
        </Button>
      </div>
    );
  }
}
