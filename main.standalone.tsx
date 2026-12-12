import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './src/App';
import './src/style.css';

document.documentElement.lang = 'ar';
document.documentElement.dir = 'rtl';

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
