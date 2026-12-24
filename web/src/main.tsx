import { createRoot } from 'react-dom/client';
import './ui/tokens.css';
import './ui/components.css';

const root = document.getElementById('root');
if (root) createRoot(root).render(<h1>محلّي</h1>);
