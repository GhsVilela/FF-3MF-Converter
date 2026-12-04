import type {
  ConversionOptions,
  ConversionReport,
  GcodeProfileDetail,
  GcodeProfileListResponse,
  JobStage,
  PrinterSummary,
  ProfileSource,
  SourceAnalysis,
} from '@ff3mf/shared';

export interface PrinterWithMaterials extends PrinterSummary {
  materials: string[];
}

export interface PrintersResponse {
  generatedAt: string;
  maxUploadMb?: number;
  sources: Record<string, ProfileSource>;
  printers: PrinterWithMaterials[];
}

export interface SaveGcodeProfileInput {
  name: string;
  notes?: string;
  overrides: Record<string, string | null>;
  revision?: number;
}

export interface UploadResponse {
  uploadId: string;
  analysis: SourceAnalysis;
  hasThumbnail?: boolean;
  thumbnails?: Array<{ plate: number }>;
}

export interface UploadProgress {
  percent: number;
  loaded: number;
  total: number;
  phase: 'uploading' | 'analysing';
}

export type JobStatus = 'queued' | 'converting' | 'completed' | 'failed';

export interface JobResponse {
  id: string;
  status: JobStatus;
  stage?: JobStage;
  progress: number;
  report?: ConversionReport;
  error?: { code: string; message: string; details?: string[] };
  download?: { url: string; filename: string; size: number } | null;
  createdAt: number;
  updatedAt: number;
}

export class ApiError extends Error {
  readonly code: string;
  readonly details?: string[];
  readonly status: number;

  constructor(status: number, code: string, message: string, details?: string[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function apiBase(): string {
  return new URL('api/', document.baseURI).toString().replace(/\/$/, '');
}

export function getToken(): string {
  return sessionStorage.getItem('ff3mf-token') ?? '';
}

export function setToken(token: string): void {
  if (token) sessionStorage.setItem('ff3mf-token', token);
  else sessionStorage.removeItem('ff3mf-token');
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let payload: unknown;
  try {
    payload = text ? JSON.parse(text) : undefined;
  } catch {
    payload = undefined;
  }
  if (!response.ok) {
    const body = payload as
      | {
          error?: { code?: string; message?: string; details?: string[] } | string;
          message?: string;
        }
      | undefined;
    const error = typeof body?.error === 'object' ? body.error : undefined;
    const message =
      error?.message ??
      (typeof body?.message === 'string' ? body.message : undefined) ??
      (response.status === 429
        ? 'Too many requests. Wait a moment and try again.'
        : `Request failed with status ${response.status}`);
    throw new ApiError(
      response.status,
      error?.code ?? `HTTP_${response.status}`,
      message,
      error?.details,
    );
  }
  return payload as T;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  let response: Response;
  try {
    response = await fetch(`${apiBase()}${path}`, {
      ...init,
      signal: init?.signal ?? controller.signal,
      headers: {
        ...authHeaders(),
        ...(init?.headers ?? {}),
      },
    });
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === 'AbortError') {
      throw new ApiError(0, 'TIMEOUT', 'The server did not respond in time. Try again.');
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'The server could not be reached. Check the connection and try again.',
    );
  } finally {
    clearTimeout(timeout);
  }
  return parseResponse<T>(response);
}

export function getPrinters(): Promise<PrintersResponse> {
  return apiFetch<PrintersResponse>('/printers');
}

function profilesPath(printerId: string, nozzle: string): string {
  return `/gcode-profiles/${encodeURIComponent(printerId)}/${encodeURIComponent(nozzle)}`;
}

export function getGcodeProfiles(
  printerId: string,
  nozzle: string,
): Promise<GcodeProfileListResponse> {
  return apiFetch<GcodeProfileListResponse>(profilesPath(printerId, nozzle));
}

export function getGcodeProfile(
  printerId: string,
  nozzle: string,
  profileId: string,
): Promise<GcodeProfileDetail> {
  return apiFetch<GcodeProfileDetail>(
    `${profilesPath(printerId, nozzle)}/${encodeURIComponent(profileId)}`,
  );
}

export function createGcodeProfile(
  printerId: string,
  nozzle: string,
  input: SaveGcodeProfileInput,
): Promise<GcodeProfileDetail> {
  return apiFetch<GcodeProfileDetail>(profilesPath(printerId, nozzle), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: input.name,
      notes: input.notes || undefined,
      overrides: input.overrides,
    }),
  });
}

export function updateGcodeProfile(
  printerId: string,
  nozzle: string,
  profileId: string,
  input: SaveGcodeProfileInput & { revision: number },
): Promise<GcodeProfileDetail> {
  return apiFetch<GcodeProfileDetail>(
    `${profilesPath(printerId, nozzle)}/${encodeURIComponent(profileId)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: input.name,
        notes: input.notes || undefined,
        overrides: input.overrides,
        revision: input.revision,
      }),
    },
  );
}

export function deleteGcodeProfile(
  printerId: string,
  nozzle: string,
  profileId: string,
): Promise<void> {
  return apiFetch<void>(`${profilesPath(printerId, nozzle)}/${encodeURIComponent(profileId)}`, {
    method: 'DELETE',
  });
}

export function setDefaultGcodeProfile(
  printerId: string,
  nozzle: string,
  profileId: string | null,
  revision: number,
): Promise<GcodeProfileListResponse> {
  return apiFetch<GcodeProfileListResponse>(`${profilesPath(printerId, nozzle)}/default`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileId, revision }),
  });
}

export function duplicateGcodeProfile(
  printerId: string,
  nozzle: string,
  profileId: string,
  name: string,
  notes?: string,
): Promise<GcodeProfileDetail> {
  return apiFetch<GcodeProfileDetail>(
    `${profilesPath(printerId, nozzle)}/${encodeURIComponent(profileId)}/duplicate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, notes: notes || undefined }),
    },
  );
}

export async function getUploadThumbnail(uploadId: string, plate?: number): Promise<Blob> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  const query = plate === undefined ? '' : `?plate=${encodeURIComponent(String(plate))}`;
  let response: Response;
  try {
    response = await fetch(`${apiBase()}/uploads/${uploadId}/thumbnail${query}`, {
      headers: authHeaders(),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'The preview could not be loaded. Check the connection and try again.',
    );
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      response.status === 404 ? 'THUMBNAIL_UNAVAILABLE' : 'THUMBNAIL_FAILED',
      response.status === 404
        ? 'This project does not include a preview image.'
        : 'The preview could not be loaded.',
    );
  }
  return response.blob();
}

export function uploadFile(
  file: File,
  onProgress: (progress: UploadProgress) => void,
): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `${apiBase()}/uploads`);
    const token = getToken();
    if (token) request.setRequestHeader('Authorization', `Bearer ${token}`);
    const report = (
      percent: number,
      loaded: number,
      total: number,
      phase: UploadProgress['phase'],
    ) => {
      onProgress({
        percent: Math.max(0, Math.min(100, percent)),
        loaded,
        total,
        phase,
      });
    };
    request.upload.addEventListener('progress', (event) => {
      // Reserve the last part of the bar for the server-side analysis that
      // happens after the request body has been transferred.
      const fraction = event.lengthComputable && event.total > 0 ? event.loaded / event.total : 0;
      report(fraction * 90, event.loaded, event.total || file.size, 'uploading');
    });
    request.upload.addEventListener('load', () => {
      report(92, file.size, file.size, 'analysing');
    });
    request.addEventListener('load', () => {
      let payload: unknown;
      try {
        payload = JSON.parse(request.responseText);
      } catch {
        payload = undefined;
      }
      if (request.status >= 200 && request.status < 300) {
        resolve(payload as UploadResponse);
        return;
      }
      const error = (payload as { error?: { code?: string; message?: string; details?: string[] } })
        ?.error;
      reject(
        new ApiError(
          request.status,
          error?.code ?? 'UPLOAD_FAILED',
          error?.message ?? 'Upload failed',
          error?.details,
        ),
      );
    });
    request.addEventListener('error', () => {
      reject(new ApiError(0, 'NETWORK_ERROR', 'The server could not be reached.'));
    });
    const form = new FormData();
    form.append('file', file, file.name);
    request.send(form);
  });
}

export function createConversion(
  uploadId: string,
  options: ConversionOptions,
): Promise<JobResponse> {
  return apiFetch<JobResponse>('/conversions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uploadId, ...options }),
  });
}

export function getJob(jobId: string): Promise<JobResponse> {
  return apiFetch<JobResponse>(`/conversions/${jobId}`);
}

export function downloadUrl(jobId: string): string {
  return `${apiBase()}/conversions/${jobId}/download`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}
