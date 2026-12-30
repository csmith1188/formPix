/**
 * Middleware for checking permissions
 */

const logger = require('../utils/logger');
const { formbarFetch, extractErrorMessage, checkAuxiliaryAccess } = require('../utils/formbar-http');
const { getFormbarApiBase } = require('../utils/formbar-urls');

/**
 * Check user permissions
 */
async function checkPermissions(req, res, next) {
	try {
		const { config, REQUIRED_PERMISSION, classId, permissionCache } = require('../state');
		
		let apiKey = req.headers.api

		if (!req.url) {
			res.status(400).json({ source: 'Formpix', error: 'Missing URL' })
			logger.warn('Permission check failed: Missing URL');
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
			res.status(400).json({ source: 'Formpix', error: 'Missing API key' })
			logger.warn('Permission check failed: Missing API key', { url: req.url });
			return
		}

		// Allow trusted server-to-server formbar requests without remote permission checks.
		if (apiKey === config.api) {
			next()
			return
		}

		// Check permission cache to avoid repeated API calls
		const now = Date.now()
		const cacheHit = permissionCache.apiKey === apiKey &&
			permissionCache.classId === classId &&
			permissionCache.expiresAt > now
		if (cacheHit) {
			next()
			return
		}

		const apiBase = getFormbarApiBase();
		if (!apiBase) {
			res.status(500).json({ source: 'Formpix', error: 'Formbar API URL is not configured' })
			logger.warn('Permission check failed: Formbar API URL is not configured');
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
				res.status(fallback.status || response.status || 403).json({ source: 'Formbar', status: errorMessage })
				logger.warn('Permission check failed', { error: errorMessage, url: req.url, apiKey });
				return
			}
		}

		// Cache successful permission check for 10 seconds
		permissionCache.apiKey = apiKey
		permissionCache.classId = classId
		permissionCache.expiresAt = now + 10000

		next()
	} catch (err) {
		logger.warn('Permission check failed with server error', { error: err.message });
		res.status(500).json({ source: 'Formpix', error: 'There was a server error try again' })
		return
	}
}

module.exports = checkPermissions;
