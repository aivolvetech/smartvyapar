import { isResetMaintenanceActive } from '../ipc/reset-maintenance-gate';
import { app, BrowserWindow, dialog, screen } from 'electron';
import path from 'path';
import fs from 'fs';
import { initializeLogger, logInfo, logError, closeLogger } from '../utils/logger';
import { initializeDatabase } from '../database/database-initializer';
import { registerAppIpc } from '../ipc/app.ipc';
import { registerShopIpc } from '../ipc/shop.ipc';
import { registerBranchIpc } from '../ipc/branch.ipc';
import { registerProductIpc } from '../ipc/product.ipc';
import { registerInventoryIpc } from '../ipc/inventory.ipc';
import { registerSupplierPurchaseIpc } from '../ipc/supplier-purchase.ipc';
import { registerImportIpc } from '../ipc/import.ipc';
import { registerCustomerIpc } from '../ipc/customer.ipc';
import { registerReportWorkspaceIpc } from '../ipc/report-workspace.ipc';
import { registerSalesReturnIpc } from '../ipc/sales-return.ipc';
import { registerSalesIpc } from '../ipc/sales.ipc';
import { registerDataManagementIpc } from '../ipc/data-management.ipc';
import { registerDmsSessionIpc } from '../ipc/dms-session.ipc';
import { isDmsDemo, seedDemoUsers } from '../services/dms-session.service';
import { seedDmsDemo } from '../services/dms-seed.service';
import { CustomerService } from '../services/customer.service';
import { ShopRepository } from '../database/repositories/shop.repository';
import { closeDatabaseConnection } from '../database/database-connection';
import { isManagedShop, selectStartupShop } from '../services/local-shop-workspace.service';

let mainWindow: BrowserWindow | null = null;

function getSafeWindowBounds(width: number, height: number) {
  const display = screen.getPrimaryDisplay();
  const workArea = display.workArea;
  return {
    x: Math.round(workArea.x + Math.max(0, (workArea.width - width) / 2)),
    y: Math.round(workArea.y + Math.max(0, (workArea.height - height) / 2)),
    width: Math.min(width, workArea.width),
    height: Math.min(height, workArea.height),
  };
}

function isWindowOnVisibleDisplay(window: BrowserWindow): boolean {
  const bounds = window.getBounds();
  return screen.getAllDisplays().some(display => {
    const area = display.workArea;
    return (
      bounds.x < area.x + area.width &&
      bounds.x + bounds.width > area.x &&
      bounds.y < area.y + area.height &&
      bounds.y + bounds.height > area.y
    );
  });
}

function ensureMainWindowVisibleAndFocused() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }

  if (!isWindowOnVisibleDisplay(mainWindow)) {
    const bounds = mainWindow.getBounds();
    mainWindow.setBounds(getSafeWindowBounds(bounds.width, bounds.height));
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }

  mainWindow.moveTop();
  mainWindow.focus();
  if (mainWindow.isFocused() && !mainWindow.webContents.isDestroyed() && !mainWindow.webContents.isDevToolsFocused()) mainWindow.webContents.focus();
}

if (isDmsDemo) {
  const smokeProfile = process.env.SMART_VYAPAR_ELECTRON_SMOKE === 'true' &&
    process.env.SMART_VYAPAR_ELECTRON_SMOKE_USER_DATA;
  const profileName = process.argv.find(arg => arg.startsWith('--dms-demo-profile='))?.split('=')[1];
  const demoRoot = path.join(app.getPath('appData'), 'Smart Vyapar Distributor Demo');
  const demoPath = profileName && /^[a-zA-Z0-9_-]{1,48}$/.test(profileName)
    ? path.join(demoRoot, 'profiles', profileName)
    : demoRoot;
  app.setPath('userData', smokeProfile
    ? path.resolve(smokeProfile)
    : demoPath);
} else if (process.env.SMART_VYAPAR_ELECTRON_SMOKE === 'true') {
  app.setPath(
    'userData',
    process.env.SMART_VYAPAR_ELECTRON_SMOKE_USER_DATA
      ? path.resolve(process.env.SMART_VYAPAR_ELECTRON_SMOKE_USER_DATA)
      : path.resolve(process.cwd(), 'test-data', 'electron-product-smoke', 'user-data')
  );
}

// 1. Single-Instance Application Protection
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  console.log('Another instance of Smart Vyapar is already running. Exiting...');
  app.quit();
} else {
  let profileError: string | undefined;
  try {
    selectStartupShop();
  } catch (error) {
    profileError = error instanceof Error ? error.message : 'The shop workspace could not be loaded.';
  }
  // Focus the primary window if another instance tries to launch
  app.on('second-instance', () => {
    if (app.isReady()) {
      ensureMainWindowVisibleAndFocused();
    }
  });

  // App ready listener initiating the strict startup sequence
  app.whenReady().then(async () => {
    if (profileError) {
      dialog.showErrorBox('Smart Vyapar shop workspace', profileError);
      app.quit();
      return;
    }
    try {
      // 2. Create Required Application Directories
      const userDataPath = app.getPath('userData');
      const directories = [
        path.join(userDataPath, 'data'),
        path.join(userDataPath, 'logs'),
        path.join(userDataPath, 'backups'),
      ];
      
      for (const dir of directories) {
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
      }

      // 3. Initialize File Logger
      initializeLogger();
      logInfo('Startup Sequence Initiated.');

      // 4. Initialize SQLCipher Database, runs conversion and migrations programmatically
      const dbSucceeded = await initializeDatabase();
      if (!dbSucceeded) {
        logError('Startup sequence aborted due to database initialization failure.', new Error('Database initialization failure'));
        app.quit();
        return;
      }

      // 7. Register Secure IPC Handlers
      if (isManagedShop()) {
        const shop = new ShopRepository().getShop();
        if (!shop) throw new Error('The selected shop profile is missing.');
        new CustomerService().ensureWalkInCustomer(shop.id);
      } else if (isDmsDemo) {
        // Create the demo shop and its main branch before assigning new accounts.
        await seedDmsDemo();
        seedDemoUsers();
      }
      registerDmsSessionIpc();
      registerAppIpc();
      registerShopIpc();
      registerBranchIpc();
      registerProductIpc();
      registerInventoryIpc();
      registerSupplierPurchaseIpc();
      registerImportIpc();
      registerCustomerIpc();
      registerSalesIpc();
      registerSalesReturnIpc();
      registerReportWorkspaceIpc();
      registerDataManagementIpc();
      logInfo('IPC Handlers registered successfully.');

      // 8. Create BrowserWindow & Load Renderer
      createWindow();
    } catch (err) {
      logError('Fatal error during startup sequence', err);
      app.quit();
    }
  });
}

function createWindow() {
  logInfo('Creating Browser Window...');

  const preloadPath = path.join(__dirname, 'preload.js');
  logInfo(`Resolved preload script path: ${preloadPath}`);

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 680,
    title: 'Smart Vyapar',
    icon: path.join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'build-assets', 'smart-vyapar.ico'),
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: preloadPath,
      webSecurity: true, // enforce CORS & CSP
    },
  });

  const windowRef = mainWindow;

  mainWindow.once('ready-to-show', () => {
    if (mainWindow === windowRef) ensureMainWindowVisibleAndFocused();
  });

  mainWindow.webContents.once('did-finish-load', () => {
    if (mainWindow === windowRef) {
      const zoomFile = path.join(app.getPath('userData'), 'ui-zoom.json');
      let zoom = screen.getDisplayMatching(windowRef.getBounds()).workArea.width <= 1440 ? 0.85 : 1;
      try {
        const saved = JSON.parse(fs.readFileSync(zoomFile,'utf8')).zoom;
        if (typeof saved === 'number' && Number.isFinite(saved) && saved >= 0.5 && saved <= 2) zoom = saved;
      } catch { /* first launch or unavailable preference */ }
      windowRef.webContents.setZoomFactor(zoom);
      windowRef.on('close', () => {
        try { fs.writeFileSync(zoomFile,JSON.stringify({zoom:windowRef.webContents.getZoomFactor()})); } catch { /* optional preference */ }
      });
    }
  });

  // Restore renderer keyboard focus when Windows activates the application.
  windowRef.on('focus', () => {
    if (!windowRef.isDestroyed() && !windowRef.webContents.isDestroyed() && !windowRef.webContents.isDevToolsFocused()) windowRef.webContents.focus();
  });

  // 9. Load Renderer based on Dev Server presence
  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    logInfo(`Loading development dev server URL: ${devServerUrl}`);
    mainWindow.loadURL(devServerUrl);
    mainWindow.webContents.openDevTools();
  } else {
    const prodPath = path.join(__dirname, '../dist/index.html');
    logInfo(`Loading production HTML bundle: ${prodPath}`);
    mainWindow.loadFile(prodPath);
    if (!app.isPackaged) {
      mainWindow.webContents.openDevTools();
    }
  }

  // 10. Web Security Protections: Prevent navigation to external URLs
  mainWindow.webContents.on('will-navigate', (event, url) => {
    // Only allow self-navigating of the loaded dev server or file path
    const isAllowed = devServerUrl 
      ? url.startsWith(devServerUrl) 
      : url.startsWith('file://');

    if (!isAllowed) {
      logError('Security Event', new Error(`Prevented unauthorized navigation attempt to: ${url}`));
      event.preventDefault();
    }
  });

  // 11. Prevent spawning new browser windows (popups)
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    logError('Security Event', new Error(`Prevented popup window request to: ${url}`));
    // Optionally open in external default user browser if it is an approved external links (like help guides)
    // For safety, we block everything here
    return { action: 'deny' };
  });

  mainWindow.on('close',event=>{if(isResetMaintenanceActive())event.preventDefault();});
  mainWindow.on('closed', () => {
    logInfo('Main window closed.');
    mainWindow = null;
  });
}

app.on('before-quit',event=>{if(isResetMaintenanceActive())event.preventDefault();});
app.on('will-quit', () => { void closeDatabaseConnection(); });

// Manage lifecycle hooks
app.on('window-all-closed', () => {
  logInfo('All windows closed. Terminating logging & application.');
  closeLogger();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  ensureMainWindowVisibleAndFocused();
});
