import { literal } from 'sequelize'
import {
  AllowNull,
  Column,
  CreatedAt,
  DataType,
  Default,
  Is,
  Table,
  UpdatedAt
} from 'sequelize-typescript'
import { SequelizeModel, throwIfNotValid } from '../shared/index.js'

function isNonEmptyString (value: unknown) {
  return typeof value === 'string' && value.trim().length > 0
}

@Table({
  tableName: 'httpImportProxyCookie',
  indexes: [
    {
      fields: [ 'enabled', 'sortWeight', 'id' ]
    }
  ]
})
export class HttpImportProxyCookieModel extends SequelizeModel<HttpImportProxyCookieModel> {
  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date

  @AllowNull(true)
  @Default(null)
  @Column(DataType.STRING(255))
  declare label: string | null

  @AllowNull(false)
  @Is('HttpImportProxyUrl', value => throwIfNotValid(value, isNonEmptyString, 'proxyUrl'))
  @Column(DataType.TEXT)
  declare proxyUrl: string

  @AllowNull(false)
  @Is('HttpImportCookiesBody', value => throwIfNotValid(value, isNonEmptyString, 'cookiesBody'))
  @Column(DataType.TEXT)
  declare cookiesBody: string

  @AllowNull(false)
  @Default(true)
  @Column
  declare enabled: boolean

  @AllowNull(false)
  @Default(0)
  @Column
  declare sortWeight: number

  // ---------------------------------------------------------------------------

  static load (id: number) {
    return HttpImportProxyCookieModel.findByPk(id)
  }

  static countEnabled () {
    return HttpImportProxyCookieModel.unscoped().count({ where: { enabled: true } })
  }

  /**
   * Random enabled row, biased toward lower sortWeight (then random among ties).
   */
  static pickRandomForImport () {
    return HttpImportProxyCookieModel.findOne({
      where: { enabled: true },
      order: literal('"sortWeight" ASC, RANDOM()') as any
    })
  }

  static listAll () {
    return HttpImportProxyCookieModel.unscoped().findAll({
      order: [ [ 'sortWeight', 'ASC' ], [ 'id', 'ASC' ] ]
    })
  }

  // ---------------------------------------------------------------------------

  toSummaryJSON () {
    return {
      id: this.id,
      label: this.label,
      proxyHostPort: proxyHostPortFromUrl(this.proxyUrl),
      enabled: this.enabled,
      sortWeight: this.sortWeight,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    }
  }

  toAdminJSON () {
    return {
      ...this.toSummaryJSON(),
      proxyUrl: this.proxyUrl,
      cookiesBody: this.cookiesBody
    }
  }
}

function proxyHostPortFromUrl (proxyUrl: string): string {
  try {
    const u = new URL(proxyUrl)
    const port = u.port || (u.protocol === 'https:' ? '443' : u.protocol === 'http:' ? '80' : '')

    return port ? `${u.hostname}:${port}` : u.hostname
  } catch {
    return '[invalid]'
  }
}
