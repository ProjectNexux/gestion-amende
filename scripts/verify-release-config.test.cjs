const test=require('node:test'),assert=require('node:assert/strict');const{verifyReleaseConfig:verify}=require('./verify-release-config.cjs');const config=require('../vercel.json');
test('production configuration retains intake, maintenance and full processing duration',()=>assert.doesNotThrow(()=>verify(config)));
test('a build-only override cannot silently remove email intake again',()=>assert.throws(()=>verify({buildCommand:'prisma generate && next build'}),/relève automatique/));
test('removing or shortening any scan task blocks the release',()=>{for(const key of ['poll','process']){const invalid=structuredClone(config);invalid.functions[`src/app/api/scan-email/${key}/route.ts`].maxDuration=60;assert.throws(()=>verify(invalid),/300 secondes/);}});
test("daily digest schedule is required alongside intake and maintenance",()=>{
 const copy=structuredClone(config)
 copy.crons=copy.crons.filter(c=>c.path!=="/api/cron/document-digest")
 assert.throws(()=>verify(copy),/récapitulatif/)
})
