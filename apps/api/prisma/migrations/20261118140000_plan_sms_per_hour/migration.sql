-- Teto de SMS por hora por aparelho no envio ativo, conforme o plano.
ALTER TABLE "Plan" ADD COLUMN "maxSmsPerHour" INTEGER NOT NULL DEFAULT 100;
UPDATE "Plan" SET "maxSmsPerHour" = 200 WHERE "code" = 'profissional';
UPDATE "Plan" SET "maxSmsPerHour" = 300 WHERE "code" = 'agencia';
