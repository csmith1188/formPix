/**
 * Formbar 3 HTTP helpers for API-key traffic.
 */

const crypto = require('crypto');
require('dotenv').config();
const { getFormbarApiBase } = require('./formbar-urls');

const ANONYMOUS_CLIENT_HEADER = 'X-Anonymous-Client-Id';
const ANONYMOUS_CLIENT_ID_RE = /^[a-f0-9]{32}$/;

function createAnonymousClientId() {
	return crypto.randomBytes(16).toString('hex');
}

function normalizeAnonymousClientId(value) {
	const trimmed = String(value || '').trim();
	return ANONYMOUS_CLIENT_ID_RE.test(trimmed) ? trimmed : null;
}

let anonymousClientId =
	normalizeAnonymousClientId(process.env.FORMBAR_ANONYMOUS_CLIENT_ID) ||
	createAnonymousClientId();

function getAnonymousClientId() {
	return anonymousClientId;
}

function readAnonymousClientId(response) {
	if (!response?.headers || typeof response.headers.get !== 'function') return null;
	return response.headers.get(ANONYMOUS_CLIENT_HEADER) || null;
}

/**
 * Fetch Formbar, sending X-Anonymous-Client-Id and retrying once on HTTP 428.
 * @param {string} url
 * @param {RequestInit} [options]
 * @returns {Promise<Response>}
 */
async function formbarFetch(url, options = {}) {
	async function sendOnce(clientId) {
		const headers = {
			...(options.headers || {}),
			...(clientId ? { [ANONYMOUS_CLIENT_HEADER]: clientId } : {}),
		};
		return fetch(url, { ...options, headers });
	}

	let clientId = normalizeAnonymousClientId(anonymousClientId) || createAnonymousClientId();
	anonymousClientId = clientId;

	let response = await sendOnce(clientId);
	const responseClientId = normalizeAnonymousClientId(readAnonymousClientId(response));
	if (responseClientId) anonymousClientId = responseClientId;

	if (!response.ok && response.status === 428 && responseClientId) {
		response = await sendOnce(responseClientId);
		const retried = normalizeAnonymousClientId(readAnonymousClientId(response));
		if (retried) anonymousClientId = retried;
	}

	return response;
}

function extractErrorMessage(payload, status) {
	return (
		payload?.error?.message ||
		(typeof payload?.error === 'string' ? payload.error : null) ||
		payload?.message ||
		payload?.status ||
		`Formbar API ${status}`
	);
}

async function parseJsonResponse(response) {
	const text = await response.text();
	try {
		return text ? JSON.parse(text) : null;
	} catch {
		return { raw: text };
	}
}

/**
 * GET a Formbar /api/v1 path with an API key in the `api` header.
 * @param {string} pathName Path under /api/v1
 * @param {string} apiKey
 * @returns {Promise<{ ok: boolean, status: number, payload: any }>}
 */
async function formbarApiGet(pathName, apiKey) {
	const base = getFormbarApiBase();
	if (!base) {
		const err = new Error('FORMBAR_API_URL is not configured');
		err.status = 500;
		throw err;
	}

	const url = `${base}${pathName.startsWith('/') ? pathName : `/${pathName}`}`;
	const response = await formbarFetch(url, {
		method: 'GET',
		headers: {
			api: apiKey,
			Accept: 'application/json',
		},
	});

	return {
		ok: response.ok,
		status: response.status,
		payload: await parseJsonResponse(response),
	};
}

const AUXILIARY_SCOPE = 'class.auxiliary.control';

function classScopesFromUser(user) {
	const scopes = user?.scopes?.class;
	return Array.isArray(scopes) ? scopes : [];
}

function classStudentList(classData) {
	const students = classData?.students;
	if (!students) return null;
	if (Array.isArray(students)) return students;
	if (typeof students === 'object') return Object.values(students);
	return [];
}

function userIsInClass(user, classData) {
	if (!user || !classData) return false;
	if (classData.owner != null && Number(classData.owner) === Number(user.id)) return true;
	const students = classStudentList(classData);
	if (!students) return true;
	return students.some((student) => {
		if (!student) return false;
		if (student.id != null && user.id != null && Number(student.id) === Number(user.id)) return true;
		return Boolean(user.email && student.email && student.email === user.email);
	});
}

function userHasAuxiliaryAccess(user, classData) {
	const scopes = classScopesFromUser(user);
	const classPermissions = Number(user?.classPermissions);
	if (scopes.includes(AUXILIARY_SCOPE) || (Number.isFinite(classPermissions) && classPermissions >= 3)) {
		return true;
	}
	return classData?.owner != null && Number(classData.owner) === Number(user?.id);
}

function classesFromPayload(payload) {
	const data = payload?.data;
	if (Array.isArray(data)) return data;
	if (Array.isArray(data?.classes)) return data.classes;
	if (Array.isArray(payload?.classes)) return payload.classes;
	return [];
}

/**
 * Fallback permission check for Formbar 3 API keys.
 * `/apiPermissionCheck` currently resolves keys without a logged-in classroom session,
 * so FormPix verifies the caller with `/user/me` and class membership instead.
 * @param {string} apiKey
 * @param {string|number|null} classId
 * @returns {Promise<{ allowed: boolean, status: number, error?: string }>}
 */
async function checkAuxiliaryAccess(apiKey, classId) {
	if (classId == null || classId === '') {
		return { allowed: false, status: 400, error: 'No classId provided.' };
	}

	const me = await formbarApiGet('/user/me', apiKey);
	if (!me.ok) {
		return {
			allowed: false,
			status: me.status || 403,
			error: extractErrorMessage(me.payload, me.status),
		};
	}

	const user = me.payload?.data || {};
	const classRes = await formbarApiGet(`/class/${classId}`, apiKey);
	if (!classRes.ok) {
		return {
			allowed: false,
			status: classRes.status || 403,
			error: extractErrorMessage(classRes.payload, classRes.status) || 'User is not in the requested class.',
		};
	}

	const classData = classRes.payload?.data || {};
	if (classData.isActive === false) {
		return { allowed: false, status: 403, error: 'User is not in a class.' };
	}
	if (!userIsInClass(user, classData)) {
		return { allowed: false, status: 403, error: 'User is not in the requested class.' };
	}
	if (!userHasAuxiliaryAccess(user, classData)) {
		return { allowed: false, status: 403, error: 'User does not have enough permissions.' };
	}

	return { allowed: true, status: 200 };
}

/**
 * Find the live class Formbar currently associates with this API key.
 * `/user/me` often omits `activeClass` for hashed API keys, so FormPix scans
 * the user's classes and uses the loaded classroom the key owner is in.
 * @param {string} apiKey
 * @returns {Promise<string|number|null>}
 */
async function findLiveFormbarClassId(apiKey) {
	const me = await formbarApiGet('/user/me', apiKey);
	if (!me.ok) return null;

	const user = me.payload?.data || {};
	if (user.activeClass != null && user.activeClass !== '') {
		return user.activeClass;
	}
	if (user.id == null) return null;

	const classesRes = await formbarApiGet(`/user/${user.id}/classes?limit=100&offset=0`, apiKey);
	if (!classesRes.ok) return null;

	let fallbackClassId = null;
	for (const classroom of classesFromPayload(classesRes.payload)) {
		const classId = classroom?.id ?? classroom?.classId;
		if (classId == null) continue;

		const classRes = await formbarApiGet(`/class/${classId}`, apiKey);
		if (!classRes.ok) continue;

		const classData = classRes.payload?.data || {};
		if (!userIsInClass(user, classData)) continue;
		if (classData.isActive !== false) return classId;
		if (fallbackClassId == null) fallbackClassId = classId;
	}

	return fallbackClassId;
}

/**
 * Look up the user who owns an API key.
 * @param {string} apiKey
 * @returns {Promise<{ id: string|number, email: string }>}
 */
async function getFormbarUserByApiKey(apiKey) {
	const { ok, payload } = await formbarApiGet('/user/me', apiKey);
	if (!ok) {
		return { id: 'unknown', email: 'unknown' };
	}

	const source = payload?.data || payload?.user || payload || {};
	return {
		id: source.id ?? source._id ?? source.userId ?? 'unknown',
		email: source.email ?? source.mail ?? 'unknown',
	};
}

module.exports = {
	getAnonymousClientId,
	formbarFetch,
	formbarApiGet,
	getFormbarUserByApiKey,
	checkAuxiliaryAccess,
	findLiveFormbarClassId,
	extractErrorMessage,
};
