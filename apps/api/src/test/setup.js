"use strict";
const testDatabase = 'postgres://vinacon_api:dev@localhost:5432/vinacon_test';
const testOwner = 'postgres://vinacon_owner:dev@localhost:5432/vinacon_test';
const databaseUrl = process.env.DATABASE_URL ?? testDatabase;
process.env.DATABASE_URL = databaseUrl;
process.env.OWNER_URL = process.env.OWNER_URL ?? testOwner;
process.env.RUN_JOBS = 'false';
if (!new URL(databaseUrl).pathname.endsWith('/vinacon_test')) {
    throw new Error('Kiểm thử API chỉ được chạy trên CSDL vinacon_test');
}
