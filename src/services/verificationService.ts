import { VerificationResult } from '../types';
import { apiClient } from './apiClient';

const RESULT_CACHE_PREFIX = 'verifyai_result_';

export function cacheResultForRefresh(result: VerificationResult): void {
  if (!result?.id) return;
  try {
    sessionStorage.setItem(`${RESULT_CACHE_PREFIX}${result.id}`, JSON.stringify(result));
    sessionStorage.setItem(`${RESULT_CACHE_PREFIX}latest`, JSON.stringify(result));
  } catch {
    // If sessionStorage quota is exceeded (e.g. huge dataUrl), cache without raw base64 preview
    try {
      const { imageUrl, ...rest } = result;
      const lightweight: VerificationResult = {
        ...rest,
        imageUrl: imageUrl && !imageUrl.startsWith('data:') ? imageUrl : undefined,
        imagePreviewUnavailable: Boolean(imageUrl && imageUrl.startsWith('data:')),
      };
      sessionStorage.setItem(`${RESULT_CACHE_PREFIX}${result.id}`, JSON.stringify(lightweight));
      sessionStorage.setItem(`${RESULT_CACHE_PREFIX}latest`, JSON.stringify(lightweight));
    } catch {
      // ignore
    }
  }
}

export function getCachedResultForRefresh(id?: string | null): VerificationResult | null {
  try {
    const key = id ? `${RESULT_CACHE_PREFIX}${id}` : `${RESULT_CACHE_PREFIX}latest`;
    const raw = sessionStorage.getItem(key);
    if (raw) return JSON.parse(raw) as VerificationResult;
  } catch {
    // ignore
  }
  return null;
}

export const verificationService = {
  async verifyText(text: string, userEmail: string): Promise<VerificationResult> {
    const res = await apiClient.post('/verify/text', {
      text: text.trim(),
      email: userEmail.trim().toLowerCase(),
    });

    if (res.success && res.result) {
      cacheResultForRefresh(res.result);
      return res.result;
    }
    throw new Error(res.error || 'Live verification is currently unavailable. Please try again.');
  },

  async verifyImage(
    fileData: { name: string; dataUrl: string; size: number; width?: number; height?: number },
    userEmail: string
  ): Promise<VerificationResult> {
    const res = await apiClient.post('/verify/image', {
      name: fileData.name,
      dataUrl: fileData.dataUrl,
      width: fileData.width,
      height: fileData.height,
      email: userEmail.trim().toLowerCase(),
    });

    if (res.success && res.result) {
      cacheResultForRefresh(res.result);
      return res.result;
    }
    throw new Error(res.error || 'Image verification failed.');
  },
};
