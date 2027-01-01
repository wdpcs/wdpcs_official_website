'use strict';

const crypto = require('node:crypto');
const express = require('express');
const config = require('../config/env');
const { getClientIp } = require('../utils/audit');
const { createRateLimiter } = require('../middleware/rateLimit');
const { normalizeMemberName, normalizeMemberNumber } = require('../utils/dividendExcel');

const CHALLENGE_WINDOW_MS = 15 * 60 * 1000;
const FAILED_THRESHOLD_FOR_CHALLENGE = 5;

function createChallengeToken(answerStr, secret) {
  const exp = Date.now() + 5 * 60 * 1000;
  const payload = `${exp}:${answerStr}`;
  const sig = crypto.createHmac('sha256', secret || 'wdpcs-dividend-challenge').update(payload).digest('hex');
  return `${exp}.${sig}`;
}

function verifyChallengeToken(token, userAnswer, secret) {
  if (!token || !userAnswer) return false;
  const parts = String(token).split('.');
  if (parts.length !== 2) return false;
  const [expStr, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const payload = `${expStr}:${String(userAnswer).trim()}`;
  const expected = crypto.createHmac('sha256', secret || 'wdpcs-dividend-challenge').update(payload).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
  } catch (_) {
    return false;
  }
}

function createDividendPublicRouter({ getDb }) {
  const router = express.Router();
  const failedAttempts = new Map();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of failedAttempts.entries()) {
      if (v.resetAt <= now) failedAttempts.delete(k);
    }
  }, 60 * 1000);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  const searchRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 25,
    keyPrefix: 'dividend-search',
    message: 'Too many search attempts. Please try again after some time.'
  });

  function setNoCachePrivateHeaders(res) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }

  // Public declaration configuration (NEVER returns member records)
  router.get('/config', (req, res) => {
    const db = getDb();
    const publishedDeclarations = db.prepare(`
      SELECT financial_year, declaration_date, distribution_start_date, dividend_percentage,
             announcement_title, announcement_description, homepage_card_enabled, public_enquiry_enabled,
             active_import_id, updated_at
      FROM dividend_declarations
      WHERE publication_status = 'Published'
      ORDER BY financial_year DESC, id DESC
    `).all();

    const enquiryYears = publishedDeclarations
      .filter(d => d.public_enquiry_enabled === 1)
      .map(d => ({
        financialYear: d.financial_year,
        declarationDate: d.declaration_date,
        distributionStartDate: d.distribution_start_date,
        dividendPercentage: d.dividend_percentage,
        hasPublishedRecords: Boolean(d.active_import_id)
      }));

    const homepageDeclaration = publishedDeclarations.find(d => d.homepage_card_enabled === 1) || null;

    res.setHeader('Cache-Control', 'public, max-age=30');
    return res.json({
      ok: true,
      enquiryAvailable: enquiryYears.some(y => y.hasPublishedRecords),
      financialYears: enquiryYears,
      homepageCard: homepageDeclaration
        ? {
            enabled: true,
            financialYear: homepageDeclaration.financial_year,
            declarationDate: homepageDeclaration.declaration_date,
            distributionStartDate: homepageDeclaration.distribution_start_date,
            dividendPercentage: homepageDeclaration.dividend_percentage,
            title: homepageDeclaration.announcement_title,
            description: homepageDeclaration.announcement_description
          }
        : { enabled: false }
    });
  });

  // Strict server-side verified dividend lookup
  router.post('/search', searchRateLimiter, (req, res) => {
    setNoCachePrivateHeaders(res);

    const ip = getClientIp(req);
    const now = Date.now();
    let failEntry = failedAttempts.get(ip);
    if (!failEntry || failEntry.resetAt <= now) {
      failEntry = { count: 0, resetAt: now + CHALLENGE_WINDOW_MS };
    }

    const body = req.body || {};

    // Progressive anti-abuse challenge after repeated failed attempts
    if (failEntry.count >= FAILED_THRESHOLD_FOR_CHALLENGE) {
      const validChallenge = verifyChallengeToken(body.challengeToken, body.challengeAnswer, config.sessionSecret);
      if (!validChallenge) {
        const a = crypto.randomInt(2, 10);
        const b = crypto.randomInt(1, 9);
        const question = `Security verification: What is ${a} + ${b}?`;
        const token = createChallengeToken(String(a + b), config.sessionSecret);
        return res.status(403).json({
          ok: false,
          challengeRequired: true,
          challengeQuestion: question,
          challengeToken: token,
          error: 'Please complete the verification check before searching again.'
        });
      }
    }

    const financialYear = String(body.financialYear || '').trim();
    const rawName = String(body.memberName || '');
    const rawNumber = String(body.memberNumber || '');

    const normName = normalizeMemberName(rawName);
    const normNumber = normalizeMemberNumber(rawNumber);

    if (!normName && !normNumber) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter your member name, membership number, or last 4 digits of your membership number.'
      });
    }

    if (normName && !normNumber && normName.length < 2) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter at least 2 characters of the member name, or enter your membership number.'
      });
    }

    try {
      const db = getDb();
      let decl;
      if (financialYear) {
        decl = db.prepare(`
          SELECT d.*, i.published_at AS active_published_at
          FROM dividend_declarations d
          LEFT JOIN dividend_imports i ON i.id = d.active_import_id
          WHERE d.financial_year = ? AND d.publication_status = 'Published' AND d.public_enquiry_enabled = 1
          LIMIT 1
        `).get(financialYear);
      } else {
        decl = db.prepare(`
          SELECT d.*, i.published_at AS active_published_at
          FROM dividend_declarations d
          LEFT JOIN dividend_imports i ON i.id = d.active_import_id
          WHERE d.publication_status = 'Published' AND d.public_enquiry_enabled = 1
          ORDER BY d.financial_year DESC, d.id DESC
          LIMIT 1
        `).get();
      }

      if (!decl || !decl.active_import_id) {
        return res.status(503).json({
          ok: false,
          unavailable: true,
          error: 'Dividend information is currently unavailable. Please contact the Society office for further details.'
        });
      }

      const escapeLike = s => String(s).replace(/[\\%_]/g, '\\$&');
      const isLast4Query = /^\d{4}$/.test(normNumber);

      let matches = [];
      if (normName && normNumber) {
        // Supports full or partial name + full member number or last 4 digits
        const nameLike = `%${escapeLike(normName)}%`;
        if (isLast4Query) {
          const numSuffixLike = `%${escapeLike(normNumber)}`;
          matches = db.prepare(`
            SELECT member_name, member_number, address, dividend_amount, updated_at
            FROM dividend_records
            WHERE import_id = ?
              AND (normalised_member_name = ? OR normalised_member_name LIKE ? ESCAPE '\\')
              AND (member_number = ? OR member_number LIKE ? ESCAPE '\\')
            ORDER BY (normalised_member_name = ?) DESC, (member_number = ?) DESC, id ASC
          `).all(decl.active_import_id, normName, nameLike, normNumber, numSuffixLike, normName, normNumber);
        } else {
          matches = db.prepare(`
            SELECT member_name, member_number, address, dividend_amount, updated_at
            FROM dividend_records
            WHERE import_id = ?
              AND (normalised_member_name = ? OR normalised_member_name LIKE ? ESCAPE '\\')
              AND member_number = ?
            ORDER BY (normalised_member_name = ?) DESC, id ASC
          `).all(decl.active_import_id, normName, nameLike, normNumber, normName);
        }
      } else if (normNumber) {
        // Member Number Alone OR Member Number Last 4 Digits
        if (isLast4Query) {
          const numSuffixLike = `%${escapeLike(normNumber)}`;
          matches = db.prepare(`
            SELECT member_name, member_number, address, dividend_amount, updated_at
            FROM dividend_records
            WHERE import_id = ?
              AND (member_number = ? OR member_number LIKE ? ESCAPE '\\')
            ORDER BY (member_number = ?) DESC, id ASC
          `).all(decl.active_import_id, normNumber, numSuffixLike, normNumber);
        } else {
          matches = db.prepare(`
            SELECT member_name, member_number, address, dividend_amount, updated_at
            FROM dividend_records
            WHERE import_id = ?
              AND member_number = ?
            LIMIT 1
          `).all(decl.active_import_id, normNumber);
        }
      } else {
        // Full Name Search OR Partial Name Search (exact matches ranked first, always include partial matches)
        const nameLike = `%${escapeLike(normName)}%`;
        matches = db.prepare(`
          SELECT member_name, member_number, address, dividend_amount, updated_at
          FROM dividend_records
          WHERE import_id = ?
            AND (normalised_member_name = ? OR normalised_member_name LIKE ? ESCAPE '\\')
          ORDER BY (normalised_member_name = ?) DESC, id ASC
        `).all(decl.active_import_id, normName, nameLike, normName);
      }

      if (matches.length === 0) {
        failEntry.count += 1;
        failedAttempts.set(ip, failEntry);
        return res.status(404).json({
          ok: false,
          error: 'We could not find a matching dividend record. Please verify your details or contact the Society office.'
        });
      }

      // Reset failed attempt counter on valid match
      failedAttempts.delete(ip);

      const lastUpdated = decl.active_published_at || decl.updated_at || null;
      const formatRow = r => ({
        memberName: r.member_name,
        memberNumber: r.member_number,
        address: r.address || '',
        financialYear: decl.financial_year,
        declaredDividendAmount: r.dividend_amount,
        lastUpdated
      });

      if (matches.length === 1) {
        return res.json({ ok: true, result: formatRow(matches[0]) });
      }

      return res.json({
        ok: true,
        multiple: true,
        truncated: false,
        matches: matches.map(formatRow)
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: 'We are unable to retrieve the information at the moment. Please try again later.'
      });
    }
  });

  return router;
}

module.exports = {
  createDividendPublicRouter
};
