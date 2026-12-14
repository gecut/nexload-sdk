/**
 * Seal purpose of payment credentials. CMS seals and API opens with this same value, so a value
 * sealed for another nexload package never opens as payment credentials.
 */
export const PAYMENT_SEAL_PURPOSE = "nexload:payment";
