import * as Sequelize from 'sequelize'

async function up (utils: {
  transaction: Sequelize.Transaction
  queryInterface: Sequelize.QueryInterface
  sequelize: Sequelize.Sequelize
}): Promise<void> {
  await utils.sequelize.query(
    `CREATE TABLE IF NOT EXISTS "vapr_global_ignored_phrases" (
      "id" SERIAL PRIMARY KEY,
      "phrase" VARCHAR(255) UNIQUE NOT NULL,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    )`,
    { transaction: utils.transaction }
  )

  await utils.sequelize.query(
    `CREATE INDEX IF NOT EXISTS "idx_vapr_global_ignored_phrase"
     ON "vapr_global_ignored_phrases" ("phrase")`,
    { transaction: utils.transaction }
  )

  await utils.sequelize.query(
    `CREATE TABLE IF NOT EXISTS "vapr_video_phrases" (
      "id" SERIAL PRIMARY KEY,
      "video_uuid" UUID NOT NULL,
      "segment" VARCHAR(50) NOT NULL,
      "phrase" VARCHAR(255) NOT NULL,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      CONSTRAINT "unique_video_segment_phrase" UNIQUE ("video_uuid", "segment", "phrase")
    )`,
    { transaction: utils.transaction }
  )

  await utils.sequelize.query(
    `CREATE INDEX IF NOT EXISTS "idx_vapr_video_phrases_lookup"
     ON "vapr_video_phrases" ("video_uuid", "segment")`,
    { transaction: utils.transaction }
  )

  await utils.sequelize.query(
    `CREATE TABLE IF NOT EXISTS "vapr_video_ad_cache" (
      "video_uuid" UUID PRIMARY KEY,
      "creator_id" TEXT,
      "video_api_id" INTEGER,
      "ads_json" JSONB NOT NULL DEFAULT '[]',
      "meta_json" JSONB NOT NULL DEFAULT '{}',
      "computed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    )`,
    { transaction: utils.transaction }
  )
}

function down (options) {
  throw new Error('Not implemented.')
}

export {
  up,
  down
}
