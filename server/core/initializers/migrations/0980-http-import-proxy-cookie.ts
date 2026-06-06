import * as Sequelize from 'sequelize'

async function up (utils: {
  transaction: Sequelize.Transaction
  queryInterface: Sequelize.QueryInterface
  sequelize: Sequelize.Sequelize
}): Promise<void> {
  const query = `
CREATE TABLE IF NOT EXISTS "httpImportProxyCookie" (
  "id" SERIAL,
  "label" VARCHAR(255),
  "proxyUrl" TEXT NOT NULL,
  "cookiesBody" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "sortWeight" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL,
  "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
  PRIMARY KEY ("id")
)`

  await utils.sequelize.query(query, { transaction: utils.transaction })

  await utils.sequelize.query(
    'CREATE INDEX IF NOT EXISTS "httpImportProxyCookie_enabled_sort_idx" ON "httpImportProxyCookie" ("enabled", "sortWeight", "id")',
    { transaction: utils.transaction }
  )
}

function down (options) {
  throw new Error('Not implemented.')
}

export {
  down,
  up
}
