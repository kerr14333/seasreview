import { createRoot } from 'react-dom/client';
import { App } from './App';
import { CSS } from './styles';

const style = document.createElement('style');
style.textContent = CSS;
document.head.appendChild(style);

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
