/** Offline document presentation configuration; never changes transaction values. */
export interface DocumentTemplateSettings {
  watermarkEnabled: boolean;
  watermarkText: string;
  watermarkColor: string;
  watermarkOpacity: number;
  watermarkRotation: number;
  watermarkFontSize: number;
  showWeight: boolean;
  showLogo: boolean;
  watermarkMode?: 'TEXT' | 'LOGO';
  signatureDataUrl?: string | null;
}
export const DEFAULT_DOCUMENT_TEMPLATE: Readonly<DocumentTemplateSettings> = Object.freeze({
  watermarkEnabled: true, watermarkText: 'SALES ORDER', watermarkColor: '#245A91',
  watermarkOpacity: 10, watermarkRotation: 35, watermarkFontSize: 65, showWeight: true, showLogo: true,
});
export function validateDocumentTemplate(input: unknown): DocumentTemplateSettings {
  if (!input || typeof input !== 'object') throw new Error('Invalid document settings.');
  const v = input as Record<string, unknown>;
  const flag = (key: string): boolean => {
    const value = v[key];
    if (typeof value !== 'boolean') throw new Error('Invalid ' + key);
    return value;
  };
  const bounded = (key: string, min: number, max: number): number => {
    const value = v[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error('Invalid ' + key);
    return value;
  };
  if (typeof v.watermarkText !== 'string' || v.watermarkText.length > 60) throw new Error('Watermark text must be at most 60 characters.');
  if (typeof v.watermarkColor !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v.watermarkColor)) throw new Error('Invalid watermark color.');
  return {
    watermarkEnabled: flag('watermarkEnabled'), watermarkText: v.watermarkText.trim(),
    watermarkColor: v.watermarkColor, watermarkOpacity: bounded('watermarkOpacity', 3, 30),
    watermarkRotation: bounded('watermarkRotation', 0, 60), watermarkFontSize: bounded('watermarkFontSize', 25, 90),
    showWeight: flag('showWeight'), showLogo: flag('showLogo'),
    watermarkMode: v.watermarkMode === undefined || v.watermarkMode === 'TEXT' ? 'TEXT' : v.watermarkMode === 'LOGO' ? 'LOGO' : (()=>{throw new Error('Invalid watermark mode.');})(),
    signatureDataUrl: v.signatureDataUrl == null ? null : validateDocumentImage(v.signatureDataUrl),
  };
}
export function documentWatermark(status: string, settings: DocumentTemplateSettings) {
  if (status === 'CANCELLED') return { text: 'CANCELLED', color: '#DC2626', opacity: 22 };
  if (status === 'DRAFT') return { text: 'DRAFT', color: '#64748B', opacity: 18 };
  return settings.watermarkEnabled && settings.watermarkText ? {
    text: settings.watermarkText, color: settings.watermarkColor, opacity: settings.watermarkOpacity,
  } : null;
}

export type DocumentOutputMode = 'preview' | 'download' | 'print';
export type DocumentSettingsScope = 'company' | 'branch';
export interface DocumentSettingsState {
  settings: DocumentTemplateSettings;
  inherited: boolean;
  branchName: string | null;
}

export function validateDocumentImage(value:unknown):string {
  if(typeof value!=='string'||value.length>300000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value))throw new Error('Select a PNG, JPEG or WebP image under 220 KB.');
  return value;
}
