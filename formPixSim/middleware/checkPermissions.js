/**
 * Middleware for checking permissions
 */

const logger = require('../utils/logger');
const { formbarFetch, extractErrorMessage, checkAuxiliaryAccess } = require('../utils/formbar-http');
const { getFormbarApiBase } = require('../utils/formbar-urls');

/**
 * Check user permissions
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Express next callback.
 * @returns {Promise<void>} Resolves when middleware finishes.
 */
async function checkPermissions(req, res, next) {
	try {
		const { config, REQUIRED_PERMISSION, classId } = require('../state');
		
		let apiKey = req.headers.api

		if (!req.url) {
			logger.warn('Permission check failed: Missing URL');
			res.status(400).json({ error: 'Missing URL' })
			return
		}

		let urlPath = req.url

		// Clean up URL path by removing query parameters and trailing slash
		if (urlPath.indexOf('?') != -1) {
			urlPath = urlPath.slice(0, urlPath.indexOf('?'))
		}
		if (urlPath[urlPath.length - 1] == '/') {
			urlPath = urlPath.slice(0, urlPath.length - 1)
		}

		if (urlPath == '' || urlPath == 'socket.io/socket.io.js' || urlPath == '/') {
			next()
			return
		}

		if (!apiKey) {
			logger.warn('Permission check failed: Missing API key', { url: req.url });
			res.status(400).json({ error: 'Missing API key' })
			return
		}

		const apiBase = getFormbarApiBase();
		if (!apiBase) {
			logger.warn('Permission check failed: Formbar API URL is not configured');
			res.status(500).json({ error: 'Formbar API URL is not configured' })
			return
		}

		const query = new URLSearchParams({
			api: String(apiKey),
			permissionType: String(REQUIRED_PERMISSION),
			classId: classId == null ? '' : String(classId),
		});

		// Verify API key permissions with the Formbar service
		let response = await formbarFetch(`${apiBase}/apiPermissionCheck?${query.toString()}`, {
			method: 'GET',
			headers: {
				api: config.api,
				Accept: 'application/json',
			}
		});

		let data = {};
		try {
			data = await response.json();
		} catch {
			data = {};
		}

		const permissionError = data?.error || (data?.success === false ? extractErrorMessage(data, response.status) : null);
		const allowed = data?.data?.allowed ?? data?.allowed;
		if (permissionError || response.status !== 200 || allowed === false) {
			const fallback = await checkAuxiliaryAccess(apiKey, classId);
			if (!fallback.allowed) {
				const errorMessage = fallback.error || (typeof permissionError === 'string' ? permissionError : extractErrorMessage(data, response.status));
				logger.warn('Permission check failed', { error: errorMessage, url: req.url, apiKey });
				res.status(fallback.status || response.status || 403).json({ status: errorMessage })
				return
			}
		}

		next()
	} catch (err) {
		logger.warn('Permission check failed with server error', { error: err.message });
		res.status(500).json({ error: 'There was a server error try again' })
		return
	}
}

module.exports = checkPermissions;
