type OtpRecord = {
  otp: string;
  expiresAt: number;
};

const otpStore = new Map<string, OtpRecord>();

export function saveOtp(
  email: string,
  otp: string,
  expiresAt: number
): void {
  otpStore.set(email, {
    otp,
    expiresAt,
  });
}

export function getOtp(email: string): OtpRecord | undefined {
  return otpStore.get(email);
}

export function deleteOtp(email: string): void {
  otpStore.delete(email);
}