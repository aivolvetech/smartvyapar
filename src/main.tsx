import React from 'react';
import ReactDOM from 'react-dom/client';
import DesktopRoot from './DesktopRoot';
import './index.css';
import './workspace.css';
import './styles/design-system.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <DesktopRoot />
  </React.StrictMode>
);
