import crypto from "node:crypto";
import { env } from "../../config/env.js";
import { canonicalJson, signHmacSha256, verifyHmacSha256 } from "../../utils/crypto.js";
import { unprocessable } from "../../utils/errors.js";

export interface QrisCreateChargeInput {
  merchantRef: string;
  amountIdr: string;
  orderNo: string;
  expiresAtIso: string;
}

export interface QrisCreateChargeResult {
  provider: string;
  merchantRef: string;
  qrPayload: string;
  expiresAtIso: string;
}

export interface QrisWebhookPayload {
  event_id: string;
  merchant_id: string;
  merchant_ref: string;
  provider_ref: string;
  amount: string;
  currency: string;
  status: "SUCCEEDED" | "FAILED" | "EXPIRED";
  paid_at?: string;
}

export interface QrisProviderAdapter {
  readonly providerName: string;
  createDynamicQr(input: QrisCreateChargeInput): Promise<QrisCreateChargeResult>;
  verifyWebhookSignature(rawBodyCanonical: string, signatureHeader: string): boolean;
  validateWebhookMetadata(payload: QrisWebhookPayload): { valid: boolean; reason?: string };
  signSimulatedWebhook(payload: QrisWebhookPayload): string;
}

class SimulatedQrisAdapter implements QrisProviderAdapter {
  public readonly providerName = "simulated";

  async createDynamicQr(input: QrisCreateChargeInput): Promise<QrisCreateChargeResult> {
    // Deterministic EMVCo-like simulated QRIS string (clearly tagged SIMULATED — never real money)
    const checksum = crypto
      .createHash("sha256")
      .update(`${env.qrisMerchantId}:${input.merchantRef}:${input.amountIdr}`)
      .digest("hex")
      .slice(0, 8)
      .toUpperCase();

    const qrPayload = `00020101021226SIMULATED-OMONOMON-520458125303360540${input.amountIdr}5802ID5914OMON OMON SIM6007JAKARTA62${input.merchantRef}6304${checksum}`;

    return {
      provider: this.providerName,
      merchantRef: input.merchantRef,
      qrPayload,
      expiresAtIso: input.expiresAtIso
    };
  }

  verifyWebhookSignature(rawBodyCanonical: string, signatureHeader: string): boolean {
    return verifyHmacSha256(env.qrisWebhookSecret, rawBodyCanonical, signatureHeader);
  }

  validateWebhookMetadata(payload: QrisWebhookPayload): { valid: boolean; reason?: string } {
    if (payload.merchant_id !== env.qrisMerchantId) {
      return { valid: false, reason: `Merchant ID tidak cocok (${payload.merchant_id})` };
    }
    if (payload.currency !== "IDR") {
      return { valid: false, reason: `Mata uang harus IDR, diterima ${payload.currency}` };
    }
    if (!payload.provider_ref || payload.provider_ref.trim().length < 3) {
      return { valid: false, reason: "Referensi penyedia wajib diisi" };
    }
    return { valid: true };
  }

  signSimulatedWebhook(payload: QrisWebhookPayload): string {
    return signHmacSha256(env.qrisWebhookSecret, canonicalJson(payload));
  }
}

const simulatedAdapter = new SimulatedQrisAdapter();

export function getQrisAdapter(providerName?: string): QrisProviderAdapter {
  const name = (providerName || env.qrisProvider || "simulated").toLowerCase();
  if (name === "simulated" || name === "static_manual") {
    return simulatedAdapter;
  }
  if (!env.qrisProductionEnabled) {
    throw unprocessable(
      `Penyedia QRIS produksi '${name}' belum diaktifkan. Gunakan penyedia simulasi selama pengembangan/pengujian.`,
      "QRIS_PRODUCTION_DISABLED"
    );
  }
  throw unprocessable(
    `Adapter untuk penyedia QRIS '${name}' memerlukan integrasi dan kredensial terverifikasi dari pemilik.`,
    "QRIS_PROVIDER_NOT_CONFIGURED"
  );
}
