import api from '@/services/api';
import type {
  APIResponse,
  CompanyLicenseSummary,
  LicenseActivationRequestCreate,
  LicenseActivationRequestResponse,
  LicenseCurrentStateResponse,
  LicenseRenewalPreviewRequest,
  LicenseRenewalPreviewResponse,
  LicenseRenewalStartRequest,
  SeatChangePreviewResponse,
} from '@/types';

export async function getCurrentLicenseState(): Promise<LicenseCurrentStateResponse> {
  const { data } = await api.get<APIResponse<LicenseCurrentStateResponse>>('/api/v1/licenses/current');
  return data.data!;
}

export async function startCompanyLicense(
  payload: LicenseActivationRequestCreate,
): Promise<LicenseActivationRequestResponse> {
  const { data } = await api.post<APIResponse<LicenseActivationRequestResponse>>(
    '/api/v1/licenses/start',
    payload,
  );
  return data.data!;
}

export async function previewLicenseRenewal(
  payload: LicenseRenewalPreviewRequest,
): Promise<LicenseRenewalPreviewResponse> {
  const { data } = await api.post<APIResponse<LicenseRenewalPreviewResponse>>(
    '/api/v1/licenses/renewal/preview',
    payload,
  );
  return data.data!;
}

export async function startLicenseRenewal(
  payload: LicenseRenewalStartRequest,
): Promise<LicenseActivationRequestResponse> {
  const { data } = await api.post<APIResponse<LicenseActivationRequestResponse>>(
    '/api/v1/licenses/renewal/start',
    payload,
  );
  return data.data!;
}

export async function previewSeatChange(target_seat_count: number): Promise<SeatChangePreviewResponse> {
  const { data } = await api.post<APIResponse<SeatChangePreviewResponse>>(
    '/api/v1/licenses/seat-change/preview',
    { target_seat_count },
  );
  return data.data!;
}

export async function startSeatChange(payload: {
  target_seat_count: number;
  payment_method: 'card' | 'bank';
}): Promise<LicenseActivationRequestResponse> {
  const { data } = await api.post<APIResponse<LicenseActivationRequestResponse>>(
    '/api/v1/licenses/seat-change/start',
    payload,
  );
  return data.data!;
}

export async function applySeatDecrease(target_seat_count: number): Promise<CompanyLicenseSummary> {
  const { data } = await api.post<APIResponse<CompanyLicenseSummary>>(
    '/api/v1/licenses/seat-change/decrease',
    { target_seat_count },
  );
  return data.data!;
}
