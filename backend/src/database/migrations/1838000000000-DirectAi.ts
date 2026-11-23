import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ИИ-ассистент «Директа» (23.11.2026,
 * docs/superpowers/specs/2026-11-23-direct-ai-leads-design.md):
 *  - сообщения: «написал ИИ» и расшифровка голосового клиента;
 *  - лиды: «от ИИ» (не идёт в KPI «Новые компании») и ссылка на прошлый лид
 *    вернувшегося клиента;
 *  - разговоры ИИ по чатам и журнал передач менеджерам.
 * Поля повторяют direct-ai.entity.ts, direct.entity.ts, client-lead.entity.ts.
 */
export class DirectAi1838000000000 implements MigrationInterface {
  name = 'DirectAi1838000000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS "byAi" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS transcript text NULL`);
    await q.query(`ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS "fromAi" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS "previousLeadId" uuid NULL`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS direct_ai_sessions (
        "conversationId" uuid PRIMARY KEY,
        state varchar(12) NOT NULL DEFAULT 'active',
        name varchar(200) NULL,
        phone varchar(32) NULL,
        direction varchar(16) NULL,
        "phoneAsks" int NOT NULL DEFAULT 0,
        summary text NULL,
        "stopReason" varchar(32) NULL,
        "busyUntil" timestamptz NULL,
        "busyToken" varchar(36) NULL,
        "answeredUntil" timestamptz NULL,
        "lastAiAt" timestamptz NULL,
        error text NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_direct_ai_sessions_state" ON direct_ai_sessions (state)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS direct_ai_handovers (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "conversationId" uuid NOT NULL,
        "leadId" uuid NULL,
        "managerId" uuid NULL,
        reason varchar(20) NOT NULL,
        direction varchar(16) NULL,
        topic varchar(80) NULL,
        "onShift" boolean NOT NULL DEFAULT false,
        "leadStatus" varchar(16) NULL,
        "clockStartAt" timestamptz NULL,
        "contactedAt" timestamptz NULL,
        "alertedAt" timestamptz NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_direct_ai_handovers_manager" ON direct_ai_handovers ("managerId", "createdAt")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_direct_ai_handovers_conversation" ON direct_ai_handovers ("conversationId")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS direct_ai_handovers`);
    await q.query(`DROP TABLE IF EXISTS direct_ai_sessions`);
    await q.query(`ALTER TABLE client_leads DROP COLUMN IF EXISTS "previousLeadId"`);
    await q.query(`ALTER TABLE client_leads DROP COLUMN IF EXISTS "fromAi"`);
    await q.query(`ALTER TABLE direct_messages DROP COLUMN IF EXISTS transcript`);
    await q.query(`ALTER TABLE direct_messages DROP COLUMN IF EXISTS "byAi"`);
  }
}
