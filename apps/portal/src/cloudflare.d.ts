interface CloudflareEnv {
  DB: D1Database;
  /** Private R2 bucket for the onboarding payment receipts (submissions/<id>/<random>.<ext>). Never served publicly. */
  PORTAL_FILES: R2Bucket;
  APP_URL?: string;
  BUSINESS_TIME_ZONE?: string;
  GHL_PRIVATE_TOKEN?: string;
  GHL_LOCATION_ID?: string;
  REQUIRED_CONTACT_TYPE?: string;
}
