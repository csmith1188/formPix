/**
 * Formbar 3 URL helpers.
 * Client host is the login UI; API host is REST + Socket.IO.
 * Legacy `formbarUrl` remains an alias for the API host.
 */

require('dotenv').config();

function stripTrailingSlash(value) {
	return String(value || '').replace(/\/+$/, '');
}

function stripOauthSuffix(value) {
	return stripTrailingSlash(value).replace(/\/oauth$/i, '');
}

function firstEnv(...keys) {
	for (const key of keys) {
		const value = process.env[key];
		if (value !== undefined && String(value).trim() !== '') {
			return String(value).trim();
		}
	}
	return '';
}

function getFormbarClientUrl() {
	return stripOauthSuffix(firstEnv('FORMBAR_CLIENT_URL', 'AUTH_URL'));
}

function getFormbarApiUrl() {
	const raw = firstEnv('FORMBAR_API_URL', 'formbarUrl', 'FORMBAR_URL');
	return stripTrailingSlash(raw);
}

/** REST base including /api/v1 (no trailing slash). */
function getFormbarApiBase() {
	const apiUrl = getFormbarApiUrl();
	if (!apiUrl) return '';
	if (/\/api\/v1$/i.test(apiUrl)) return apiUrl;
	if (/\/api$/i.test(apiUrl)) return `${apiUrl}/v1`;
	return `${apiUrl}/api/v1`;
}

function getFormbarApiKey() {
	return firstEnv('api', 'API_KEY', 'FORMBAR_API_KEY');
}

function hostFromUrl(url) {
	const value = stripTrailingSlash(url);
	if (!value) return '';
	return value.includes('://') ? value.split('://')[1] : value;
}

/** Host shown on the LED board when no custom message is active. */
function getFormbarDisplayHost() {
	return hostFromUrl(getFormbarClientUrl() || getFormbarApiUrl());
}

module.exports = {
	stripTrailingSlash,
	getFormbarClientUrl,
	getFormbarApiUrl,
	getFormbarApiBase,
	getFormbarApiKey,
	getFormbarDisplayHost,
};
