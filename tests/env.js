process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-1234567890';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL ||
  'postgres://amka:amka@localhost:5432/amka_test';
process.env.DB_SSL = 'false';
process.env.PUBLIC_BASE_URL = 'https://api.example.test';
process.env.DISABLE_SCHEDULER = 'true';
process.env.API_RATE_LIMIT = '100000';
process.env.AUTH_RATE_LIMIT = '100000';
process.env.PRAYER_RATE_LIMIT = '100000';
process.env.RESET_RATE_LIMIT = '100000';
delete process.env.R2_PUBLIC_URL;
delete process.env.CLOUDFLARE_ACCOUNT_ID;
delete process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
