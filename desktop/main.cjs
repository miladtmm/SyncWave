'use strict';
const { app, BrowserWindow, dialog } = require('electron');
const path = require('node:path');
const { startServer } = require('../server/server.cjs');
let mainWindow = null;
let localServer = null;
let shuttingDown = false;
async function startLocalServer() {
  const dataDir = path.join(app.getPath('userData'), 'tracks');
  let lastError = null;
  for (let port = 47821; port < 47831; port += 1) {
    try { return await startServer({ port, dataDir, clientDir: path.join(__dirname, '..', 'client') }); }
    catch (error) { lastError = error; if (!error || error.code !== 'EADDRINUSE') throw error; }
  }
  throw lastError || new Error('No available SyncWave port.');
}
async function createWindow() {
  try {
    localServer = await startLocalServer();
    mainWindow = new BrowserWindow({
      width: 1040, height: 850, minWidth: 360, minHeight: 620,
      title: 'SyncWave', backgroundColor: '#101322', autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    const address = 'http://127.0.0.1:' + localServer.port + '/?access=' + encodeURIComponent(localServer.accessCode);
    await mainWindow.loadURL(address);
    mainWindow.on('closed', () => { mainWindow = null; });
  } catch (error) {
    dialog.showErrorBox('SyncWave اجرا نشد', error.message || String(error));
    app.quit();
  }
}
app.whenReady().then(createWindow);
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
app.on('before-quit', () => { shuttingDown = true; if (localServer) localServer.close().catch(() => {}); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !shuttingDown) app.quit(); });