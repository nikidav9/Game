import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import './style.css';
const root = document.getElementById('root');
if (!root) throw new Error('Не найдена точка входа SkillTools');
createRoot(root).render(<React.StrictMode><App/></React.StrictMode>);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }, {once:true});
}
