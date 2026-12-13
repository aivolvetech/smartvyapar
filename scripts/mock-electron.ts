// Mock electron require calls for CLI testing runner
const Module = require('module');
type MockListener = (event:unknown,...args:unknown[])=>unknown;
export const mockHandlers = new Map<string, MockListener>();
const originalRequire = Module.prototype.require;

Module.prototype.require = function (id: string) {
  if (id === 'electron') {
    return {
      ipcMain: { handle: (channel:string, listener:MockListener) => mockHandlers.set(channel, listener) },
      app: {
        isPackaged: false,
        getAppPath: () => process.cwd(),
        getVersion: () => '0.1.0',
        getPath: (name: string) => {
          const path = require('path');
          if (name === 'userData') {
            return path.join(process.cwd(), 'test-data', 'userData');
          }
          return process.cwd();
        }
      }
    };
  }
  return originalRequire.apply(this, arguments);
};
