import { UserRight } from '@peertube/peertube-models'
import express from 'express'
import { body, param } from 'express-validator'
import {
  areValidationErrors,
  checkCanManageVideo,
  doesVideoExist,
  isValidVideoIdParam
} from './shared/index.js'
import { VAPR_SEGMENTS } from '@server/lib/vapr/constants.js'

export const listVideoVaprPhrasesValidator = [
  isValidVideoIdParam('videoId'),

  async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (areValidationErrors(req, res)) return
    if (!await doesVideoExist(req.params.videoId, res)) return

    const user = res.locals.oauth.token.User
    if (!await checkCanManageVideo({
      user,
      video: res.locals.videoAll,
      right: UserRight.UPDATE_ANY_VIDEO,
      req,
      res,
      checkIsLocal: true,
      checkIsOwner: false
    })) return

    return next()
  }
]

export const addVideoVaprPhraseValidator = [
  isValidVideoIdParam('videoId'),

  body('segment')
    .custom(v => (VAPR_SEGMENTS as readonly string[]).includes(String(v || '').toLowerCase()))
    .withMessage('Invalid segment'),

  body('phrase')
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Phrase is required'),

  async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (areValidationErrors(req, res)) return
    if (!await doesVideoExist(req.params.videoId, res)) return

    const user = res.locals.oauth.token.User
    if (!await checkCanManageVideo({
      user,
      video: res.locals.videoAll,
      right: UserRight.UPDATE_ANY_VIDEO,
      req,
      res,
      checkIsLocal: true,
      checkIsOwner: false
    })) return

    return next()
  }
]

export const bulkDeleteVideoVaprPhrasesValidator = [
  isValidVideoIdParam('videoId'),

  body('ids')
    .isArray({ min: 1 })
    .withMessage('ids array is required'),

  async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (areValidationErrors(req, res)) return
    if (!await doesVideoExist(req.params.videoId, res)) return

    const user = res.locals.oauth.token.User
    if (!await checkCanManageVideo({
      user,
      video: res.locals.videoAll,
      right: UserRight.UPDATE_ANY_VIDEO,
      req,
      res,
      checkIsLocal: true,
      checkIsOwner: false
    })) return

    return next()
  }
]

export const recomputeVideoVaprValidator = [
  isValidVideoIdParam('videoId'),

  body('extract')
    .optional()
    .isBoolean(),

  async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (areValidationErrors(req, res)) return
    if (!await doesVideoExist(req.params.videoId, res)) return

    const user = res.locals.oauth.token.User
    if (!await checkCanManageVideo({
      user,
      video: res.locals.videoAll,
      right: UserRight.UPDATE_ANY_VIDEO,
      req,
      res,
      checkIsLocal: true,
      checkIsOwner: false
    })) return

    return next()
  }
]

export const listGlobalIgnoredPhrasesValidator = [
  async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  return next()
  }
]

export const addGlobalIgnoredPhraseValidator = [
  body('phrase')
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Phrase is required'),

  async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (areValidationErrors(req, res)) return
    return next()
  }
]

export const deleteGlobalIgnoredPhraseValidator = [
  param('id')
    .isInt()
    .withMessage('Invalid id'),

  async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (areValidationErrors(req, res)) return
    return next()
  }
]
