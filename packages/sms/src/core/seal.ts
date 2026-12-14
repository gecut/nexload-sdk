/**
 * Seal purpose of SMS provider credentials. CMS seals and API opens with this same value, so a value
 * sealed for another nexload package (payment) never opens as SMS credentials.
 */
export const SMS_SEAL_PURPOSE = "nexload:sms";
