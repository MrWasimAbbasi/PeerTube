import { HttpStatusCode, UserRight } from '@peertube/peertube-models'
import express from 'express'
import { body, param } from 'express-validator'
import { isIdValid } from '@server/helpers/custom-validators/misc.js'
import { logger } from '@server/helpers/logger.js'
import { HttpImportProxyCookieModel } from '@server/models/http-import-proxy-cookie/http-import-proxy-cookie.js'
import {
  apiRateLimiter,
  asyncMiddleware,
  authenticate,
  ensureUserHasRight,
  openapiOperationDoc
} from '../../middlewares/index.js'
import { areValidationErrors } from '../../middlewares/validators/shared/utils.js'

const httpImportProxyCookiesRouter = express.Router()

httpImportProxyCookiesRouter.use(apiRateLimiter)

const PROXY_URL_MAX = 2000
const COOKIES_BODY_MAX = 2_000_000
const LABEL_MAX = 255

function runValidators (req: express.Request, res: express.Response, next: express.NextFunction) {
  if (areValidationErrors(req, res)) return

  return next()
}

const createValidators = [
  body('proxyUrl').trim().notEmpty().isLength({ max: PROXY_URL_MAX }),
  body('cookiesBody').notEmpty().isLength({ max: COOKIES_BODY_MAX }),
  body('label').optional({ values: 'null' }).trim().isLength({ max: LABEL_MAX }),
  body('enabled').optional().isBoolean(),
  body('sortWeight').optional().isInt()
]

const updateValidators = [
  body('proxyUrl').optional().trim().notEmpty().isLength({ max: PROXY_URL_MAX }),
  body('cookiesBody').optional().notEmpty().isLength({ max: COOKIES_BODY_MAX }),
  body('label').optional({ values: 'null' }).trim().isLength({ max: LABEL_MAX }),
  body('enabled').optional().isBoolean(),
  body('sortWeight').optional().isInt()
]

httpImportProxyCookiesRouter.get('/',
  openapiOperationDoc({ operationId: 'listHttpImportProxyCookies' }),
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_CONFIGURATION),
  asyncMiddleware(listHttpImportProxyCookies)
)

httpImportProxyCookiesRouter.get('/:id',
  openapiOperationDoc({ operationId: 'getHttpImportProxyCookie' }),
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_CONFIGURATION),
  param('id').custom(isIdValid),
  runValidators,
  asyncMiddleware(getHttpImportProxyCookie)
)

httpImportProxyCookiesRouter.post('/',
  openapiOperationDoc({ operationId: 'createHttpImportProxyCookie' }),
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_CONFIGURATION),
  ...createValidators,
  runValidators,
  asyncMiddleware(createHttpImportProxyCookie)
)

httpImportProxyCookiesRouter.put('/:id',
  openapiOperationDoc({ operationId: 'updateHttpImportProxyCookie' }),
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_CONFIGURATION),
  param('id').custom(isIdValid),
  ...updateValidators,
  runValidators,
  asyncMiddleware(updateHttpImportProxyCookie)
)

httpImportProxyCookiesRouter.delete('/:id',
  openapiOperationDoc({ operationId: 'deleteHttpImportProxyCookie' }),
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_CONFIGURATION),
  param('id').custom(isIdValid),
  runValidators,
  asyncMiddleware(deleteHttpImportProxyCookie)
)

// ---------------------------------------------------------------------------

export {
  httpImportProxyCookiesRouter
}

// ---------------------------------------------------------------------------

async function listHttpImportProxyCookies (req: express.Request, res: express.Response) {
  const rows = await HttpImportProxyCookieModel.listAll()

  return res.json(rows.map(r => r.toSummaryJSON()))
}

async function getHttpImportProxyCookie (req: express.Request, res: express.Response) {
  const row = await HttpImportProxyCookieModel.load(+req.params.id)

  if (!row) return res.fail({ status: HttpStatusCode.NOT_FOUND_404, message: 'HTTP import proxy/cookie pair not found.' })

  return res.json(row.toAdminJSON())
}

async function createHttpImportProxyCookie (req: express.Request, res: express.Response) {
  const row = await HttpImportProxyCookieModel.create({
    label: req.body.label ?? null,
    proxyUrl: req.body.proxyUrl,
    cookiesBody: req.body.cookiesBody,
    enabled: req.body.enabled !== false,
    sortWeight: typeof req.body.sortWeight === 'number' ? req.body.sortWeight : 0
  })

  logger.info('Created HTTP import proxy/cookie pair id %d.', row.id)

  return res.json(row.toAdminJSON())
}

async function updateHttpImportProxyCookie (req: express.Request, res: express.Response) {
  const row = await HttpImportProxyCookieModel.load(+req.params.id)

  if (!row) return res.fail({ status: HttpStatusCode.NOT_FOUND_404, message: 'HTTP import proxy/cookie pair not found.' })

  const proxyUrl = req.body.proxyUrl !== undefined ? req.body.proxyUrl : row.proxyUrl
  const cookiesBody = req.body.cookiesBody !== undefined ? req.body.cookiesBody : row.cookiesBody
  const importCredentialsChanged = proxyUrl !== row.proxyUrl || cookiesBody !== row.cookiesBody

  await row.update({
    label: req.body.label !== undefined ? req.body.label : row.label,
    proxyUrl,
    cookiesBody,
    enabled: req.body.enabled !== undefined ? !!req.body.enabled : row.enabled,
    sortWeight: typeof req.body.sortWeight === 'number' ? req.body.sortWeight : row.sortWeight,
    rateLimited: importCredentialsChanged ? false : row.rateLimited
  })

  logger.info('Updated HTTP import proxy/cookie pair id %d.', row.id)

  return res.json(row.toAdminJSON())
}

async function deleteHttpImportProxyCookie (req: express.Request, res: express.Response) {
  const row = await HttpImportProxyCookieModel.load(+req.params.id)

  if (!row) return res.fail({ status: HttpStatusCode.NOT_FOUND_404, message: 'HTTP import proxy/cookie pair not found.' })

  await row.destroy()
  logger.info('Deleted HTTP import proxy/cookie pair id %d.', row.id)

  return res.status(HttpStatusCode.NO_CONTENT_204).end()
}
