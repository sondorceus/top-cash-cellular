// The coupon / referral credit's own line on a multi-device counter-offer.
// A shared name so the email and /counter page don't count it as a device.
export const BONUS_LINE = "Coupon / referral bonus";
export const isBonusLine = (device?: string) => device === BONUS_LINE;
