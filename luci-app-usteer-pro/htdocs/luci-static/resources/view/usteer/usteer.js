'use strict';
'require view';
'require dom';
'require ui';
'require rpc';
'require uci';
'require poll';
'require view.usteer.helpers as H';

/*
 * LuCI's DOM.create only appends the first child argument and does not flatten
 * arrays; a null entry in a child array becomes the literal text "null" and a
 * nested array becomes "[object HTMLDivElement]". Normalize children here so
 * conditional rows and grouped cards render as DOM nodes.
 */
var _luciE = window.E;

function _flattenChildren(value, out) {
	if (Array.isArray(value)) {
		for (var i = 0; i < value.length; i++)
			_flattenChildren(value[i], out);
	} else if (value !== null && value !== undefined && value !== false) {
		out.push(value);
	}
	return out;
}

function E(tag, attr) {
	var rest = Array.prototype.slice.call(arguments, 2);
	var isAttrs = attr !== null && typeof attr === 'object' &&
		!Array.isArray(attr) && !(typeof attr.nodeType === 'number');
	if (isAttrs) {
		var children = rest.length ? _flattenChildren(rest, []) : undefined;
		return _luciE(tag, attr, children);
	}
	var data = _flattenChildren([ attr ].concat(rest), []);
	return _luciE(tag, data);
}

/*
 * LuCI view for usteer-pro.
 *
 * UI contract is intentionally centralized in helpers.js and the _uci* helpers
 * below: global options live in the `settings` section of /etc/config/usteer-pro,
 * while the documented section options are stored as ap_class, ap_class_radio and
 * mac_override sections. Nothing is steered or kicked from this view; it only reads
 * daemon ubus state and writes explicit UCI configuration that the daemon init
 * script translates into apply_config calls.
 */

var callGetSchema = rpc.declare({
	object: 'usteer-pro',
	method: 'get_schema',
	params: [],
	reject: true
});

var callGetConfig = rpc.declare({
	object: 'usteer-pro',
	method: 'get_config',
	params: [],
	reject: true
});

var callGetStatus = rpc.declare({
	object: 'usteer-pro',
	method: 'get_status',
	params: [],
	reject: true
});

var callGetEvents = rpc.declare({
	object: 'usteer-pro',
	method: 'get_events',
	params: [ 'client', 'action', 'severity', 'limit' ],
	reject: true
});

var callLocalInfo = rpc.declare({
	object: 'usteer-pro',
	method: 'local_info',
	params: [],
	reject: true
});

var callRemoteInfo = rpc.declare({
	object: 'usteer-pro',
	method: 'remote_info',
	params: [],
	reject: true
});

var callRemoteHosts = rpc.declare({
	object: 'usteer-pro',
	method: 'remote_hosts',
	params: [],
	reject: true
});

var callGetClients = rpc.declare({
	object: 'usteer-pro',
	method: 'get_clients',
	params: [],
	reject: true
});

var callGetClientInfo = rpc.declare({
	object: 'usteer-pro',
	method: 'get_client_info',
	params: [ 'mac' ],
	reject: true
});

var callConnectedClients = rpc.declare({
	object: 'usteer-pro',
	method: 'connected_clients',
	params: [],
	reject: true
});

var ROLE_VALUES = H.ROLES;
var MODE_VALUES = H.OVERRIDE_MODES;
var PREFERRED_VALUES = H.PREFERRED_METHODS;
var FORBIDDEN_VALUES = H.FORBIDDEN_METHODS;
var RESET_PRESERVE_GROUPS = [ 'general', 'logging', 'network', 'safety', 'overrides' ];
var GROUP_ORDER = [ 'general', 'safety', 'steering', 'roaming', 'band_steering', 'load_balancing', 'ap_classes', 'overrides', 'logging', 'network' ];
var GROUP_LABELS = {
	general: 'General',
	safety: 'Safety and monitor-only',
	steering: 'Steering',
	roaming: 'Roaming and 802.11',
	band_steering: 'Band steering',
	load_balancing: 'Load balancing',
	ap_classes: 'AP classes',
	overrides: 'Overrides',
	logging: 'Logging and events',
	network: 'Network and peers'
};
var KNOWN_ROLES = ROLE_VALUES.slice();

var CAP_DEFS = [
	{ key: '11k', label: '802.11k', aliases: [ '11k', 'k', 'rrm', 'rrmsupported', 'ieee80211k', 'supports11k', 'support11k', 'radiomeasurement' ] },
	{ key: '11v', label: '802.11v', aliases: [ '11v', 'v', 'btm', 'btmsupported', 'bsstransition', 'bsstm', 'ieee80211v', 'supports11v', 'support11v' ] },
	{ key: 'mbo', label: 'MBO', aliases: [ 'mbo', 'mbosupported', 'supportsmbo', 'supportmbo', 'mbocapable' ] },
	{ key: 'wmm', label: 'WMM', aliases: [ 'wmm', 'wmmsupported', 'supportswmm' ] },
	{ key: '11n', label: '802.11n', aliases: [ '11n', 'ht', 'htsupported', 'supportsht' ] },
	{ key: '11ac', label: '802.11ac', aliases: [ '11ac', 'vht', 'vhtsupported', 'supportsvht' ] },
	{ key: '11ax', label: '802.11ax', aliases: [ '11ax', 'he', 'hesupported', 'supportshe' ] },
	{ key: '11be', label: '802.11be', aliases: [ '11be', 'eht', 'ehtsupported', 'supportseht' ] }
];

function normKey(key) {
	return String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function capToBool(value) {
	if (typeof value === 'boolean')
		return value;
	if (typeof value === 'number')
		return value !== 0;
	if (typeof value === 'string') {
		var s = value.trim().toLowerCase();
		if (s === '1' || s === 'true' || s === 'yes' || s === 'supported' || s === 'enabled' || s === 'on')
			return true;
		if (s === '0' || s === 'false' || s === 'no' || s === 'unsupported' || s === 'disabled' || s === 'off')
			return false;
	}
	return null;
}

function asArray(value) {
	if (Array.isArray(value))
		return value;
	if (value === undefined || value === null || value === '')
		return [];
	return [ value ];
}

function isObject(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function firstString() {
	for (var i = 0; i < arguments.length; i++) {
		var v = arguments[i];
		if (v !== undefined && v !== null && String(v).trim() !== '')
			return String(v).trim();
	}
	return '';
}

function firstNumber() {
	for (var i = 0; i < arguments.length; i++) {
		var v = arguments[i];
		if (v === undefined || v === null || v === '' || typeof v === 'boolean')
			continue;
		var n = Number(v);
		if (Number.isFinite(n))
			return n;
	}
	return null;
}

function safeDomId(value) {
	return String(value || '').replace(/[^A-Za-z0-9_-]/g, '_');
}

function humanizeKey(key) {
	var s = String(key || '')
		.replace(/[_-]+/g, ' ')
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.trim();
	if (!s)
		return '';
	return s.charAt(0).toUpperCase() + s.slice(1);
}

function errorText(err) {
	if (err === null || err === undefined)
		return '';
	if (typeof err === 'string')
		return err;
	if (err.message)
		return String(err.message);
	try {
		return JSON.stringify(err);
	} catch (e) {
		return String(err);
	}
}

function isMethodMissing(err) {
	return /method not found|unknown method|no such method|not supported|-32601|ubus code 3\b/i.test(errorText(err));
}

function isObjectMissing(err) {
	return /object.*not found|no such object|object unavailable|-32002|ubus code 4\b/i.test(errorText(err));
}

function settle(promise) {
	return Promise.resolve(promise).then(
		function(data) { return { ok: true, data: data, error: null }; },
		function(err) { return { ok: false, data: null, error: err }; }
	);
}

function markHandled(err) {
	if (err && typeof err === 'object')
		err._usteerHandled = true;
	else
		err = { message: String(err), _usteerHandled: true };
	return err;
}

function unpackSignal(value) {
	var n = firstNumber(value);
	if (n === null)
		return null;
	if (n > 2147483647)
		n = n - 4294967296;
	else if (n > 127 && n < 256)
		n = n - 256;
	return n;
}

function freqToBand(freq) {
	var f = firstNumber(freq);
	if (f === null)
		return '';
	if (f >= 5925 && f <= 7125)
		return '6 GHz';
	if (f >= 4900 && f <= 5925)
		return '5 GHz';
	if (f >= 2400 && f <= 2500)
		return '2.4 GHz';
	if (f >= 5150 && f < 5925)
		return '5 GHz';
	return '';
}

function bandShort(band) {
	var s = String(band || '');
	if (/^6/.test(s))
		return '6';
	if (/^5/.test(s))
		return '5';
	if (/^2\.4|^2,4/.test(s))
		return '2.4';
	return s;
}

function formatSignal(value) {
	var n = unpackSignal(value);
	return n === null ? '—' : (n + ' dBm');
}

function formatUptime(ms) {
	var total = Math.floor(Math.max(0, Number(ms) || 0) / 1000);
	var days = Math.floor(total / 86400);
	var hours = Math.floor((total % 86400) / 3600);
	var minutes = Math.floor((total % 3600) / 60);
	var seconds = total % 60;
	var parts = [];
	if (days)
		parts.push(days + 'd');
	if (hours || days)
		parts.push(hours + 'h');
	if (minutes || hours || days)
		parts.push(minutes + 'm');
	parts.push(seconds + 's');
	return parts.join(' ');
}

function formatAge(ms) {
	if (!ms)
		return '—';
	var diff = Math.max(0, Date.now() - Number(ms));
	var sec = Math.floor(diff / 1000);
	if (sec < 5)
		return _('just now');
	if (sec < 60)
		return _('%ss ago').format(String(sec));
	var min = Math.floor(sec / 60);
	if (min < 60)
		return _('%sm ago').format(String(min));
	var hours = Math.floor(min / 60);
	return _('%sh ago').format(String(hours));
}

function formatEventTime(timeMs, status) {
	var n = firstNumber(timeMs);
	if (n === null)
		return '—';
	if (n > 100000000000) {
		try {
			return new Date(n).toLocaleString();
		} catch (e) {
			return String(n);
		}
	}
	return 't+' + (n / 1000).toFixed(1) + 's';
}

function formatValue(value) {
	if (value === null || value === undefined || value === '')
		return '—';
	if (typeof value === 'boolean')
		return value ? _('Yes') : _('No');
	if (Array.isArray(value))
		return value.length ? value.map(function(v) { return formatValue(v); }).join(', ') : _('None');
	if (typeof value === 'object') {
		var keys = Object.keys(value);
		if (!keys.length)
			return '—';
		return keys.map(function(k) {
			return humanizeKey(k) + ': ' + formatValue(value[k]);
		}).join('; ');
	}
	return String(value);
}

function roleLabel(role) {
	switch (role) {
	case 'normal': return _('Normal');
	case 'directional': return _('Directional');
	case 'edge': return _('Edge');
	case 'last_resort': return _('Last resort');
	default: return role ? humanizeKey(role) : _('Automatic');
	}
}

function modeLabel(mode) {
	switch (mode) {
	case 'auto': return _('Auto');
	case 'never': return _('Never');
	case 'sticky': return _('Sticky');
	default: return mode ? humanizeKey(mode) : _('Auto');
	}
}

function preferredLabel(method) {
	switch (method) {
	case 'any': return _('Any method');
	case 'bss_tm': return _('802.11v BSS transition (BSS-TM)');
	case 'probe_auth_assoc': return _('Probe/auth/assoc attempt');
	default: return method ? humanizeKey(method) : _('Any method');
	}
}

function forbiddenLabel(method) {
	switch (method) {
	case 'none': return _('None');
	case 'bss_tm': return _('802.11v BSS transition (BSS-TM)');
	case 'probe_auth_assoc': return _('Probe/auth/assoc attempt');
	case 'kick': return _('Kick (deauthenticate)');
	default: return method ? humanizeKey(method) : _('None');
	}
}

function aggressivenessLabel(value) {
	if (value === '' || value === null || value === undefined || value === 'inherit' || Number(value) < 0)
		return _('Inherit from profile');
	return _('Level %s (0 low – 4 high)').format(String(value));
}

function severityLabel(severity) {
	switch (String(severity || '').toLowerCase()) {
	case 'error': case 'critical': case 'crit': return _('Error');
	case 'warning': case 'warn': return _('Warning');
	case 'notice': return _('Notice');
	default: return _('Info');
	}
}

function severityClass(severity) {
	var s = String(severity || '').toLowerCase();
	if (s === 'error' || s === 'critical' || s === 'crit')
		return 'danger';
	if (s === 'warning' || s === 'warn')
		return 'warn';
	if (s === 'notice')
		return 'good';
	return 'muted';
}

function badge(label, cls, title) {
	return E('span', {
		'class': 'usteer-badge ' + (cls || ''),
		'title': title || null
	}, label);
}

function makeErrorCard(title, message, resolution) {
	return E('div', { 'class': 'usteer-alert danger', 'role': 'alert' }, [
		E('strong', {}, title),
		E('div', {}, message || ''),
		resolution ? E('div', { 'class': 'usteer-muted' }, resolution) : null
	]);
}

function methodMissingText(method, err) {
	return _('The daemon did not provide a usable %s method (%s). This view remains usable with the available data; update usteer-pro and luci-app-usteer-pro together if the mismatch persists.').format(method, errorText(err) || _('method missing'));
}

function checkboxRow(label, checked, onchange, attrs) {
	return E('label', { 'class': 'usteer-check' }, [
		E('input', Object.assign({
			'type': 'checkbox',
			'checked': checked ? true : null,
			'change': onchange
		}, attrs || {})),
		' ',
		label
	]);
}

function selectInput(value, options, onchange, attrs) {
	var children = options.map(function(item) {
		return E('option', {
			'value': item.value,
			'selected': String(item.value) === String(value) ? true : null
		}, item.label);
	});
	return E('select', Object.assign({
		'class': 'cbi-input-select',
		'change': onchange
	}, attrs || {}), children);
}

function textInput(value, oninput, attrs) {
	return E('input', Object.assign({
		'type': 'text',
		'class': 'cbi-input-text',
		'value': value == null ? '' : String(value),
		'input': oninput
	}, attrs || {}));
}

function createState() {
	return {
		loaded: false,
		loading: false,
		refreshing: false,
		lastUpdated: null,
		refreshError: null,
		busy: false,
		tab: 'overview',
		selectedClient: null,
		schema: null,
		schemaOk: false,
		schemaRawVersion: null,
		schemaErr: null,
		schemaMissing: false,
		config: null,
		configOk: false,
		configErr: null,
		configMissing: false,
		status: null,
		statusOk: false,
		statusErr: null,
		statusMissing: false,
		statusObjectMissing: false,
		uci: {
			loaded: false,
			error: null,
			sections: [],
			globalSid: null,
			globalType: null,
			uciGlobal: {},
			sectionVals: {}
		},
		effective: {},
		localInfo: { ok: false, data: null, error: null, missing: false },
		remoteInfo: { ok: false, data: null, error: null, missing: false },
		remoteHosts: { ok: false, data: null, error: null, missing: false },
		clientsResp: { ok: false, data: null, error: null, missing: false },
		connectedClients: { ok: false, data: null, error: null, missing: false },
		events: {
			ok: false,
			loading: false,
			error: null,
			missing: false,
			events: [],
			dropped: 0,
			clearsOnRestart: true,
			filters: { client: '', action: '', severity: '', limit: 25 },
			applied: { client: '', action: '', severity: '', limit: 25 }
		},
		localEntries: [],
		remoteEntries: [],
		radioGroups: [],
		peers: [],
		clientList: [],
		connectedSet: null,
		warnings: [],
		clientInfo: {},
		clientInfoMethodMissing: false,
		infoWarnings: {},
		clientsUI: { query: '', band: '', cap: '', conn: '', override: '' },
		networkUI: {
			hearingQuery: '',
			hearingScope: '',
			hearingKind: '',
			hearingBand: ''
		},
		settings: {
			advancedOpen: false,
			filter: '',
			group: '',
			changedOnly: false,
			rawDrafts: {},
			validation: {}
		},
		overrideDrafts: {},
		overrideDraftErrors: {},
		networkEdits: {},
		rejectedHints: {},
		localPatch: {}
	};
}

function observationsFromLegacy(raw) {
	var out = [];
	if (!isObject(raw))
		return out;
	Object.keys(raw).forEach(function(key) {
		var val = raw[key];
		if (isObject(val) && (H.has(val, 'connected') || H.has(val, 'signal') || H.has(val, 'node') ||
		    H.has(val, 'bssid') || H.has(val, 'radio'))) {
			out.push({ key: key, data: val });
		}
	});
	return out;
}

function looksLikeEnrichedClient(raw) {
	if (!isObject(raw))
		return false;
	var markers = [ 'mac', 'hostname', 'connected', 'node', 'bssid', 'radio', 'band', 'signal',
		'freq', 'capabilities', 'caps', 'override', 'steering', 'observations', 'seen',
		'preferred_method', 'forbidden_method' ];
	for (var i = 0; i < markers.length; i++)
		if (H.has(raw, markers[i]))
			return true;
	return false;
}

function collectCapabilities(sources) {
	var lookup = {};
	var nestedKeys = {};
	var matchedNested = {};
	(sources || []).forEach(function(src) {
		if (!isObject(src))
			return;
		var capObj = isObject(src.capabilities) ? src.capabilities :
			(isObject(src.caps) ? src.caps : (isObject(src.capability) ? src.capability : null));
		if (Array.isArray(src.capabilities) || Array.isArray(src.caps)) {
			asArray(src.capabilities || src.caps).forEach(function(item) {
				if (typeof item === 'string')
					lookup[normKey(item)] = true;
			});
		}
		if (capObj) {
			Object.keys(capObj).forEach(function(k) {
				var nk = normKey(k);
				lookup[nk] = capObj[k];
				nestedKeys[nk] = k;
			});
		}
		Object.keys(src).forEach(function(k) {
			var nk = normKey(k);
			if (nk === 'capabilities' || nk === 'caps' || nk === 'capability')
				return;
			for (var i = 0; i < CAP_DEFS.length; i++) {
				if (CAP_DEFS[i].aliases.indexOf(nk) >= 0 && !H.has(lookup, nk) &&
				    src[k] !== undefined && src[k] !== null)
					lookup[nk] = src[k];
			}
			if (nk === 'supportedbands' || nk === 'bands' || nk === 'bandcaps' ||
			    nk === 'supportedrates' || nk === 'rates') {
				if (src[k] !== undefined && src[k] !== null)
					lookup[nk] = src[k];
			}
		});
	});
	var items = [];
	CAP_DEFS.forEach(function(def) {
		var foundKey = null;
		for (var i = 0; i < def.aliases.length; i++) {
			if (H.has(lookup, def.aliases[i])) {
				foundKey = def.aliases[i];
				break;
			}
		}
		if (foundKey === null)
			return;
		var val = lookup[foundKey];
		var b = capToBool(val);
		if (b !== null) {
			items.push({
				key: def.key,
				label: def.label,
				available: b,
				text: b ? _('Supported') : _('Not supported'),
				known: true
			});
			if (H.has(nestedKeys, foundKey))
				matchedNested[foundKey] = true;
		} else if (typeof val === 'string' || Array.isArray(val)) {
			items.push({
				key: def.key,
				label: def.label,
				available: null,
				text: formatValue(val),
				known: true
			});
		}
	});
	Object.keys(nestedKeys).forEach(function(nk) {
		if (matchedNested[nk])
			return;
		var val = lookup[nk];
		var b = capToBool(val);
		if (b !== null && (typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string')) {
			items.push({
				key: nk,
				label: humanizeKey(nestedKeys[nk]),
				available: b,
				text: b ? _('Supported') : _('Not supported'),
				known: true
			});
		} else {
			items.push({
				key: nk,
				label: humanizeKey(nestedKeys[nk]),
				available: null,
				text: formatValue(val),
				known: true
			});
		}
	});
	[ [ 'supportedbands', 'Supported bands' ], [ 'bands', 'Supported bands' ],
	  [ 'bandcaps', 'Band capabilities' ], [ 'supportedrates', 'Supported rates' ],
	  [ 'rates', 'Rates' ] ].forEach(function(pair) {
		if (H.has(lookup, pair[0])) {
			items.push({
				key: pair[0],
				label: _(pair[1]),
				available: null,
				text: formatValue(lookup[pair[0]]),
				known: true
			});
		}
	});
	return items;
}

function capBadges(items, onlyKnownKeys) {
	var wanted = onlyKnownKeys || [ '11k', '11v', 'mbo' ];
	var shown = items.filter(function(it) {
		return wanted.indexOf(it.key) >= 0 && it.known;
	});
	if (!shown.length)
		return [ E('span', { 'class': 'usteer-muted' }, _('Not reported')) ];
	return shown.map(function(it) {
		var cls = it.available === true ? 'good' : (it.available === false ? 'muted' : 'muted');
		return badge(it.label + ': ' + (it.available === true ? _('Yes') : (it.available === false ? _('No') : it.text)), cls,
			it.available === true ? _('Reported as supported') : (it.available === false ? _('Reported as not supported') : null));
	});
}

function normalizeEventsResponse(resp) {
	var raw = Array.isArray(resp) ? resp : (isObject(resp) && Array.isArray(resp.events) ? resp.events : []);
	var events = raw.map(function(e, idx) {
		if (!isObject(e))
			return null;
		return {
			time_ms: e.time_ms,
			severity: String(e.severity || 'info'),
			action: firstString(e.action, e.event, e.type),
			reason: e.reason || '',
			mac: H.normalizeMac(e.mac) || firstString(e.mac, e.address),
			bssid: H.normalizeMac(e.bssid) || firstString(e.bssid),
			node: firstString(e.node, e.ap, e.node_name),
			target: e.target === undefined || e.target === null ? '' :
				(typeof e.target === 'object' ? formatValue(e.target) : String(e.target)),
			detail: e.detail === undefined || e.detail === null ? '' :
				(typeof e.detail === 'object' ? formatValue(e.detail) : String(e.detail)),
			idx: idx
		};
	}).filter(Boolean);
	return {
		events: events,
		dropped: isObject(resp) && resp.dropped != null ? Number(resp.dropped) || 0 : 0,
		clearsOnRestart: isObject(resp) && resp.clears_on_restart === false ? false : true
	};
}

function normalizePeers(resp) {
	var out = [];
	if (!resp)
		return out;
	var items = [];
	if (Array.isArray(resp)) {
		resp.forEach(function(v, i) {
			if (isObject(v))
				items.push({ key: firstString(v.addr, v.address, v.ip, v.id, String(i)), data: v });
			else if (typeof v === 'string')
				items.push({ key: v, data: { addr: v } });
		});
	} else if (isObject(resp)) {
		if (isObject(resp.hosts) && !resp.addr && !resp.address) {
			Object.keys(resp.hosts).forEach(function(k) {
				var v = resp.hosts[k];
				items.push({ key: k, data: isObject(v) ? v : { addr: k } });
			});
		} else {
			Object.keys(resp).forEach(function(k) {
				var v = resp[k];
				items.push({ key: k, data: isObject(v) ? v : { addr: k } });
			});
		}
	}
	items.forEach(function(item) {
		var d = item.data || {};
		var hostInfo = isObject(d.host_info) ? d.host_info : (isObject(d.hostinfo) ? d.hostinfo : {});
		var addr = firstString(d.addr, d.address, d.ip, d.node_addr, item.key);
		var hostname = firstString(d.hostname, d.name, hostInfo.hostname, hostInfo.name, d.host, d.system);
		out.push({
			key: item.key,
			addr: addr,
			hostname: hostname,
			label: hostname && hostname !== addr ? hostname + ' (' + addr + ')' : addr,
			id: firstString(d.id, d.node, d.node_id),
			raw: d
		});
	});
	return out;
}

function normalizeConnectedClients(resp) {
	if (resp === null || resp === undefined)
		return null;
	var set = new Set();
	var addMac = function(v) {
		var m = H.normalizeMac(v);
		if (m)
			set.add(m);
	};
	var visit = function(obj) {
		if (Array.isArray(obj)) {
			obj.forEach(function(item) {
				if (typeof item === 'string')
					addMac(item);
				else if (isObject(item))
					addMac(firstString(item.mac, item.address, item.client));
			});
		} else if (isObject(obj)) {
			if (isObject(obj.clients)) {
				visit(obj.clients);
				return;
			}
			Object.keys(obj).forEach(function(k) {
				var m = H.normalizeMac(k);
				if (m)
					addMac(m);
				else if (typeof obj[k] === 'string')
					addMac(obj[k]);
				else if (isObject(obj[k]))
					addMac(firstString(obj[k].mac, obj[k].address, obj[k].client));
			});
			if (H.has(obj, 'mac') || H.has(obj, 'address'))
				addMac(firstString(obj.mac, obj.address));
		}
	};
	visit(resp);
	return set;
}

function classFlagsForRole(role) {
	return {
		protected: (role === 'edge' || role === 'last_resort') ? '1' : '0',
		fallback_only: role === 'last_resort' ? '1' : '0'
	};
}

function sanitizeClassName(value) {
	var s = String(value || '').trim().replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '');
	return s || 'ap_class';
}

return view.extend({
	root: null,

	load: function() {
		this.state = createState();
		this._parseRoute(true);
		this._bindPopState();
		return Promise.resolve();
	},

	render: function() {
		if (!this.state)
			this.state = createState();
		this._buildShell();
		this._renderCurrent();
		if (!this.state.pollAdded) {
			poll.add(L.bind(this._poll, this), 5);
			this.state.pollAdded = true;
		}
		this._doRefresh(true);
		return this.root;
	},

	_parseRoute: function() {
		var st = this.state;
		var tab = 'overview';
		var client = null;
		try {
			var params = new URLSearchParams(window.location.search);
			var t = params.get('tab');
			if ([ 'overview', 'clients', 'network', 'settings' ].indexOf(t) >= 0)
				tab = t;
			client = params.get('client');
		} catch (e) {
			tab = 'overview';
		}
		st.tab = tab;
		st.selectedClient = (tab === 'clients' && client) ? (H.normalizeMac(client) || client) : null;
	},

	_bindPopState: function() {
		if (this._popBound)
			return;
		var self = this;
		this._popHandler = function() {
			self._parseRoute();
			if (self.state.tab === 'clients' && self.state.selectedClient) {
				self._ensureOverrideDraft(self.state.selectedClient);
				if (self.state.loaded && !self.state.refreshing)
					self._fetchClientInfo(self.state.selectedClient, false);
			}
			self._renderCurrent();
		};
		window.addEventListener('popstate', this._popHandler);
		this._popBound = true;
	},

	_urlFor: function(tab, client) {
		try {
			var u = new URL(window.location.href);
			u.searchParams.set('tab', tab);
			if (client)
				u.searchParams.set('client', client);
			else
				u.searchParams.delete('client');
			return u.pathname + u.search + u.hash;
		} catch (e) {
			return '?tab=' + encodeURIComponent(tab) + (client ? '&client=' + encodeURIComponent(client) : '');
		}
	},

	_pushRoute: function(tab, client) {
		try {
			window.history.pushState({ tab: tab, client: client || null }, '', this._urlFor(tab, client));
		} catch (e) {
			/* history may be unavailable in restricted embedding contexts */
		}
	},

	_switchTab: function(tab) {
		if ([ 'overview', 'clients', 'network', 'settings' ].indexOf(tab) < 0)
			return;
		var st = this.state;
		st.tab = tab;
		if (tab !== 'clients') {
			st.selectedClient = null;
			st.overrideDraftErrors = {};
		}
		if (tab === 'clients' && st.selectedClient) {
			this._ensureOverrideDraft(st.selectedClient);
			if (st.loaded && !st.refreshing)
				this._fetchClientInfo(st.selectedClient, false);
		}
		this._pushRoute(tab, st.selectedClient);
		this._renderCurrent();
	},

	_openClient: function(mac) {
		var m = H.normalizeMac(mac) || String(mac || '');
		if (!m)
			return;
		var st = this.state;
		var self = this;
		st.tab = 'clients';
		st.selectedClient = m;
		this._ensureOverrideDraft(m);
		this._pushRoute('clients', m);
		this._renderCurrent();
		if (!st.clientInfoMethodMissing) {
			this._fetchClientInfo(m, false).then(function() {
				if (self.state.selectedClient === m)
					self._renderCurrent();
			}, function() {});
		}
		window.setTimeout(function() {
			if (self.state.selectedClient === m) {
				var closeBtn = self.contentEl ? self.contentEl.querySelector('.usteer-drawer .usteer-drawer-close') : null;
				if (closeBtn)
					closeBtn.focus();
			}
		}, 60);
	},

	_closeClient: function() {
		var mac = this.state.selectedClient;
		this.state.selectedClient = null;
		this.state.overrideDraftErrors = {};
		this._pushRoute(this.state.tab, null);
		this._renderCurrent();
		if (mac) {
			var self = this;
			window.setTimeout(function() {
				if (!self.contentEl)
					return;
				var btn = self.contentEl.querySelector('[data-client-open="' + safeDomId(mac) + '"]');
				if (btn)
					btn.focus();
			}, 30);
		}
	},

	_pageCss: function() {
		return [
			'.usteer-page{display:flex;flex-direction:column;gap:1rem}',
			'.usteer-header{display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:flex-start;justify-content:space-between}',
			'.usteer-header h2{margin:0}',
			'.usteer-header-badges{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem}',
			'.usteer-tabs{display:flex;flex-wrap:wrap;gap:.35rem;border-bottom:1px solid var(--border-color-medium,#ccc);padding-bottom:.4rem}',
			'.usteer-tabs a{padding:.35rem .7rem;border-radius:var(--border-radius,4px);text-decoration:none}',
			'.usteer-tabs a.active{background:var(--primary,#4b6cb7);color:var(--on-primary,#fff)}',
			'.usteer-toolbar{display:flex;flex-wrap:wrap;gap:.6rem;align-items:flex-end}',
			'.usteer-toolbar .usteer-field{display:flex;flex-direction:column;gap:.2rem;min-width:0;flex:0 1 auto}',
			'.usteer-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(13rem,1fr));gap:.75rem}',
			'.usteer-card{border:1px solid var(--border-color-medium,#ccc);border-radius:var(--border-radius,4px);padding:.8rem 1rem;background:var(--background-color-high,transparent)}',
			'.usteer-card h3,.usteer-card h4{margin:0 0 .5rem}',
			'.usteer-badge{display:inline-block;padding:.05rem .45rem;border-radius:999px;border:1px solid currentColor;font-size:.85em;line-height:1.5;margin:.1rem .25rem .1rem 0;white-space:nowrap}',
			'.usteer-badge.good{color:var(--success,#2e7d32)}',
			'.usteer-badge.warn{color:var(--warning,#b26a00)}',
			'.usteer-badge.danger{color:var(--error,#c62828)}',
			'.usteer-badge.info{color:var(--primary,#4b6cb7)}',
			'.usteer-badge.muted{color:var(--text-color-low,#777)}',
			'.usteer-alert{border-left:4px solid var(--primary,#4b6cb7);padding:.55rem .75rem;background:var(--background-color-medium,transparent)}',
			'.usteer-alert.danger{border-left-color:var(--error,#c62828)}',
			'.usteer-alert.warn{border-left-color:var(--warning,#b26a00)}',
			'.usteer-alert.good{border-left-color:var(--success,#2e7d32)}',
			'.usteer-muted{opacity:.78;font-size:.92em}',
			'.usteer-table-wrap{overflow-x:auto}',
			'.usteer-table{width:100%;border-collapse:collapse}',
			'.usteer-table th,.usteer-table td{padding:.4rem .5rem;text-align:left;vertical-align:top;border-bottom:1px solid var(--border-color-low,#ddd)}',
			'.usteer-table th{white-space:nowrap}',
			'.usteer-bar{display:block;height:.45rem;min-width:5rem;background:var(--border-color-low,#ddd);border-radius:999px;overflow:hidden}',
			'.usteer-bar>span{display:block;height:100%;background:var(--primary,#4b6cb7)}',
			'.usteer-drawer-overlay{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.35);display:flex;justify-content:flex-end}',
			'.usteer-drawer{width:min(44rem,100%);height:100%;overflow:auto;box-sizing:border-box;padding:1rem;background:var(--background-color-high,#fff);color:var(--text-color-high,inherit);box-shadow:0 0 1.5rem rgba(0,0,0,.35)}',
			'.usteer-drawer-head{display:flex;align-items:flex-start;justify-content:space-between;gap:.5rem;margin-bottom:.75rem;position:sticky;top:-1rem;background:var(--background-color-high,#fff);padding:.4rem 0;z-index:1}',
			'.usteer-drawer section{margin:1rem 0}',
			'.usteer-modal-body{max-height:55vh;overflow:auto}',
			'.usteer-kv{display:grid;grid-template-columns:minmax(7rem,auto) 1fr;gap:.2rem .75rem;margin:.25rem 0}',
			'.usteer-kv dt{font-weight:600}',
			'.usteer-kv dd{margin:0}',
			'.usteer-card-head{display:flex;flex-wrap:wrap;gap:.4rem .75rem;align-items:center;justify-content:space-between}',
			'.usteer-card-head h3{margin:0}',
			'.usteer-card-title{display:flex;flex-wrap:wrap;gap:.35rem .5rem;align-items:center;min-width:0}',
			'.usteer-toolbar .cbi-input-text{width:12rem;max-width:100%;min-width:0}',
			'.usteer-toolbar .cbi-input-select{width:10rem;max-width:100%;min-width:0}',
			'.usteer-opt-group{margin-top:.75rem}',
			'.usteer-opt-group:first-child{margin-top:.25rem}',
			'.usteer-opt-group-head{display:flex;align-items:center;gap:.45rem;margin:0 0 .15rem;padding-bottom:.2rem;border-bottom:1px solid var(--border-color-low,#ddd);font-size:.95em}',
			'.usteer-opt-group-count{font-size:.8em;font-weight:400;color:var(--text-color-low,#777)}',
			'.usteer-opt-list{display:flex;flex-direction:column}',
			'.usteer-opt{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(11rem,1fr);gap:.35rem 1rem;align-items:start;border-bottom:1px solid var(--border-color-low,#ddd);padding:.45rem 0}',
			'.usteer-opt:last-child{border-bottom:0}',
			'.usteer-opt-info{min-width:0}',
			'.usteer-opt-head{display:flex;flex-wrap:wrap;gap:.3rem .45rem;align-items:center}',
			'.usteer-opt-name{font-weight:600}',
			'.usteer-opt-desc{margin:.15rem 0 0;font-size:.88em;line-height:1.3;color:var(--text-color-medium,#555);overflow-wrap:anywhere}',
			'.usteer-opt-meta{margin-top:.1rem;font-size:.78em;line-height:1.3;color:var(--text-color-low,#777);overflow-wrap:anywhere}',
			'.usteer-opt-control{display:flex;flex-direction:column;gap:.2rem;min-width:0}',
			'.usteer-opt-control-row{display:flex;align-items:center;gap:.35rem;min-width:0}',
			'.usteer-opt-control-row .cbi-input-text,.usteer-opt-control-row .cbi-input-select,.usteer-opt-control-row textarea{flex:1 1 auto;min-width:0;width:auto}',
			'.usteer-opt-control-row textarea{resize:vertical}',
			'.usteer-opt-reset{flex:0 0 auto;padding:.2rem .45rem;font-size:.8em;line-height:1.2;white-space:nowrap}',
			'.usteer-section-value{max-height:7rem;overflow:auto;margin:.25rem 0 0;padding:.35rem .5rem;border-radius:var(--border-radius,4px);background:var(--background-color-medium,transparent);font-size:.82em;white-space:pre-wrap;overflow-wrap:anywhere}',
			'.usteer-error{color:var(--error,#c62828)}',
			'.usteer-check{display:inline-flex;align-items:center;gap:.35rem}',
			'.usteer-card{min-width:0;max-width:100%;box-sizing:border-box}',
			'.usteer-card p{margin:.3rem 0}',
			'.usteer-radio-card{min-width:0;border-top:1px solid var(--border-color-low,#ddd);padding-top:.55rem;margin-top:.55rem}',
			'.usteer-radio-head{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem .65rem;margin-bottom:.35rem}',
			'.usteer-radio-head h4{margin:0}',
			'.usteer-badges{display:flex;flex-wrap:wrap;gap:.2rem}',
			'.usteer-badges .usteer-badge{margin:0}',
			'.usteer-dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(10.5rem,1fr));gap:.35rem .75rem;margin:.35rem 0 .5rem}',
			'.usteer-dl-item{min-width:0}',
			'.usteer-dl dt{font-size:.78em;font-weight:600;color:var(--text-color-low,#666);line-height:1.25}',
			'.usteer-dl dd{margin:.05rem 0 0;overflow-wrap:anywhere;line-height:1.3}',
			'.usteer-inline-form{display:flex;flex-wrap:wrap;gap:.5rem;align-items:flex-end;margin-top:.5rem}',
			'.usteer-inline-form .usteer-field{display:flex;flex-direction:column;gap:.15rem}',
			'.usteer-form-row{display:flex;flex-direction:column;gap:.15rem;min-width:10rem}',
			'.usteer-actions{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center;margin-top:.45rem}',
			'.usteer-profile-picker{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}',
			'.usteer-profile-picker select{min-width:22rem;max-width:100%;flex:1 1 18rem}',
			'.usteer-profile-details{margin-top:.75rem;padding:.65rem .8rem;border:1px solid var(--border-color-medium,#ccc);border-radius:var(--border-radius,4px);background:var(--background-color-medium,transparent)}',
			'.usteer-profile-details h4{margin:0 0 .3rem}',
			'.usteer-profile-details ul{list-style:none;margin:.35rem 0 0;padding:0}',
			'.usteer-profile-details li{margin:.2rem 0;line-height:1.35}',
			'.usteer-feature-mark{font-weight:700;margin-right:.4rem}',
			'.usteer-feature-mark.good{color:var(--success,#2e7d32)}',
			'.usteer-feature-mark.bad{color:var(--error,#c62828)}',
			'@media(max-width:600px){.usteer-card{padding:.6rem}.usteer-kv{grid-template-columns:1fr}.usteer-dl{grid-template-columns:repeat(auto-fit,minmax(9rem,1fr))}.usteer-profile-picker select{min-width:0;width:100%}.usteer-opt{grid-template-columns:1fr}.usteer-toolbar .cbi-input-text,.usteer-toolbar .cbi-input-select{min-width:0;width:100%}}'
		].join('');
	},

	_buildShell: function() {
		var self = this;
		if (!this.root)
			this.root = E('div');
		this.root.innerHTML = '';
		this._headerBadges = E('div', { 'class': 'usteer-header-badges', 'aria-live': 'polite' });
		var refreshBtn = E('button', {
			'type': 'button',
			'class': 'btn cbi-button',
			'title': _('Reload data from the daemon and /etc/config/usteer-pro'),
			'click': function() {
				self._doRefresh(true);
			}
		}, _('Refresh'));
		var header = E('div', { 'class': 'usteer-header' }, [
			E('div', {}, [
				E('h2', {}, _('Usteer Pro')),
				E('div', { 'class': 'usteer-muted' }, _('Monitor steering state and edit documented Usteer Pro configuration. No manual steering actions are sent from this page.'))
			]),
			E('div', { 'class': 'usteer-header-badges' }, [ this._headerBadges, refreshBtn ])
		]);
		var tabs = [
			[ 'overview', _('Overview') ],
			[ 'clients', _('Clients') ],
			[ 'network', _('Network') ],
			[ 'settings', _('Settings') ]
		];
		this._tabEls = {};
		var nav = E('nav', { 'class': 'usteer-tabs', 'aria-label': _('Usteer Pro sections') }, tabs.map(function(t) {
			var a = E('a', {
				'href': self._urlFor(t[0], null),
				'role': 'tab',
				'data-tab': t[0],
				'click': function(ev) {
					ev.preventDefault();
					self._switchTab(t[0]);
				}
			}, t[1]);
			self._tabEls[t[0]] = a;
			return a;
		}));
		this.contentEl = E('div', { 'class': 'usteer-content', 'id': 'usteer-pro-content' });
		this.root.appendChild(E('style', {}, this._pageCss()));
		this.root.appendChild(E('div', { 'class': 'usteer-page' }, [ header, nav, this.contentEl ]));
	},

	_updateNav: function() {
		var st = this.state;
		Object.keys(this._tabEls || {}).forEach(function(tab) {
			var el = this._tabEls[tab];
			var active = tab === st.tab;
			el.setAttribute('class', active ? 'active' : '');
			el.setAttribute('aria-selected', active ? 'true' : 'false');
			el.setAttribute('tabindex', active ? '0' : '-1');
		}, this);
	},

	_isMonitorOnly: function() {
		var st = this.state;
		if (st.statusOk && st.status && st.status.monitor_only)
			return true;
		if (st.schemaOk && st.effective && H.has(st.effective, 'monitor_only') && st.effective.monitor_only)
			return true;
		return false;
	},

	_updateHeader: function() {
		if (!this._headerBadges)
			return;
		var st = this.state;
		this._headerBadges.innerHTML = '';
		if (!st.loaded)
			this._headerBadges.appendChild(badge(_('Loading…'), 'muted'));
		else if (st.statusOk)
			this._headerBadges.appendChild(badge(_('Daemon online'), 'good'));
		else if (st.statusObjectMissing)
			this._headerBadges.appendChild(badge(_('Daemon unreachable'), 'danger'));
		else if (st.statusMissing)
			this._headerBadges.appendChild(badge(_('API mismatch'), 'danger'));
		else
			this._headerBadges.appendChild(badge(_('Daemon status unavailable'), 'danger'));
		if (this._isMonitorOnly())
			this._headerBadges.appendChild(badge(_('Monitor-only'), 'warn', _('All steering is disabled while monitor_only is active')));
		var profile = this._currentProfileName();
		if (profile)
			this._headerBadges.appendChild(badge(profile === 'custom' ? _('Custom settings') : _('Profile: %s').format(H.profileTitle(st.schema, profile)), 'info'));
		if (st.lastUpdated)
			this._headerBadges.appendChild(badge(_('Updated %s').format(formatAge(st.lastUpdated)), 'muted'));
	},

	_currentProfileName: function() {
		var st = this.state;
		if (st.schemaOk && st.schema && st.schema.profiles && st.schema.profiles.length)
			return H.currentProfileName(st.schema, st.statusOk ? st.status : null, st.effective);
		if (st.statusOk && st.status && st.status.profile)
			return st.status.profile;
		return null;
	},

	_renderCurrent: function() {
		if (!this.contentEl)
			return;
		this._updateNav();
		this._updateHeader();
		this.contentEl.innerHTML = '';
		var st = this.state;
		if (!st.loaded && (st.refreshing || st.loading)) {
			this.contentEl.appendChild(
				E('div', { 'class': 'usteer-card', 'aria-busy': 'true' }, [
					E('p', {}, _('Loading usteer-pro status and configuration…'))
				])
			);
			return;
		}
		var view;
		switch (st.tab) {
		case 'clients':
			view = this._renderClients();
			break;
		case 'network':
			view = this._renderNetwork();
			break;
		case 'settings':
			view = this._renderSettings();
			break;
		default:
			view = this._renderOverview();
			break;
		}
		if (Array.isArray(view)) {
			_flattenChildren(view, []).forEach(function(node) {
				if (node && typeof node === 'object' && typeof node.nodeType === 'number')
					this.contentEl.appendChild(node);
				else if (node !== null && node !== undefined && node !== false)
					this.contentEl.appendChild(document.createTextNode(String(node)));
			}, this);
		} else if (view) {
			this.contentEl.appendChild(view);
		}
	},

	_poll: function() {
		var st = this.state;
		if (st.busy || st.refreshing)
			return;
		try {
			if (document.visibilityState === 'hidden')
				return;
		} catch (e) {
			/* ignore */
		}
		this._doRefresh(false);
	},

	_shouldSkipAutoRender: function() {
		try {
			var active = document.activeElement;
			if (!active || !this.contentEl || !this.contentEl.contains(active))
				return false;
			var tag = String(active.tagName || '').toUpperCase();
			return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
		} catch (e) {
			return false;
		}
	},

	_loadUciSnapshot: function(force) {
		var self = this;
		return Promise.resolve().then(function() {
			if (force && typeof uci.unload === 'function')
				uci.unload(H.CONFIG);
			return uci.load(H.CONFIG);
		}).then(function() {
			return (uci.sections(H.CONFIG) || []).map(function(sec) { return H.clone(sec); });
		});
	},

	_callEvents: function(filters) {
		var f = filters || { client: '', action: '', severity: '', limit: 25 };
		var limit = Number(f.limit) || 25;
		if (limit < 1)
			limit = 1;
		if (limit > 100)
			limit = 100;
		return callGetEvents(
			f.client ? String(f.client).trim() || undefined : undefined,
			f.action ? String(f.action).trim() || undefined : undefined,
			f.severity || undefined,
			limit
		);
	},

	_doRefresh: function(initial, forceInternal) {
		var self = this;
		var st = this.state;
		if (!initial && !forceInternal && (st.busy || st.refreshing))
			return Promise.resolve();
		if (st.refreshing && st.refreshPromise)
			return st.refreshPromise;
		st.refreshing = true;
		if (initial && !st.loaded) {
			st.loading = true;
			this._renderCurrent();
		}
		var applied = st.events.applied;
		var p = Promise.all([
			settle(this._loadUciSnapshot(true)),
			settle(callGetSchema()),
			settle(callGetConfig()),
			settle(callGetStatus()),
			settle(this._callEvents(applied)),
			settle(callLocalInfo()),
			settle(callRemoteInfo()),
			settle(callRemoteHosts()),
			settle(callGetClients()),
			settle(callConnectedClients())
		]).then(function(results) {
			self._applyRefreshResults(results);
			if (st.selectedClient && st.tab === 'clients' && !st.clientInfoMethodMissing) {
				self._ensureOverrideDraft(st.selectedClient);
				return self._fetchClientInfo(st.selectedClient, true).then(function() {}, function() {});
			}
		}).catch(function(err) {
			st.refreshError = errorText(err);
		}).then(function() {
			st.refreshing = false;
			st.loading = false;
			st.loaded = true;
			st.lastUpdated = Date.now();
			st.refreshPromise = null;
			if (!self._shouldSkipAutoRender() || initial)
				self._renderCurrent();
		});
		st.refreshPromise = p;
		return p;
	},

	_applyRefreshResults: function(results) {
		var st = this.state;
		var i;
		/* UCI snapshot */
		var uciRes = results[0];
		if (uciRes.ok) {
			st.uci.loaded = true;
			st.uci.error = null;
			st.uci.sections = uciRes.data || [];
		} else {
			st.uci.loaded = false;
			st.uci.error = errorText(uciRes.error);
			st.uci.sections = [];
		}
		/* schema */
		var schemaRes = results[1];
		st.schemaOk = false;
		st.schema = null;
		st.schemaErr = null;
		st.schemaMissing = false;
		st.schemaRawVersion = null;
		if (schemaRes.ok && isObject(schemaRes.data) && Array.isArray(schemaRes.data.options)) {
			st.schemaRawVersion = schemaRes.data.schema_version;
			st.schema = H.normalizeSchema(schemaRes.data);
			st.schemaOk = true;
		} else if (schemaRes.ok) {
			st.schemaErr = _('get_schema returned a malformed schema (options array missing).');
			st.schema = H.normalizeSchema(isObject(schemaRes.data) ? schemaRes.data : {});
		} else {
			st.schemaErr = errorText(schemaRes.error);
			st.schemaMissing = isMethodMissing(schemaRes.error);
			st.schema = H.normalizeSchema({ options: [], profiles: [] });
		}
		/* config */
		var cfgRes = results[2];
		if (cfgRes.ok && isObject(cfgRes.data)) {
			st.configOk = true;
			st.config = cfgRes.data;
			st.configErr = null;
			st.configMissing = false;
		} else if (cfgRes.ok) {
			st.configOk = false;
			st.config = null;
			st.configErr = _('get_config returned a malformed configuration.');
			st.configMissing = false;
		} else {
			st.configOk = false;
			st.config = null;
			st.configErr = errorText(cfgRes.error);
			st.configMissing = isMethodMissing(cfgRes.error);
		}
		/* status */
		var statRes = results[3];
		if (statRes.ok && isObject(statRes.data)) {
			st.statusOk = true;
			st.status = statRes.data;
			st.statusErr = null;
			st.statusMissing = false;
			st.statusObjectMissing = false;
		} else if (statRes.ok) {
			st.statusOk = false;
			st.status = null;
			st.statusErr = _('get_status returned malformed data.');
			st.statusMissing = false;
			st.statusObjectMissing = false;
		} else {
			st.statusOk = false;
			st.status = null;
			st.statusErr = errorText(statRes.error);
			st.statusMissing = isMethodMissing(statRes.error);
			st.statusObjectMissing = !st.statusMissing && isObjectMissing(statRes.error);
		}
		/* events */
		this._applyEventsResult(results[4]);
		/* info methods */
		var infoKeys = [ 'localInfo', 'remoteInfo', 'remoteHosts', 'clientsResp' ];
		for (i = 0; i < infoKeys.length; i++) {
			var key = infoKeys[i];
			var r = results[5 + i];
			if (r.ok) {
				st[key] = { ok: true, data: r.data, error: null, missing: false };
			} else {
				st[key] = { ok: false, data: null, error: errorText(r.error), missing: isMethodMissing(r.error) };
			}
		}
		st.clientsResp.ok = st.clientsResp.ok && (isObject(st.clientsResp.data) || Array.isArray(st.clientsResp.data));
		var ccRes = results[9];
		if (ccRes.ok && ccRes.data !== undefined && ccRes.data !== null) {
			st.connectedClients = { ok: true, data: ccRes.data, error: null, missing: false };
			st.connectedSet = normalizeConnectedClients(ccRes.data);
		} else if (ccRes.ok) {
			st.connectedClients = { ok: true, data: ccRes.data, error: null, missing: false };
			st.connectedSet = null;
		} else {
			st.connectedClients = { ok: false, data: null, error: errorText(ccRes.error), missing: isMethodMissing(ccRes.error) };
			st.connectedSet = null;
		}
		this._buildUciModel();
		this._buildEffective();
		this._buildNetworkData();
		this._buildClients();
		this._pruneClientInfo();
		this._updateWarnings();
	},

	_applyEventsResult: function(res) {
		var ev = this.state.events;
		ev.loading = false;
		if (res && res.ok) {
			var norm = normalizeEventsResponse(res.data);
			ev.ok = true;
			ev.error = null;
			ev.missing = false;
			ev.events = norm.events;
			ev.dropped = norm.dropped;
			ev.clearsOnRestart = norm.clearsOnRestart;
		} else {
			ev.ok = false;
			ev.error = res && res.error ? errorText(res.error) : '';
			ev.missing = !!(res && isMethodMissing(res.error));
			ev.events = [];
			ev.dropped = 0;
		}
	},

	_buildUciModel: function() {
		var st = this.state;
		var sections = st.uci.sections || [];
		var global = H.findGlobalSection(sections);
		st.uci.globalSid = global ? global['.name'] : null;
		st.uci.globalType = global ? global['.type'] : null;
		st.uci.uciGlobal = {};
		st.uci.sectionVals = {};
		if (!st.uci.loaded || !st.schema || !st.schema.options)
			return;
		st.schema.options.forEach(function(opt) {
			var spec = H.sectionSpecByOption(st.schema, opt.name);
			if (spec) {
				st.uci.sectionVals[opt.name] = H.uciSectionArray(sections, spec);
				return;
			}
			if (opt.kind === 'section')
				return;
			if (global && H.has(global, opt.name))
				st.uci.uciGlobal[opt.name] = H.parseUciGlobalOption(opt, global[opt.name]);
		});
	},

	_buildEffective: function() {
		var st = this.state;
		if (!st.schemaOk || !st.schema) {
			st.effective = {};
			return;
		}
		var merged = {};
		Object.keys(st.uci.uciGlobal || {}).forEach(function(k) { merged[k] = st.uci.uciGlobal[k]; });
		Object.keys(st.uci.sectionVals || {}).forEach(function(k) { merged[k] = st.uci.sectionVals[k]; });
		st.effective = H.effectiveConfig(st.schema, st.configOk ? st.config : null, merged, st.localPatch);
	},

	_entriesFromInfo: function(infoObj, source) {
		var out = [];
		if (!infoObj || !infoObj.ok || !infoObj.data)
			return out;
		var data = infoObj.data;
		var items = [];
		if (Array.isArray(data)) {
			data.forEach(function(item, idx) {
				if (isObject(item))
					items.push({ key: firstString(item.wlan, item.interface, item.iface, item.key, item.id, String(idx)), data: item });
			});
		} else if (isObject(data)) {
			Object.keys(data).forEach(function(k) {
				if (isObject(data[k]))
					items.push({ key: k, data: data[k] });
			});
		}
		var peerByAddr = {};
		(this.state.peers || []).forEach(function(p) {
			if (p.addr)
				peerByAddr[p.addr.toLowerCase()] = p;
		});
		var self = this;
		items.forEach(function(item) {
			var val = item.data;
			var ctx = isObject(val.context) ? val.context : (isObject(val.ctx) ? val.ctx : val);
			var key = item.key;
			var parts = key.split('#');
			var iface = firstString(val.interface, val.wlan, val.iface, (parts.length > 1 ? parts.slice(1).join('#') : key));
			var nodeName = firstString(val.node_name, val.hostname, val.ap, val.node, ctx.node, ctx.ap, '');
			var addr = '';
			if (source === 'remote')
				addr = firstString(val.addr, val.address, val.node_addr, val.node, (parts.length > 1 ? parts[0] : ''));
			else
				addr = firstString(val.addr, val.address, val.node_addr, '');
			var peer = addr ? peerByAddr[addr.toLowerCase()] : null;
			var host = peer ? peer.hostname : '';
			var apLabel;
			if (source === 'remote') {
				if (host)
					apLabel = host + ' (' + addr + ')';
				else if (addr)
					apLabel = addr;
				else
					apLabel = nodeName || _('Remote AP');
			} else {
				if (nodeName && addr && nodeName !== addr)
					apLabel = nodeName + ' (' + addr + ')';
				else
					apLabel = nodeName || addr || _('Local AP');
			}
			var radio = firstString(ctx.radio, val.radio, val.wiphy, (iface.match(/phy\d+/) || [])[0], iface);
			var freq = firstNumber(ctx.freq, val.freq, ctx.frequency, val.frequency);
			var band = firstString(ctx.band, val.band, freqToBand(freq));
			var role = firstString(ctx.role, val.role);
			var hintRole = firstString(ctx.role_hint, val.role_hint, ctx.suggested_role, val.suggested_role);
			if (KNOWN_ROLES.indexOf(hintRole) < 0 || hintRole === 'normal')
				hintRole = '';
			var hintReason = firstString(ctx.role_hint_reason, val.role_hint_reason,
				ctx.suggested_role_reason, val.suggested_role_reason,
				ctx.role_hint_reason_text, val.role_hint_reason_text);
			var apKey = source + '|' + (source === 'remote' ? (addr || nodeName || key) : (nodeName || addr || 'local'));
			out.push({
				key: key,
				source: source,
				apKey: apKey,
				apAddr: addr,
				nodeName: nodeName,
				apLabel: apLabel,
				iface: iface,
				radio: radio,
				radioKey: apKey + '|' + (radio || iface || 'radio'),
				bssid: firstString(ctx.bssid, val.bssid),
				ssid: firstString(ctx.ssid, val.ssid, val.network),
				freq: freq,
				band: band,
				channel: firstNumber(ctx.channel, val.channel),
				nAssoc: firstNumber(ctx.n_assoc, val.n_assoc, ctx.assoc_count, val.assoc_count, ctx.clients_count, val.clients_count),
				maxAssoc: firstNumber(ctx.max_assoc, ctx.ap_max_assoc, val.max_assoc, ctx.max_assoc),
				usePct: firstNumber(ctx.use_pct, val.use_pct, ctx.radio_use_pct, val.radio_use_pct),
				load: firstNumber(ctx.radio_load, val.radio_load, ctx.load, val.load),
				radioNAssoc: firstNumber(ctx.radio_n_assoc, val.radio_n_assoc),
				apClass: firstString(ctx.ap_class, val.ap_class),
				role: role,
				roleSource: firstString(ctx.role_source, val.role_source),
				tier: firstNumber(ctx.ap_tier, ctx.tier, val.tier),
				tierSource: firstString(ctx.ap_tier_source, ctx.tier_source, val.ap_tier_source, val.tier_source),
				capacityWeight: firstNumber(ctx.capacity_weight, val.capacity_weight),
				capacityWeightSource: firstString(ctx.capacity_weight_source, val.capacity_weight_source),
				signalOffset: firstNumber(ctx.signal_offset, val.signal_offset),
				protected: ctx.protected !== undefined ? ctx.protected : val.protected,
				fallbackOnly: ctx.fallback_only !== undefined ? ctx.fallback_only : val.fallback_only,
				hintRole: hintRole,
				hintReason: hintReason,
				ctx: ctx,
				raw: val,
				capabilityParts: self._radioCapabilityParts(ctx, val)
			});
		});
		return out;
	},

	_radioCapabilityParts: function(ctx, val) {
		var parts = [];
		var htmode = firstString(ctx.radio_htmode, val.radio_htmode, ctx.htmode);
		var hwmode = firstString(ctx.radio_hwmode, val.radio_hwmode, ctx.hwmode);
		var gen = firstNumber(ctx.radio_generation, val.radio_generation, ctx.generation);
		var streams = firstNumber(ctx.radio_streams, val.radio_streams, ctx.streams);
		var width = firstNumber(ctx.radio_width, val.radio_width, ctx.width);
		var caps = ctx.radio_caps !== undefined ? ctx.radio_caps : val.radio_caps;
		var capsValid = ctx.radio_caps_valid !== undefined ? ctx.radio_caps_valid : val.radio_caps_valid;
		if (hwmode)
			parts.push(_('Mode: %s').format(hwmode));
		if (htmode)
			parts.push(_('HT mode: %s').format(htmode));
		if (gen !== null)
			parts.push(_('Generation: %s').format(String(gen)));
		if (streams !== null)
			parts.push(_('Streams: %s').format(String(streams)));
		if (width !== null)
			parts.push(_('Width: %s MHz').format(String(width)));
		if (caps !== undefined && caps !== null && caps !== '')
			parts.push(_('Capabilities: %s').format(formatValue(caps)));
		if (capsValid === false)
			parts.push(_('Capabilities not verified'));
		return parts;
	},

	_buildNetworkData: function() {
		var st = this.state;
		st.peers = normalizePeers(st.remoteHosts.ok ? st.remoteHosts.data : null);
		if (!st.peers.length && st.remoteEntries && st.remoteEntries.length) {
			/* build entries first needs peers; use remote info addresses as fallback labels */
		}
		st.localEntries = this._entriesFromInfo(st.localInfo, 'local');
		st.remoteEntries = this._entriesFromInfo(st.remoteInfo, 'remote');
		if (!st.peers.length) {
			var seen = {};
			st.remoteEntries.forEach(function(e) {
				if (e.apAddr && !seen[e.apAddr.toLowerCase()]) {
					seen[e.apAddr.toLowerCase()] = true;
					st.peers.push({
						key: e.apAddr,
						addr: e.apAddr,
						hostname: '',
						label: e.apAddr,
						id: '',
						raw: {}
					});
				}
			});
		}
		var allEntries = st.localEntries.concat(st.remoteEntries);
		var groups = {};
		allEntries.forEach(function(e) {
			var key = e.radioKey;
			var g = groups[key];
			if (!g) {
				g = {
					key: key,
					source: e.source,
					apKey: e.apKey,
					apAddr: e.apAddr,
					apLabel: e.apLabel,
					radio: e.radio,
					entries: [],
					bands: [],
					apClass: '',
					role: '',
					roleSource: '',
					tier: null,
					tierSource: '',
					capacityWeight: null,
					capacityWeightSource: '',
					signalOffset: null,
					protected: null,
					fallbackOnly: null,
					radioNAssoc: null,
					load: null,
					usePct: null,
					maxAssoc: null,
					hintRole: '',
					hintReason: '',
					capabilityParts: []
				};
				groups[key] = g;
			}
			g.entries.push(e);
			if (e.band && g.bands.indexOf(e.band) < 0)
				g.bands.push(e.band);
			if (!g.apClass && e.apClass) g.apClass = e.apClass;
			if (!g.role && e.role) g.role = e.role;
			if (!g.roleSource && e.roleSource) g.roleSource = e.roleSource;
			if (g.tier === null && e.tier !== null) g.tier = e.tier;
			if (!g.tierSource && e.tierSource) g.tierSource = e.tierSource;
			if (g.capacityWeight === null && e.capacityWeight !== null) g.capacityWeight = e.capacityWeight;
			if (!g.capacityWeightSource && e.capacityWeightSource) g.capacityWeightSource = e.capacityWeightSource;
			if (g.signalOffset === null && e.signalOffset !== null) g.signalOffset = e.signalOffset;
			if (g.protected === null && e.protected !== undefined) g.protected = e.protected;
			if (g.fallbackOnly === null && e.fallbackOnly !== undefined) g.fallbackOnly = e.fallbackOnly;
			if (g.radioNAssoc === null && e.radioNAssoc !== null) g.radioNAssoc = e.radioNAssoc;
			if (g.load === null && e.load !== null) g.load = e.load;
			if (g.usePct === null && e.usePct !== null) g.usePct = e.usePct;
			if (g.maxAssoc === null && e.maxAssoc !== null) g.maxAssoc = e.maxAssoc;
			if (!g.hintRole && e.hintRole) {
				g.hintRole = e.hintRole;
				g.hintReason = e.hintReason;
			}
			if (!g.capabilityParts.length && e.capabilityParts.length)
				g.capabilityParts = e.capabilityParts.slice();
		});
		Object.keys(groups).forEach(function(k) {
			var g = groups[k];
			var sumClients = null;
			var haveClients = false;
			g.entries.forEach(function(e) {
				if (e.nAssoc !== null) {
					haveClients = true;
					sumClients = (sumClients || 0) + e.nAssoc;
				}
			});
			g.clients = g.radioNAssoc !== null ? g.radioNAssoc : (haveClients ? sumClients : null);
			g.bandText = g.bands.length ? g.bands.join(', ') : _('Unknown band');
		});
		st.radioGroups = Object.keys(groups).map(function(k) { return groups[k]; }).sort(function(a, b) {
			if (a.source !== b.source)
				return a.source === 'local' ? -1 : 1;
			return String(a.apLabel).localeCompare(String(b.apLabel)) || String(a.radio).localeCompare(String(b.radio));
		});
	},

	_lookupEntryForKey: function(key) {
		var st = this.state;
		var entries = st.localEntries.concat(st.remoteEntries);
		var i;
		for (i = 0; i < entries.length; i++)
			if (entries[i].key === key)
				return entries[i];
		for (i = 0; i < entries.length; i++)
			if (entries[i].iface === key)
				return entries[i];
		if (String(key).indexOf('#') >= 0) {
			var parts = String(key).split('#');
			var iface = parts.slice(1).join('#');
			for (i = 0; i < entries.length; i++)
				if (entries[i].iface === iface)
					return entries[i];
		}
		return null;
	},

	_sourceForKey: function(key, entry) {
		if (entry && entry.source)
			return entry.source;
		var st = this.state;
		var parts = String(key || '').split('#');
		if (parts.length > 1) {
			var first = parts[0].toLowerCase();
			for (var i = 0; i < (st.peers || []).length; i++)
				if (st.peers[i].addr && st.peers[i].addr.toLowerCase() === first)
					return 'remote';
		}
		return 'local';
	},

	_normalizeObservation: function(obj, key, source) {
		var st = this.state;
		var entry = this._lookupEntryForKey(key);
		var parts = String(key || '').split('#');
		var iface = firstString(obj.interface, obj.wlan, obj.iface, obj.bss,
			(parts.length > 1 ? parts.slice(1).join('#') : key));
		var node = firstString(obj.node, obj.node_name, obj.ap, entry ? entry.apLabel : '',
			(parts.length > 1 ? parts[0] : ''));
		var sig = unpackSignal(firstNumber(obj.signal, obj.signal_dbm));
		var freq = firstNumber(obj.freq, obj.frequency, entry ? entry.freq : null);
		return {
			key: key,
			rawKey: key,
			node: node,
			apLabel: entry ? entry.apLabel : node,
			source: this._sourceForKey(key, entry),
			iface: iface,
			connected: obj.connected !== undefined ? !!obj.connected : !!obj.associated,
			signal: sig,
			radio: firstString(obj.radio, entry ? entry.radio : ''),
			bssid: firstString(obj.bssid, obj.bss, entry ? entry.bssid : ''),
			ssid: firstString(obj.ssid, obj.network, entry ? entry.ssid : ''),
			freq: freq,
			band: firstString(obj.band, entry ? entry.band : '', freqToBand(freq))
		};
	},

	_extractObservations: function(raw, rawKey) {
		var self = this;
		var out = [];
		var add = function(obj, key) {
			if (!isObject(obj))
				return;
			out.push(self._normalizeObservation(obj, firstString(key, rawKey), rawKey));
		};
		if (Array.isArray(raw.observations) && raw.observations.length) {
			raw.observations.forEach(function(item) {
				if (isObject(item))
					add(item, firstString(item.key, item.wlan, item.interface, item.iface, rawKey));
			});
		} else if (Array.isArray(raw.stas) && raw.stas.length) {
			raw.stas.forEach(function(item) {
				if (isObject(item))
					add(item, firstString(item.key, item.wlan, item.interface, item.iface, rawKey));
			});
		} else if (isObject(raw.observations)) {
			Object.keys(raw.observations).forEach(function(k) { add(raw.observations[k], k); });
		} else if (isObject(raw.wlan)) {
			Object.keys(raw.wlan).forEach(function(k) { add(raw.wlan[k], k); });
		} else if (isObject(raw.nodes) && !looksLikeEnrichedClient(raw)) {
			Object.keys(raw.nodes).forEach(function(k) { add(raw.nodes[k], k); });
		} else if (!looksLikeEnrichedClient(raw)) {
			observationsFromLegacy(raw).forEach(function(o) { add(o.data, o.key); });
		} else if (raw.connected !== undefined || raw.signal !== undefined || raw.node || raw.bssid) {
			add(raw, rawKey);
		}
		return out;
	},

	_normalizeClientEntry: function(raw, rawKey) {
		if (!isObject(raw))
			return null;
		var mac = H.normalizeMac(firstString(raw.mac, raw.address, rawKey));
		if (!mac || mac === '00:00:00:00:00:00' || mac === '02:00:00:00:00:00')
			return null;
		var observations = this._extractObservations(raw, rawKey);
		var connectedSet = this.state.connectedSet;
		var connected = raw.connected !== undefined && raw.connected !== null ? !!raw.connected : observations.some(function(o) { return o.connected; });
		if (connectedSet && connectedSet.has(mac))
			connected = true;
		var best = null;
		var connectedObs = observations.filter(function(o) { return o.connected; });
		var pool = connectedObs.length ? connectedObs : observations;
		pool.forEach(function(o) {
			if (!best || (o.signal !== null && (best.signal === null || o.signal > best.signal)))
				best = o;
		});
		if (!best && observations.length)
			best = observations[0];
		var hostname = firstString(raw.hostname, raw.host, raw.name, raw.dhcp_hostname);
		var freq = firstNumber(raw.freq, raw.frequency, best ? best.freq : null);
		var band = firstString(raw.band, best ? best.band : '', freqToBand(freq));
		var signal = unpackSignal(firstNumber(raw.signal, raw.signal_dbm, best ? best.signal : null));
		var caps = collectCapabilities([raw]);
		var overrideRaw = isObject(raw.override) ? raw.override :
			(isObject(raw.overrides) ? raw.overrides : (isObject(raw.mac_override) ? raw.mac_override : null));
		var steeringRaw = isObject(raw.steering) ? raw.steering : (isObject(raw.steer) ? raw.steer : null);
		var steeringState = firstString(
			steeringRaw ? firstString(steeringRaw.state, steeringRaw.status) : '',
			raw.steering_state, raw.steer_state, raw.state
		);
		var steeringReason = firstString(
			steeringRaw ? firstString(steeringRaw.reason, steeringRaw.detail) : '',
			raw.steering_reason, raw.reason
		);
		return {
			mac: mac,
			hostname: hostname,
			connected: connected,
			node: firstString(raw.node, raw.ap, raw.node_name, raw.ap_name, raw.host, best ? best.node : ''),
			apLabel: firstString(raw.ap_name, raw.ap, raw.node, best ? best.apLabel : ''),
			radio: firstString(raw.radio, best ? best.radio : ''),
			bssid: firstString(H.normalizeMac(firstString(raw.bssid, raw.bss)), firstString(raw.bssid, raw.bss, best ? best.bssid : '')),
			band: band,
			freq: freq,
			signal: signal,
			iface: firstString(raw.interface, raw.wlan, raw.iface, best ? best.iface : ''),
			ssid: firstString(raw.ssid, raw.network, best ? best.ssid : ''),
			observations: observations,
			capabilities: caps,
			override: H.normalizeOptionValue({ kind: 'section', sectionSpec: H.SECTION_SPECS.mac_override },
				overrideRaw ? Object.assign({ mac: mac }, overrideRaw) : { mac: mac }),
			overrideRaw: overrideRaw,
			steering: steeringRaw || {},
			steeringState: steeringState,
			steeringReason: steeringReason,
			attempts: Array.isArray(raw.attempts) ? raw.attempts : (Array.isArray(raw.recent_attempts) ? raw.recent_attempts : []),
			outcomes: raw.outcomes !== undefined ? raw.outcomes : (raw.steering_outcomes !== undefined ? raw.steering_outcomes : null),
			cooldown: raw.cooldown !== undefined ? raw.cooldown : (raw.cooldown_ms !== undefined ? raw.cooldown_ms : null),
			raw: raw
		};
	},

	_buildClients: function() {
		var st = this.state;
		var out = [];
		if (st.clientsResp.ok && st.clientsResp.data) {
			var data = st.clientsResp.data;
			var items = [];
			if (Array.isArray(data)) {
				data.forEach(function(item) {
					if (isObject(item))
						items.push({ key: firstString(item.mac, item.address, ''), raw: item });
				});
			} else if (isObject(data)) {
				var src = (isObject(data.clients) && !data.mac) ? data.clients : data;
				Object.keys(src).forEach(function(k) {
					if (isObject(src[k]))
						items.push({ key: k, raw: src[k] });
				});
			}
			items.forEach(function(item) {
				var c = this._normalizeClientEntry(item.raw, item.key);
				if (c)
					out.push(c);
			}, this);
		}
		out.sort(function(a, b) {
			if (a.connected !== b.connected)
				return a.connected ? -1 : 1;
			if (a.signal !== null && b.signal !== null && a.signal !== b.signal)
				return b.signal - a.signal;
			return String(a.hostname || a.mac).localeCompare(String(b.hostname || b.mac));
		});
		st.clientList = out;
	},

	_pruneClientInfo: function() {
		var st = this.state;
		var keep = {};
		Object.keys(st.clientInfo || {}).forEach(function(mac) {
			if (mac === st.selectedClient || st.clientInfo[mac].loading)
				keep[mac] = st.clientInfo[mac];
		});
		st.clientInfo = keep;
	},

	_warningGuidance: function(code, message) {
		var s = (String(code || '') + ' ' + String(message || '')).toLowerCase();
		if (/monitor/.test(s))
			return {
				cause: _('The monitor_only setting is enabled, so steering is intentionally disabled.'),
				resolution: _('Disable monitor_only in Settings and apply a normal profile when you want steering to run.')
			};
		if (/hostapd|control interface|bss.?tm|probe.?auth|kick/.test(s))
			return {
				cause: _('A wireless control interface or the required 802.11 capability is unavailable for one or more radios or clients.'),
				resolution: _('Check that the wireless interfaces and hostapd/wpa_supplicant control sockets are present and that the driver exposes the needed capability. Steering methods that need the missing capability stay unavailable.')
			};
		if (/topolog|peer|remote|neighbor|coord/.test(s))
			return {
				cause: _('Some remote APs, peers or client topology information could not be discovered or exchanged.'),
				resolution: _('Verify that peer addresses are reachable on the management network, that interfaces are up, and refresh this page. Local steering can continue without remote peers.')
			};
		if (/schema|method|mismatch|unsupported|version|config/.test(s))
			return {
				cause: _('The LuCI app and the running usteer-pro daemon do not fully agree on the available API, schema or configuration.'),
				resolution: _('Update usteer-pro and luci-app-usteer-pro together, then refresh. Options shown from the daemon schema remain editable when available.')
			};
		if (/kernel|nl80211|driver/.test(s))
			return {
				cause: _('The kernel or wireless driver did not expose a capability expected by usteer-pro.'),
				resolution: _('Check driver and firmware support for this radio and update OpenWrt or the wireless driver if needed.')
			};
		if (/uci|config file|permission/.test(s))
			return {
				cause: _('The UCI configuration for usteer-pro could not be read or written completely.'),
				resolution: _('Check permissions on /etc/config/usteer-pro and the LuCI ACL, then refresh.')
			};
		return {
			cause: _('The daemon or LuCI reported a condition that may limit monitoring or steering.'),
			resolution: _('Review the message, check the daemon and wireless state, then refresh. Details are also available from the daemon log.')
		};
	},

	_updateWarnings: function() {
		var st = this.state;
		var self = this;
		var list = [];
		var seen = {};
		var push = function(code, severity, message, cause, resolution) {
			var dedup = String(code) + '|' + String(message);
			if (seen[dedup])
				return;
			seen[dedup] = true;
			var g = self._warningGuidance(code, message);
			list.push({
				code: code || '',
				severity: severity || 'warning',
				message: message || '',
				cause: cause || g.cause,
				resolution: resolution || g.resolution,
				source: 'ui'
			});
		};
		if (st.statusOk && isObject(st.status) && st.status.warnings) {
			asArray(st.status.warnings).forEach(function(w) {
				if (isObject(w)) {
					var code = firstString(w.code, w.warning, 'daemon_warning');
					var msg = firstString(w.message, w.msg, formatValue(w));
					if (!msg)
						msg = _('The daemon reported a warning.');
					var g = self._warningGuidance(code, msg);
					var dedup = code + '|' + msg;
					if (seen[dedup])
						return;
					seen[dedup] = true;
					list.push({
						code: code,
						severity: firstString(w.severity, 'warning'),
						message: msg,
						cause: firstString(w.cause, g.cause),
						resolution: firstString(w.resolution, w.remedy, g.resolution),
						source: 'daemon'
					});
				} else if (typeof w === 'string') {
					push('daemon_warning', 'warning', w);
				}
			});
		}
		if (st.statusMissing)
			push('status_method_missing', 'error', methodMissingText('get_status', st.statusErr));
		else if (st.statusObjectMissing)
			push('daemon_unreachable', 'error',
				_('Cannot reach the usteer-pro daemon on ubus.'),
				_('The usteer-pro ubus object is not registered, which usually means the daemon is stopped, crashed or failed to start.'),
				_('Start or restart the usteer-pro service from System → Startup (or the command line), then refresh this page. When no daemon is running, configuration in Settings cannot be applied.'));
		else if (!st.statusOk && st.statusErr)
			push('status_error', 'error', _('Unable to read daemon status: %s').format(st.statusErr));
		if (st.schemaMissing)
			push('schema_method_missing', 'error', methodMissingText('get_schema', st.schemaErr));
		else if (!st.schemaOk && st.schemaErr)
			push('schema_invalid', 'warning', _('The daemon schema is unavailable or invalid: %s').format(st.schemaErr));
		if (st.schemaOk && st.schemaRawVersion !== undefined && st.schemaRawVersion !== null && Number(st.schemaRawVersion) !== 1)
			push('schema_version_mismatch', 'warning',
				_('Daemon schema version %s differs from the supported version 1. Some options or profiles may be interpreted differently.').format(String(st.schemaRawVersion)));
		if (st.schemaOk && st.schema && st.schema.warnings && st.schema.warnings.length) {
			push('schema_mismatch', 'warning',
				_('Schema mismatch: %s').format(st.schema.warnings.join(' ')),
				_('The daemon schema contains options or fields this app cannot map completely to LuCI controls or UCI sections.'),
				_('Update usteer-pro and luci-app-usteer-pro together. Options that could be rendered are still shown; unmapped values are displayed read-only or remain in UCI untouched.'));
		}
		if (st.schemaOk && st.schema && st.schema.options) {
			var supportedTypes = [ 'bool', 'int', 'uint', 'string', 'list', 'section' ];
			var odd = st.schema.options.filter(function(opt) {
				return (supportedTypes.indexOf(opt.kind) < 0 || opt.unknownType) && !opt._warnedUnknownType;
			}).map(function(opt) { return opt.name; });
			if (odd.length)
				push('schema_unknown_type', 'warning',
					_('Schema options with unsupported types are present: %s.').format(odd.join(', ')));
		}
		if (st.configMissing)
			push('config_method_missing', 'warning', methodMissingText('get_config', st.configErr));
		else if (!st.configOk && st.configErr)
			push('config_unavailable', 'warning', _('Unable to read daemon configuration: %s').format(st.configErr));
		if (!st.uci.loaded && st.uci.error)
			push('uci_load_failed', 'error', _('Unable to read /etc/config/usteer-pro: %s').format(st.uci.error),
				_('The UCI configuration file may be missing, unreadable or the ACL may not grant read access.'),
				_('Check that /etc/config/usteer-pro exists and that the LuCI ACL allows uci read access for the usteer-pro config, then refresh.'));
		[ [ 'local_info', st.localInfo ], [ 'remote_info', st.remoteInfo ], [ 'remote_hosts', st.remoteHosts ],
		  [ 'get_clients', st.clientsResp ], [ 'get_events', st.events ] ].forEach(function(pair) {
			var name = pair[0], obj = pair[1];
			if (obj.missing) {
				push(name + '_method_missing', 'warning', methodMissingText(name, obj.error || obj.err));
			} else if (obj.ok === false && (obj.error || obj.err)) {
				push(name + '_error', 'warning', _('The %s method failed: %s').format(name, errorText(obj.error || obj.err)));
			}
		});
		if (st.clientInfoMethodMissing)
			push('client_info_method_missing', 'warning',
				methodMissingText('get_client_info', st.clientInfoError),
				_('Client diagnostics are not available from the daemon, so the Clients detail drawer shows only summary data from get_clients.'),
				_('Update usteer-pro and luci-app-usteer-pro together so the get_client_info method is available. Monitoring of clients and per-MAC override configuration still work.'));
		if (st.schemaOk && st.configOk && st.uci.loaded) {
			var map = H.optionMap(st.schema);
			var unknownCfg = Object.keys(st.config || {}).filter(function(k) { return k !== 'schema_version' && !H.has(map, k); });
			if (unknownCfg.length)
				push('config_unknown_options', 'warning',
					_('get_config returned options that are not in the daemon schema: %s.').format(unknownCfg.join(', ')));
			var missingCfg = st.schema.options.filter(function(opt) {
				return !opt.sectionSpec && !H.has(st.config, opt.name);
			}).map(function(opt) { return opt.name; });
			if (missingCfg.length)
				push('config_missing_options', 'warning',
					_('get_config did not report values for schema options: %s. Schema defaults are shown for those options.').format(missingCfg.join(', ')));
		}
		if (st.schemaOk && st.configOk && st.uci.loaded) {
			var diffs = [];
			st.schema.options.forEach(function(opt) {
				var cur = H.normalizeOptionValue(opt, st.config[opt.name] !== undefined ? st.config[opt.name] : opt.default);
				var eff = H.normalizeOptionValue(opt, st.effective[opt.name]);
				if (!H.valuesEqual(cur, eff))
					diffs.push(opt.name);
			});
			if (diffs.length)
				push('config_not_active', 'info',
					_('Saved UCI configuration differs from the running daemon configuration for: %s.').format(diffs.slice(0, 12).join(', ') + (diffs.length > 12 ? ', …' : '')),
					_('Options were written to /etc/config/usteer-pro but the running daemon has not loaded them yet, or the file was changed outside this page.'),
					_('Use Save & Apply in Settings, or reload the usteer-pro service, then refresh. The values shown in this page follow the saved UCI file.'));
		}
		if (st.refreshError)
			push('refresh_error', 'error', _('Refreshing data failed: %s').format(st.refreshError));
		st.warnings = list;
	},

	_clientByMac: function(mac) {
		var list = this.state.clientList || [];
		for (var i = 0; i < list.length; i++)
			if (list[i].mac === mac)
				return list[i];
		return null;
	},

	_clientDisplayLabel: function(client) {
		if (!client)
			return '';
		return client.hostname ? client.hostname + ' (' + client.mac + ')' : client.mac;
	},

	_fetchClientInfo: function(mac, force) {
		var self = this;
		var st = this.state;
		mac = H.normalizeMac(mac) || String(mac || '');
		if (!mac)
			return Promise.resolve(null);
		if (st.clientInfoMethodMissing) {
			st.clientInfo[mac] = {
				loading: false,
				data: null,
				error: st.clientInfoError || _('get_client_info is unavailable'),
				mismatch: true,
				missing: true
			};
			st.infoWarnings[mac] = 'method_missing';
			return Promise.resolve(st.clientInfo[mac]);
		}
		var existing = st.clientInfo[mac];
		if (existing && existing.loading)
			return existing.promise || Promise.resolve(existing);
		if (existing && !force && (existing.data || existing.mismatch))
			return Promise.resolve(existing);
		st.clientInfo[mac] = {
			loading: true,
			data: existing && existing.data ? existing.data : null,
			error: null,
			mismatch: false
		};
		var p = Promise.resolve(callGetClientInfo(mac)).then(
			function(data) {
				st.clientInfo[mac] = { loading: false, data: data, error: null, mismatch: false };
				delete st.infoWarnings[mac];
			},
			function(err) {
				var miss = isMethodMissing(err);
				if (miss) {
					st.clientInfoMethodMissing = true;
					st.clientInfoError = errorText(err);
				}
				st.clientInfo[mac] = {
					loading: false,
					data: null,
					error: errorText(err),
					mismatch: true,
					missing: miss
				};
				st.infoWarnings[mac] = miss ? 'method_missing' : errorText(err);
				self._updateWarnings();
			}
		).then(function() {
			if (st.clientInfo[mac])
				st.clientInfo[mac].loading = false;
			return st.clientInfo[mac];
		});
		st.clientInfo[mac].promise = p;
		return p;
	},

	_ensureGlobalSid: function() {
		var st = this.state;
		if (st.uci.globalSid)
			return st.uci.globalSid;
		var sid = uci.add(H.CONFIG, 'settings');
		st.uci.globalSid = sid;
		st.uci.globalType = 'settings';
		return sid;
	},

	_writeGlobalOption: function(opt, value) {
		var sid = this._ensureGlobalSid();
		var uval = H.uciValueForOption(opt, value);
		if (uval === null || uval === undefined)
			uci.set(H.CONFIG, sid, opt.name, null);
		else
			uci.set(H.CONFIG, sid, opt.name, uval);
	},

	_commitAndApply: function(title, message, cleanup) {
		var self = this;
		var st = this.state;
		st.busy = true;
		return Promise.resolve().then(function() {
			return uci.save();
		}).then(function() {
			return uci.apply();
		}).then(function() {
			if (typeof cleanup === 'function')
				cleanup();
			return self._doRefresh(false, true);
		}).then(function() {
			st.busy = false;
			ui.addNotification(title, E('p', {}, message), 'info');
		}, function(err) {
			st.busy = false;
			ui.addNotification(_('Configuration error'), E('p', {}, errorText(err)), 'error');
			throw markHandled(err);
		});
	},

	_runAction: function(promise) {
		return Promise.resolve(promise).catch(function(err) {
			if (!err || !err._usteerHandled)
				ui.addNotification(_('Action failed'), E('p', {}, errorText(err)), 'error');
		});
	},

	_showConfirm: function(opts) {
		var body = [
			E('div', { 'class': 'usteer-modal-body' }, opts.content),
			E('div', { 'class': 'right' }, [
				E('button', {
					'type': 'button',
					'class': 'btn',
					'click': function() {
						ui.hideModal();
						if (typeof opts.onCancel === 'function')
							opts.onCancel();
					}
				}, opts.cancelLabel || _('Cancel')),
				opts.confirmLabel ? E('button', {
					'type': 'button',
					'class': 'btn important ' + (opts.danger ? 'cbi-button-negative' : 'cbi-button-action'),
					'click': function() {
						ui.hideModal();
						if (typeof opts.onConfirm === 'function') {
							var p = opts.onConfirm();
							if (p && typeof p.catch === 'function')
								p.catch(function() {});
						}
					}
				}, opts.confirmLabel) : null
			])
		];
		ui.showModal(opts.title, body);
	},

	_showInfoModal: function(title, content) {
		ui.showModal(title, [
			E('div', { 'class': 'usteer-modal-body' }, content),
			E('div', { 'class': 'right' }, [
				E('button', { 'type': 'button', 'class': 'btn cbi-button-action important', 'click': ui.hideModal }, _('Close'))
			])
		]);
	},

	_defaultOverrideValues: function() {
		return { mode: 'auto', preferred_method: 'any', forbidden_method: 'none', aggressiveness: 'inherit' };
	},

	_normalizeOverrideForUi: function(raw) {
		var out = this._defaultOverrideValues();
		if (!raw || typeof raw !== 'object')
			return out;
		var mode = firstString(raw.mode, 'auto');
		out.mode = MODE_VALUES.indexOf(mode) >= 0 ? mode : 'auto';
		var pref = firstString(raw.preferred_method, 'any');
		out.preferred_method = PREFERRED_VALUES.indexOf(pref) >= 0 ? pref : 'any';
		var forb = firstString(raw.forbidden_method, 'none');
		out.forbidden_method = FORBIDDEN_VALUES.indexOf(forb) >= 0 ? forb : 'none';
		var ag = raw.aggressiveness;
		if (ag !== undefined && ag !== null && ag !== '' && String(ag) !== 'inherit' && String(ag) !== '-1') {
			var n = Number(ag);
			if (Number.isInteger(n) && n >= 0 && n <= 4)
				out.aggressiveness = String(n);
		}
		return out;
	},

	_getMacOverrideSections: function(mac) {
		var st = this.state;
		var target = H.normalizeMac(mac) || mac;
		return (st.uci.sections || []).filter(function(sec) {
			return sec && sec['.type'] === 'mac_override' && H.normalizeMac(sec.mac) === target;
		});
	},

	_getEffectiveOverride: function(mac) {
		var st = this.state;
		var sections = this._getMacOverrideSections(mac);
		if (sections.length)
			return { values: this._normalizeOverrideForUi(sections[0]), source: 'uci', section: sections[0], count: sections.length };
		var cfgOverrides = (st.effective && Array.isArray(st.effective.mac_overrides)) ? st.effective.mac_overrides : [];
		for (var i = 0; i < cfgOverrides.length; i++) {
			if (H.normalizeMac(cfgOverrides[i] && cfgOverrides[i].mac) === mac)
				return { values: this._normalizeOverrideForUi(cfgOverrides[i]), source: 'config', section: null, count: 0 };
		}
		var info = st.clientInfo[mac] && st.clientInfo[mac].data;
		var infoOverride = isObject(info) ? (isObject(info.override) ? info.override : (isObject(info.mac_override) ? info.mac_override : null)) : null;
		if (!infoOverride) {
			var base = this._clientByMac(mac);
			if (base && base.overrideRaw)
				infoOverride = base.overrideRaw;
		}
		if (infoOverride && Object.keys(infoOverride).length)
			return { values: this._normalizeOverrideForUi(infoOverride), source: 'info', section: null, count: 0 };
		return { values: this._defaultOverrideValues(), source: 'default', section: null, count: 0 };
	},

	_ensureOverrideDraft: function(mac) {
		var st = this.state;
		if (!st.overrideDrafts[mac]) {
			var eff = this._getEffectiveOverride(mac);
			st.overrideDrafts[mac] = eff.values;
		}
		return st.overrideDrafts[mac];
	},

	_resetOverrideDraft: function(mac) {
		var st = this.state;
		delete st.overrideDrafts[mac];
		delete st.overrideDraftErrors[mac];
		this._ensureOverrideDraft(mac);
		this._renderCurrent();
	},

	_overrideValidationError: function(draft) {
		if (MODE_VALUES.indexOf(draft.mode) < 0)
			return _('Mode must be auto, never or sticky.');
		if (PREFERRED_VALUES.indexOf(draft.preferred_method) < 0)
			return _('Preferred method is invalid.');
		if (FORBIDDEN_VALUES.indexOf(draft.forbidden_method) < 0)
			return _('Forbidden method is invalid.');
		if (draft.aggressiveness !== 'inherit' && draft.aggressiveness !== '' &&
		    (!Number.isInteger(Number(draft.aggressiveness)) || Number(draft.aggressiveness) < 0 || Number(draft.aggressiveness) > 4))
			return _('Aggressiveness must be 0 to 4 or inherit.');
		return null;
	},

	_setOverrideDraftField: function(mac, field, value) {
		var st = this.state;
		this._ensureOverrideDraft(mac);
		st.overrideDrafts[mac][field] = value;
		var err = this._overrideValidationError(st.overrideDrafts[mac]);
		if (err)
			st.overrideDraftErrors[mac] = err;
		else
			delete st.overrideDraftErrors[mac];
		var el = this.contentEl ? this.contentEl.querySelector('[data-override-error="' + safeDomId(mac) + '"]') : null;
		if (el) {
			el.textContent = err || '';
			el.style.display = err ? '' : 'none';
		}
	},

	_saveOverride: function(mac) {
		var st = this.state;
		var draft = this._ensureOverrideDraft(mac);
		var err = this._overrideValidationError(draft);
		if (err) {
			st.overrideDraftErrors[mac] = err;
			this._renderCurrent();
			ui.addNotification(_('Override not saved'), E('p', {}, err), 'error');
			return Promise.reject(markHandled(new Error(err)));
		}
		var sections = this._getMacOverrideSections(mac);
		var sid = sections.length ? sections[0]['.name'] : uci.add(H.CONFIG, 'mac_override');
		uci.set(H.CONFIG, sid, 'mac', mac);
		uci.set(H.CONFIG, sid, 'mode', draft.mode);
		uci.set(H.CONFIG, sid, 'preferred_method', draft.preferred_method);
		uci.set(H.CONFIG, sid, 'forbidden_method', draft.forbidden_method);
		if (draft.aggressiveness === 'inherit' || draft.aggressiveness === '')
			uci.set(H.CONFIG, sid, 'aggressiveness', null);
		else
			uci.set(H.CONFIG, sid, 'aggressiveness', String(draft.aggressiveness));
		var self = this;
		return this._commitAndApply(
			_('Override saved'),
			_('mac_override for %s was written to /etc/config/usteer-pro and applied.').format(mac),
			function() {
				delete st.overrideDrafts[mac];
				delete st.overrideDraftErrors[mac];
				self._ensureOverrideDraft(mac);
			}
		);
	},

	_openRemoveOverrideConfirm: function(mac) {
		var self = this;
		var st = this.state;
		var sections = this._getMacOverrideSections(mac);
		if (!sections.length) {
			ui.addNotification(_('No stored override'), E('p', {}, _('There is no UCI mac_override section for this client to remove.')), 'warning');
			return;
		}
		var content = [
			E('p', {}, _('Remove the stored UCI override for %s?').format(mac)),
			E('p', { 'class': 'usteer-muted' }, _('Removes %s mac_override section(s) from /etc/config/usteer-pro and applies the change. The client returns to the daemon defaults or the next matching configuration.').format(String(sections.length)))
		];
		if (this._isMonitorOnly())
			content.push(E('div', { 'class': 'usteer-alert warn' }, _('Monitor-only mode is active; steering remains disabled after this removal.')));
		this._showConfirm({
			title: _('Remove override?'),
			content: content,
			confirmLabel: _('Remove override'),
			danger: true,
			onConfirm: function() {
				sections.forEach(function(sec) {
					uci.remove(H.CONFIG, sec['.name']);
				});
				return self._commitAndApply(
					_('Override removed'),
					_('Removed the stored mac_override for %s from /etc/config/usteer-pro and applied the change.').format(mac),
					function() {
						delete st.overrideDrafts[mac];
						delete st.overrideDraftErrors[mac];
						self._ensureOverrideDraft(mac);
					}
				);
			}
		});
	},

	_suggestions: function() {
		var st = this.state;
		var out = [];
		(st.radioGroups || []).forEach(function(group) {
			var role = group.hintRole;
			if (!role || KNOWN_ROLES.indexOf(role) < 0 || role === 'normal')
				return;
			if (!String(group.radio || '').trim())
				return;
			var id = [ group.source, group.apKey, group.radio, role ].join('|');
			if (st.rejectedHints[id])
				return;
			out.push({
				id: id,
				groupKey: group.key,
				source: group.source,
				apKey: group.apKey,
				apAddr: group.apAddr,
				apLabel: group.apLabel,
				radio: group.radio,
				role: role,
				reason: group.hintReason,
				group: group
			});
		});
		return out;
	},

	_rejectHint: function(id) {
		this.state.rejectedHints[id] = true;
		this._renderCurrent();
	},

	_suggestClassName: function(group, role) {
		var st = this.state;
		var base = 'ap_' + sanitizeClassName(group.radio || group.apLabel || 'radio');
		var existing = {};
		H.uciSectionsOfType(st.uci.sections, 'ap_class').forEach(function(sec) {
			existing[String(sec.name || '').toLowerCase()] = true;
		});
		var name = base;
		var n = 2;
		while (existing[name.toLowerCase()]) {
			name = base + '_' + n;
			n++;
		}
		return name;
	},

	_roleTargetForSuggestion: function(suggestion) {
		var st = this.state;
		var candidate = suggestion.group && suggestion.group.apClass ? suggestion.group.apClass : '';
		var existing = candidate ? H.findSectionBy(st.uci.sections, 'ap_class', 'name', candidate) : null;
		if (existing) {
			return {
				className: firstString(existing.name, candidate),
				existing: existing,
				newClass: false,
				role: suggestion.role
			};
		}
		var name = 'suggested_' + sanitizeClassName(suggestion.role) + '_' + sanitizeClassName(suggestion.radio || suggestion.apLabel || 'radio');
		var n = 2;
		while (H.findSectionBy(st.uci.sections, 'ap_class', 'name', name)) {
			name = 'suggested_' + sanitizeClassName(suggestion.role) + '_' + sanitizeClassName(suggestion.radio || suggestion.apLabel || 'radio') + '_' + n;
			n++;
		}
		return { className: name, existing: null, newClass: true, role: suggestion.role };
	},

	_sharedClassCount: function(className) {
		var target = String(className || '').toLowerCase();
		return H.uciSectionsOfType(this.state.uci.sections, 'ap_class_radio').filter(function(sec) {
			return String(sec.ap_class || '').toLowerCase() === target;
		}).length;
	},

	_confirmRoleWrite: function(group, target, opts) {
		var self = this;
		var flags = classFlagsForRole(target.role);
		var shared = target.existing ? this._sharedClassCount(target.className) : 0;
		var content = [];
		if (opts.isGuess) {
			content.push(E('div', { 'class': 'usteer-alert warn', 'role': 'note' },
				E('strong', {}, _('This role was suggested as a guess by detection and has not been applied automatically.'))));
		}
		if (opts.note)
			content.push(E('p', {}, opts.note));
		content.push(E('dl', { 'class': 'usteer-kv' }, [
			E('dt', {}, _('AP')), E('dd', {}, group.apLabel || _('Unknown AP')),
			E('dt', {}, _('Radio')), E('dd', {}, group.radio || _('Unknown radio')),
			E('dt', {}, _('Role')), E('dd', {}, badge(roleLabel(target.role), target.role === 'normal' ? 'muted' : 'warn')),
			E('dt', {}, _('AP class')), E('dd', {}, target.className + ' ' + (target.newClass ? _('(new class)') : _('(existing class)'))),
			opts.reason ? E('dt', {}, _('Suggested because')) : null,
			opts.reason ? E('dd', {}, opts.reason) : null
		]));
		if (target.existing) {
			content.push(E('p', {}, _('Class %s already exists. Its role, protected and fallback_only fields will be updated; other class fields stay unchanged.').format(target.className)));
			if (shared > 1)
				content.push(E('div', { 'class': 'usteer-alert warn' }, _('This class is currently mapped to %s radios. Changing its role affects every radio assigned to it.').format(String(shared))));
		} else {
			content.push(E('p', {}, _('A new ap_class section and an ap_class_radio mapping will be written explicitly to /etc/config/usteer-pro.')));
		}
		content.push(E('p', { 'class': 'usteer-muted' },
			_('UCI writes: ap_class name=%s role=%s protected=%s fallback_only=%s; ap_class_radio radio=%s ap_class=%s.')
				.format(target.className, target.role, flags.protected, flags.fallback_only, group.radio, target.className)));
		this._showConfirm({
			title: opts.title || _('Apply role change?'),
			content: content,
			confirmLabel: opts.confirmLabel || _('Apply role'),
			onConfirm: function() {
				return self._applyRoleTarget(group, target);
			}
		});
	},

	_applyRoleTarget: function(group, target) {
		var st = this.state;
		if (!String(group.radio || '').trim()) {
			ui.addNotification(_('Cannot assign AP class'), E('p', {}, _('This radio group has no interface name, so an ap_class_radio mapping cannot be written. Refresh and retry when local_info or remote_info reports the radio interface.')), 'error');
			return Promise.reject(markHandled(new Error('missing radio interface')));
		}
		var flags = classFlagsForRole(target.role);
		var classSections = H.uciSectionsOfType(st.uci.sections, 'ap_class');
		var existing = target.existing || H.findSectionBy(st.uci.sections, 'ap_class', 'name', target.className);
		var wrote = false;
		var csid;
		if (existing) {
			csid = existing['.name'];
			if (firstString(existing.role) !== target.role ||
			    String(existing.protected === undefined ? '' : existing.protected) !== flags.protected ||
			    String(existing.fallback_only === undefined ? '' : existing.fallback_only) !== flags.fallback_only) {
				uci.set(H.CONFIG, csid, 'role', target.role);
				uci.set(H.CONFIG, csid, 'protected', flags.protected);
				uci.set(H.CONFIG, csid, 'fallback_only', flags.fallback_only);
				wrote = true;
			}
		} else {
			csid = uci.add(H.CONFIG, 'ap_class');
			uci.set(H.CONFIG, csid, 'name', target.className);
			uci.set(H.CONFIG, csid, 'role', target.role);
			uci.set(H.CONFIG, csid, 'protected', flags.protected);
			uci.set(H.CONFIG, csid, 'fallback_only', flags.fallback_only);
			wrote = true;
		}
		var mapping = H.findSectionBy(st.uci.sections, 'ap_class_radio', 'radio', group.radio);
		if (mapping) {
			if (firstString(mapping.ap_class) !== target.className) {
				uci.set(H.CONFIG, mapping['.name'], 'ap_class', target.className);
				wrote = true;
			}
		} else {
			var msid = uci.add(H.CONFIG, 'ap_class_radio');
			uci.set(H.CONFIG, msid, 'radio', group.radio);
			uci.set(H.CONFIG, msid, 'ap_class', target.className);
			wrote = true;
		}
		if (!wrote) {
			ui.addNotification(_('No changes'), E('p', {}, _('The radio already uses this class assignment and role.')), 'info');
			return Promise.resolve();
		}
		return this._commitAndApply(
			_('Role applied'),
			_('Wrote ap_class and ap_class_radio for %s on radio %s to /etc/config/usteer-pro and applied the change.').format(group.apLabel || _('AP'), group.radio),
			function() {
				delete st.networkEdits[group.key];
			}
		);
	},

	_applySuggestion: function(suggestion) {
		var target = this._roleTargetForSuggestion(suggestion);
		var reason = suggestion.reason || _('No reason was supplied by the daemon; this is only a hint from detected radio data.');
		this._confirmRoleWrite(suggestion.group, target, {
			title: _('Apply role guess?'),
			isGuess: true,
			reason: reason,
			confirmLabel: _('Apply guessed role')
		});
	},

	_networkEditFor: function(group) {
		var st = this.state;
		if (!st.networkEdits[group.key]) {
			var classes = H.uciSectionsOfType(st.uci.sections, 'ap_class');
			var mapping = H.findSectionBy(st.uci.sections, 'ap_class_radio', 'radio', group.radio);
			var mappedName = mapping ? firstString(mapping.ap_class) : '';
			var mappedClass = mappedName ? H.findSectionBy(classes, 'ap_class', 'name', mappedName) : null;
			var effectiveClass = group.apClass ? H.findSectionBy(classes, 'ap_class', 'name', group.apClass) : null;
			var chosen = mappedClass ? firstString(mappedClass.name, mappedName) : (effectiveClass ? firstString(effectiveClass.name, group.apClass) : '__new__');
			var role = mappedClass ? firstString(mappedClass.role, 'normal') : (effectiveClass ? firstString(effectiveClass.role, 'normal') : (KNOWN_ROLES.indexOf(group.role) >= 0 ? group.role : 'normal'));
			if (KNOWN_ROLES.indexOf(role) < 0)
				role = 'normal';
			st.networkEdits[group.key] = {
				classChoice: chosen,
				newClassName: chosen === '__new__' ? this._suggestClassName(group, role) : '',
				role: role,
				error: null
			};
		}
		return st.networkEdits[group.key];
	},

	_networkEditSetField: function(groupKey, field, value, panel) {
		var edit = this.state.networkEdits[groupKey];
		if (!edit)
			return;
		edit[field] = value;
		edit.error = null;
		if (field === 'classChoice' && panel) {
			var newRow = panel.querySelector('.usteer-new-class-row');
			if (newRow)
				newRow.style.display = value === '__new__' ? '' : 'none';
		}
	},

	_networkEditReset: function(groupKey) {
		delete this.state.networkEdits[groupKey];
		this._renderCurrent();
	},

	_saveNetworkClassEdit: function(groupKey) {
		var st = this.state;
		var group = null;
		for (var i = 0; i < (st.radioGroups || []).length; i++)
			if (st.radioGroups[i].key === groupKey) {
				group = st.radioGroups[i];
				break;
			}
		if (!group)
			return Promise.resolve();
		var edit = this._networkEditFor(group);
		var role = String(edit.role || '');
		if (KNOWN_ROLES.indexOf(role) < 0) {
			edit.error = _('Select a valid role.');
			this._renderCurrent();
			return Promise.resolve();
		}
		if (!String(group.radio || '').trim()) {
			edit.error = _('This radio group has no interface name. Refresh when the daemon reports the radio interface before writing a class mapping.');
			this._renderCurrent();
			return Promise.resolve();
		}
		var target;
		if (edit.classChoice === '__new__') {
			var name = String(edit.newClassName || '').trim();
			if (!/^[A-Za-z0-9_.-]+$/.test(name)) {
				edit.error = _('Enter a class name using letters, digits, dot, underscore or hyphen.');
				this._renderCurrent();
				return Promise.resolve();
			}
			if (H.findSectionBy(st.uci.sections, 'ap_class', 'name', name)) {
				edit.error = _('An AP class with that name already exists.');
				this._renderCurrent();
				return Promise.resolve();
			}
			target = { className: name, existing: null, newClass: true, role: role };
		} else {
			var existing = H.findSectionBy(st.uci.sections, 'ap_class', 'name', edit.classChoice);
			if (!existing) {
				edit.error = _('The selected AP class no longer exists. Refresh and choose again.');
				this._renderCurrent();
				return Promise.resolve();
			}
			target = { className: firstString(existing.name, edit.classChoice), existing: existing, newClass: false, role: role };
		}
		if (role !== 'normal') {
			var note = _('Manual class/role edit for this radio. Confirming writes explicit ap_class and ap_class_radio UCI values.');
			if (target.existing && firstString(target.existing.role, 'normal') !== role)
				note += ' ' + _('The class is shared: its role and flags change for every radio mapped to it.');
			this._confirmRoleWrite(group, target, {
				title: _('Confirm non-normal role?'),
				isGuess: false,
				note: note,
				confirmLabel: _('Apply role')
			});
			return Promise.resolve();
		}
		return this._applyRoleTarget(group, target);
	},

	_openRemoveRadioMappingConfirm: function(group) {
		var self = this;
		var st = this.state;
		var mapping = H.findSectionBy(st.uci.sections, 'ap_class_radio', 'radio', group.radio);
		if (!mapping) {
			ui.addNotification(_('No stored mapping'), E('p', {}, _('This radio has no explicit ap_class_radio section to remove.')), 'warning');
			return;
		}
		this._showConfirm({
			title: _('Return radio to automatic?'),
			content: [
				E('p', {}, _('Remove the explicit ap_class_radio mapping for radio %s on %s?').format(group.radio, group.apLabel || _('AP'))),
				E('p', { 'class': 'usteer-muted' }, _('Only the radio-to-class mapping is removed. The referenced ap_class definition and all other radios are left unchanged. Automatic role detection resumes for this radio.'))
			],
			confirmLabel: _('Remove mapping'),
			danger: true,
			onConfirm: function() {
				uci.remove(H.CONFIG, mapping['.name']);
				return self._commitAndApply(
					_('Radio mapping removed'),
					_('Removed ap_class_radio for radio %s and applied the change.').format(group.radio),
					function() {
						delete st.networkEdits[group.key];
					}
				);
			}
		});
	},

	_reloadEvents: function() {
		var self = this;
		var st = this.state;
		var f = st.events.filters;
		var applied = {
			client: String(f.client || '').trim(),
			action: String(f.action || '').trim(),
			severity: f.severity || '',
			limit: Number(f.limit) || 25
		};
		if (applied.limit < 1)
			applied.limit = 1;
		if (applied.limit > 100)
			applied.limit = 100;
		st.events.applied = applied;
		st.events.loading = true;
		this._renderCurrent();
		return settle(this._callEvents(applied)).then(function(res) {
			self._applyEventsResult(res);
			self._updateWarnings();
			self._renderCurrent();
		});
	},

	_clearEventsFilters: function() {
		var st = this.state;
		var def = { client: '', action: '', severity: '', limit: 25 };
		st.events.filters = H.clone(def);
		st.events.applied = H.clone(def);
		return this._reloadEvents();
	},

	_formatOptionValue: function(opt, value) {
		if (!opt)
			return formatValue(value);
		if (opt.kind === 'bool')
			return value ? _('Enabled') : _('Disabled');
		if (opt.kind === 'list') {
			var arr = Array.isArray(value) ? value : [];
			return arr.length ? arr.join(', ') : _('None');
		}
		if (opt.kind === 'string') {
			if (value === '' || value === null || value === undefined)
				return _('(empty)');
			return String(value);
		}
		if (opt.kind === 'int' || opt.kind === 'uint') {
			if (value === null || value === undefined || value === '')
				return _('(not set)');
			return String(value) + (opt.unit ? ' ' + opt.unit : '');
		}
		if (opt.kind === 'section')
			return _('%s section(s)').format(String(Array.isArray(value) ? value.length : 0));
		return formatValue(value);
	},

	_applyProfile: function(profile, changes) {
		var self = this;
		var st = this.state;
		if (!changes || !changes.length)
			return Promise.resolve();
		try {
			changes.forEach(function(ch) {
				self._writeGlobalOption(ch.opt, ch.next);
			});
		} catch (err) {
			ui.addNotification(_('Configuration error'), E('p', {}, errorText(err)), 'error');
			return Promise.reject(markHandled(err));
		}
		var titleText = firstString(profile.title, H.profileTitle(st.schema, profile.name));
		return this._commitAndApply(
			_('Profile applied'),
			_('Profile "%s" was written to /etc/config/usteer-pro and applied.').format(titleText),
			function() {
				st.settings.rawDrafts = {};
				st.settings.validation = {};
				st.localPatch = {};
			}
		);
	},

	_resetTargets: function() {
		var st = this.state;
		if (!st.schemaOk || !st.schema)
			return [];
		var out = [];
		(st.schema.options || []).forEach(function(opt) {
			if (opt.kind === 'section' || H.sectionSpecByOption(st.schema, opt.name))
				return;
			var group = opt.group || 'general';
			if (RESET_PRESERVE_GROUPS.indexOf(group) >= 0)
				return;
			var cur = H.normalizeOptionValue(opt, st.effective[opt.name]);
			var def = H.normalizeOptionValue(opt, opt.default);
			if (!H.valuesEqual(cur, def))
				out.push({ opt: opt, current: cur, next: def });
		});
		return out;
	},

	_openResetConfirm: function() {
		var self = this;
		var st = this.state;
		if (!st.schemaOk || !st.schema) {
			ui.addNotification(_('Schema unavailable'), E('p', {}, _('Resetting defaults requires the daemon get_schema method.')), 'error');
			return;
		}
		var changes = this._resetTargets();
		if (!changes.length) {
			this._showInfoModal(_('Already at automatic defaults'), [
				E('p', {}, _('No resettable steering options differ from their schema defaults.'))
			]);
			return;
		}
		var content = [
			E('p', {}, _('Reset %s steering option(s) to their automatic schema defaults?').format(String(changes.length))),
			E('div', { 'class': 'usteer-alert warn' }, _('This writes explicit default values (or removes options whose default is empty) in /etc/config/usteer-pro and applies them.')),
			E('ul', {}, changes.map(function(ch) {
				return E('li', {}, [
					E('code', {}, ch.opt.name),
					': ',
					self._formatOptionValue(ch.opt, ch.current) + ' → ' + self._formatOptionValue(ch.opt, ch.next)
				]);
			})),
			E('p', { 'class': 'usteer-muted' },
				_('Preserved by this reset: general/network/interface/SSID/hostname settings, syslog/logging and event-log settings, monitor-only safety, per-client overrides and aggressiveness lists, and all AP class/radio section assignments. Only the options listed above are changed.')),
			E('p', { 'class': 'usteer-muted' }, _('No hidden runtime overlay is used; these explicit values replace previous manual edits for the listed options.'))
		];
		if (Object.keys(st.settings.rawDrafts || {}).length)
			content.push(E('div', { 'class': 'usteer-alert warn' }, _('Unsaved Settings edits will be cleared when resetting.')));
		this._showConfirm({
			title: _('Reset to automatic defaults?'),
			content: content,
			confirmLabel: _('Reset to defaults'),
			danger: true,
			onConfirm: function() {
				return self._applyResetDefaults(changes);
			}
		});
	},

	_applyResetDefaults: function(changes) {
		var self = this;
		var st = this.state;
		try {
			changes.forEach(function(ch) {
				var def = H.normalizeOptionValue(ch.opt, ch.opt.default);
				self._writeGlobalOption(ch.opt, def);
			});
		} catch (err) {
			ui.addNotification(_('Configuration error'), E('p', {}, errorText(err)), 'error');
			return Promise.reject(markHandled(err));
		}
		return this._commitAndApply(
			_('Automatic defaults restored'),
			_('Reset %s steering option(s) to schema defaults and applied the change. Preserved network, SSID, syslog/logging, safety and override settings.').format(String(changes.length)),
			function() {
				st.settings.rawDrafts = {};
				st.settings.validation = {};
				st.localPatch = {};
			}
		);
	},

	_rawDraftFor: function(opt) {
		var st = this.state;
		if (H.has(st.settings.rawDrafts, opt.name))
			return st.settings.rawDrafts[opt.name];
		var val = st.effective ? st.effective[opt.name] : opt.default;
		if (opt.kind === 'bool')
			return !!val;
		if (opt.kind === 'list') {
			var arr = Array.isArray(val) ? val : H.listOptionItems(opt, val);
			return arr.join('\n');
		}
		if (val === null || val === undefined)
			return '';
		return String(val);
	},

	_parseRawDraft: function(opt, raw) {
		if (opt.kind === 'bool')
			return { value: !!raw, error: null };
		if (opt.kind === 'int' || opt.kind === 'uint') {
			var s = String(raw === null || raw === undefined ? '' : raw).trim();
			if (s === '')
				return { value: null, error: _('Enter a whole number.') };
			return { value: Number(s), error: null };
		}
		if (opt.kind === 'string')
			return { value: String(raw === null || raw === undefined ? '' : raw), error: null };
		if (opt.kind === 'list') {
			var lines = Array.isArray(raw) ? raw : String(raw || '').split(/\r?\n/);
			var arr = [];
			lines.forEach(function(line) {
				var s = String(line).trim();
				if (s !== '')
					arr.push(s);
			});
			return { value: arr, error: null };
		}
		return { value: raw, error: null };
	},

	_settingValueForDisplay: function(opt) {
		var st = this.state;
		if (H.has(st.settings.rawDrafts, opt.name)) {
			var p = this._parseRawDraft(opt, st.settings.rawDrafts[opt.name]);
			if (p.error)
				return st.settings.rawDrafts[opt.name];
			if (opt.kind === 'int' || opt.kind === 'uint') {
				var n = Number(p.value);
				if (!Number.isFinite(n))
					return st.settings.rawDrafts[opt.name];
				return n;
			}
			return p.value;
		}
		return st.effective[opt.name];
	},

	_updateOptionRowUi: function(opt) {
		if (!this.contentEl)
			return;
		var st = this.state;
		var id = safeDomId(opt.name);
		var err = st.settings.validation[opt.name] || '';
		var errEl = this.contentEl.querySelector('[data-opt-error="' + id + '"]');
		if (errEl) {
			errEl.textContent = err;
			errEl.style.display = err ? '' : 'none';
		}
		var changed = false;
		try {
			changed = !H.defaultEquals(st.schema, opt, this._settingValueForDisplay(opt));
		} catch (e) {
			changed = true;
		}
		var chEl = this.contentEl.querySelector('[data-opt-changed="' + id + '"]');
		if (chEl) {
			chEl.textContent = _('Changed');
			chEl.style.display = changed ? '' : 'none';
		}
		var resetEl = this.contentEl.querySelector('[data-opt-reset="' + id + '"]');
		if (resetEl)
			resetEl.style.display = changed ? '' : 'none';
	},

	_setSettingDraft: function(opt, rawValue) {
		var st = this.state;
		st.settings.rawDrafts[opt.name] = rawValue;
		var parsed = this._parseRawDraft(opt, rawValue);
		var err = parsed.error || H.validateOption(opt, parsed.value);
		if (err)
			st.settings.validation[opt.name] = err;
		else
			delete st.settings.validation[opt.name];
		this._updateOptionRowUi(opt);
	},

	handleSave: function(ev, silent) {
		var self = this;
		var st = this.state;
		if (!st.schemaOk || !st.schema) {
			ui.addNotification(_('Cannot save settings'), E('p', {}, _('The daemon schema is unavailable, so values cannot be validated.')), 'error');
			return Promise.reject(markHandled(new Error('schema unavailable')));
		}
		if (!st.uci.loaded) {
			ui.addNotification(_('Cannot save settings'), E('p', {}, _('The UCI configuration /etc/config/usteer-pro could not be read.')), 'error');
			return Promise.reject(markHandled(new Error('uci unavailable')));
		}
		var map = H.optionMap(st.schema);
		var validation = {};
		var parsedValues = {};
		Object.keys(st.settings.rawDrafts || {}).forEach(function(name) {
			var opt = map[name];
			if (!opt || opt.kind === 'section')
				return;
			var parsed = self._parseRawDraft(opt, st.settings.rawDrafts[name]);
			var err = parsed.error || H.validateOption(opt, parsed.value);
			if (err)
				validation[name] = err;
			else
				parsedValues[name] = parsed.value;
		});
		if (Object.keys(validation).length) {
			st.settings.validation = validation;
			st.settings.advancedOpen = true;
			this._renderCurrent();
			var content = [
				E('p', {}, _('Fix the validation errors below before saving:')),
				E('ul', {}, Object.keys(validation).map(function(name) {
					return E('li', {}, [ E('code', {}, name), ': ' + validation[name] ]);
				}))
			];
			this._showInfoModal(_('Cannot save settings'), content);
			return Promise.reject(markHandled(new Error('validation failed')));
		}
		var changed = [];
		Object.keys(parsedValues).forEach(function(name) {
			var opt = map[name];
			var cur = H.normalizeOptionValue(opt, st.effective[name]);
			var next = H.normalizeOptionValue(opt, parsedValues[name]);
			if (!H.valuesEqual(cur, next))
				changed.push({ opt: opt, next: next });
		});
		if (!changed.length) {
			st.settings.rawDrafts = {};
			st.settings.validation = {};
			this._renderCurrent();
			ui.addNotification(_('No changes to save'), E('p', {}, _('The edited options already match the saved configuration.')), 'info');
			return Promise.resolve(false);
		}
		try {
			changed.forEach(function(ch) {
				self._writeGlobalOption(ch.opt, ch.next);
			});
		} catch (err) {
			ui.addNotification(_('Configuration error'), E('p', {}, errorText(err)), 'error');
			return Promise.reject(markHandled(err));
		}
		st.busy = true;
		return Promise.resolve().then(function() {
			return uci.save();
		}).then(function() {
			st.settings.rawDrafts = {};
			st.settings.validation = {};
			st.localPatch = {};
			return self._doRefresh(false, true);
		}).then(function() {
			st.busy = false;
			if (!silent)
				ui.addNotification(_('Settings saved'), E('p', {},
					_('Wrote %s option(s) explicitly to /etc/config/usteer-pro. Use Save & Apply to activate the daemon configuration.').format(String(changed.length))), 'info');
			return true;
		}, function(err) {
			st.busy = false;
			ui.addNotification(_('Configuration error'), E('p', {}, errorText(err)), 'error');
			throw markHandled(err);
		});
	},

	handleSaveApply: function(ev, mode) {
		return this.handleSave(ev, true).then(function() {
			/* Delegate to LuCI's standard apply flow (rollback timer, confirmation UI). */
			ui.changes.apply(mode === '0');
			return true;
		});
	},

	handleReset: function(ev) {
		var st = this.state;
		st.settings.rawDrafts = {};
		st.settings.validation = {};
		this._renderCurrent();
		return Promise.resolve();
	},

	_tabLink: function(tab, label, opts) {
		var self = this;
		return E('a', Object.assign({
			'href': this._urlFor(tab, null),
			'click': function(ev) {
				ev.preventDefault();
				self._switchTab(tab);
			}
		}, opts || {}), label);
	},

	_countOrDash: function(value) {
		return value === null || value === undefined ? '—' : String(value);
	},

	_renderOverview: function() {
		var self = this;
		var st = this.state;
		var status = (st.statusOk && isObject(st.status)) ? st.status : {};
		var counts = isObject(status.counts) ? status.counts : {};
		var uniqueAps = {};
		(st.localEntries || []).concat(st.remoteEntries || []).forEach(function(e) { uniqueAps[e.apKey] = true; });
		var derivedNodes = Object.keys(uniqueAps).length;
		var derivedRadios = (st.radioGroups || []).length;
		var derivedClients = (st.clientList || []).length;
		var derivedConnected = (st.clientList || []).filter(function(c) { return c.connected; }).length;
		var nodes = firstNumber(counts.nodes);
		if (nodes === null && st.localEntries.length + st.remoteEntries.length)
			nodes = derivedNodes;
		var radios = firstNumber(counts.radios);
		if (radios === null && derivedRadios)
			radios = derivedRadios;
		var peers = firstNumber(counts.peers);
		if (peers === null && ((st.peers && st.peers.length) || (st.remoteEntries && st.remoteEntries.length)))
			peers = st.peers.length || st.remoteEntries.length;
		var clients = firstNumber(counts.clients);
		if (clients === null && st.clientsResp.ok)
			clients = derivedClients;
		var connClients = firstNumber(counts.connected_clients);
		if (connClients === null && st.clientsResp.ok)
			connClients = derivedConnected;
		var profileName = this._currentProfileName();
		var profileText = profileName ?
			(profileName === 'custom' ? _('Custom settings') : H.profileTitle(st.schema, profileName)) : _('Unknown');
		var profileDaemon = firstString(status.profile);
		var profileCard = E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Current profile')),
			E('p', {}, badge(profileName === 'custom' ? _('Custom settings') : profileText, profileName === 'custom' ? 'warn' : 'info')),
			profileDaemon && profileName !== 'custom' && profileDaemon !== profileName ?
				E('p', { 'class': 'usteer-muted' }, _('Daemon reports profile: %s').format(profileDaemon === 'custom' ? _('Custom settings') : profileDaemon)) : null,
			E('p', {}, profileName === 'custom' ?
				_('Current effective UCI/configuration differs from the daemon profiles. Manual edits are shown as Custom settings.') :
				_('Current configuration matches the selected profile. Manual edits later will show as Custom settings.')),
			E('div', {}, [
				this._tabLink('settings', _('Open Settings'), { 'class': 'btn cbi-button' }),
				' ',
				this._tabLink('network', _('Review network'), { 'class': 'btn cbi-button' })
			])
		]);
		var healthContent = [];
		if (st.statusOk) {
			healthContent.push(E('dl', { 'class': 'usteer-kv' }, [
				E('dt', {}, _('Daemon')), E('dd', {}, badge(_('Online'), 'good')),
				E('dt', {}, _('Version')), E('dd', {}, firstString(status.version, _('Not reported'))),
				E('dt', {}, _('Uptime')), E('dd', {}, status.uptime_ms !== undefined ? formatUptime(status.uptime_ms) : _('Not reported')),
				E('dt', {}, _('Monitor-only')), E('dd', {}, status.monitor_only ? badge(_('Enabled — steering disabled'), 'warn') : badge(_('Disabled'), 'muted')),
				E('dt', {}, _('Last refreshed')), E('dd', {}, formatAge(st.lastUpdated))
			]));
		} else {
			healthContent.push(makeErrorCard(_('Daemon status unavailable'),
				st.statusMissing ? methodMissingText('get_status', st.statusErr) :
				(st.statusObjectMissing ? _('The usteer-pro ubus object is not registered. The daemon may be stopped or failed to start.') :
					_('Unable to read status from usteer-pro: %s').format(st.statusErr || _('unknown error'))),
				_('Check the usteer-pro service, then refresh. Configuration and diagnostics that do not need status remain available.')));
		}
		if (status.capabilities && isObject(status.capabilities)) {
			var capItems = Object.keys(status.capabilities).map(function(k) {
				var v = status.capabilities[k];
				var b = capToBool(v);
				if (b !== null)
					return badge(humanizeKey(k) + ': ' + (b ? _('Yes') : _('No')), b ? 'good' : 'muted');
				return badge(humanizeKey(k) + ': ' + formatValue(v), 'muted');
			});
			if (capItems.length)
				healthContent.push(E('div', {}, [ E('div', { 'class': 'usteer-muted' }, _('Daemon capabilities')), E('div', {}, capItems) ]));
		}
		var countCards = E('div', { 'class': 'usteer-grid' }, [
			E('div', { 'class': 'usteer-card' }, [
				E('div', { 'class': 'usteer-muted' }, _('APs/nodes')),
				E('div', { 'style': 'font-size:1.5em;font-weight:600' }, this._countOrDash(nodes)),
				this._tabLink('network', _('Inspect APs'))
			]),
			E('div', { 'class': 'usteer-card' }, [
				E('div', { 'class': 'usteer-muted' }, _('Radios')),
				E('div', { 'style': 'font-size:1.5em;font-weight:600' }, this._countOrDash(radios)),
				this._tabLink('network', _('Inspect radios'))
			]),
			E('div', { 'class': 'usteer-card' }, [
				E('div', { 'class': 'usteer-muted' }, _('Peers')),
				E('div', { 'style': 'font-size:1.5em;font-weight:600' }, this._countOrDash(peers)),
				this._tabLink('network', _('Inspect peers'))
			]),
			E('div', { 'class': 'usteer-card' }, [
				E('div', { 'class': 'usteer-muted' }, _('Clients')),
				E('div', { 'style': 'font-size:1.5em;font-weight:600' }, this._countOrDash(clients)),
				this._tabLink('clients', _('Open clients'))
			]),
			E('div', { 'class': 'usteer-card' }, [
				E('div', { 'class': 'usteer-muted' }, _('Connected clients')),
				E('div', { 'style': 'font-size:1.5em;font-weight:600' }, this._countOrDash(connClients)),
				this._tabLink('clients', _('Open clients'))
			])
		]);
		var healthCard = E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Daemon health and status')),
			healthContent
		]);
		var monitorBanner = this._isMonitorOnly() ?
			E('div', { 'class': 'usteer-alert warn', 'role': 'status' }, [
				E('strong', {}, _('Monitor-only mode is active.')),
				' ',
				_('All steering, roaming and kick actions are disabled by the daemon. Overrides and settings can be reviewed or saved, but they cannot cause steering while monitor_only is active.')
			]) : null;
		var children = [
			monitorBanner,
			E('div', { 'class': 'usteer-grid' }, [ healthCard, profileCard ]),
			countCards,
			this._renderWarningsCard(),
			this._renderSetupCard(),
			this._renderEventsCard()
		];
		return E('div', { 'class': 'usteer-overview' }, children);
	},

	_renderWarningsCard: function() {
		var st = this.state;
		var warnings = st.warnings || [];
		var body = [];
		if (!warnings.length) {
			body.push(E('p', { 'class': 'usteer-muted' }, _('No daemon or UI mismatch warnings are currently reported.')));
		} else {
			warnings.forEach(function(w) {
				var sev = String(w.severity || 'warning');
				body.push(E('div', {
					'class': 'usteer-alert ' + severityClass(sev),
					'role': sev.toLowerCase() === 'error' ? 'alert' : 'note',
					'style': 'margin-bottom:.5rem'
				}, [
					E('div', {}, [
						badge(severityLabel(sev), severityClass(sev)),
						w.code ? E('code', {}, w.code) : null,
						w.source === 'daemon' ? E('span', { 'class': 'usteer-muted' }, ' ' + _('reported by daemon')) : null
					]),
					E('div', {}, [ E('strong', {}, _('Message:')), ' ' + (w.message || _('No message supplied.')) ]),
					E('div', {}, [ E('strong', {}, _('Cause:')), ' ' + w.cause ]),
					E('div', {}, [ E('strong', {}, _('Resolution:')), ' ' + w.resolution ])
				]));
			});
		}
		return E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Warnings and setup checks')),
			warnings.length ? E('p', { 'class': 'usteer-muted' }, _('%s warning(s) need attention; each lists its cause and resolution.').format(String(warnings.length))) : null,
			body
		]);
	},

	_renderSetupCard: function() {
		var self = this;
		var st = this.state;
		var suggestions = this._suggestions();
		var localCount = (st.localEntries || []).length;
		var remoteCount = (st.remoteEntries || []).length;
		var radioCount = (st.radioGroups || []).length;
		var unclassified = (st.radioGroups || []).filter(function(g) { return !g.apClass; }).length;
		var peerCount = (st.peers || []).length;
		var hasInfo = st.localInfo.ok || st.remoteInfo.ok || st.remoteHosts.ok;
		var body = [];
		body.push(E('p', {}, _('Detection is non-blocking and never applies role changes automatically. Review detected radios and peers below; role guesses for edge, directional or last_resort are clearly marked and require individual confirmation.')));
		if (hasInfo) {
			body.push(E('p', { 'class': 'usteer-muted' },
				_('Detected: %s radio group(s), %s local BSS entr(ies), %s remote BSS entr(ies), %s peer(s). Unclassified radio groups: %s.')
					.format(String(radioCount), String(localCount), String(remoteCount), String(peerCount), String(unclassified))));
		} else if (!st.refreshing && st.loaded) {
			body.push(E('p', { 'class': 'usteer-muted' }, _('Radio/AP/peer detection views (local_info, remote_info, remote_hosts) are unavailable from the daemon; no role guesses can be offered.')));
		}
		if (suggestions.length) {
			body.push(E('h4', {}, _('Role guesses to review (%s)').format(String(suggestions.length))));
			suggestions.forEach(function(s) {
				var reason = s.reason || _('The daemon did not supply a reason; this is only a guess from detected radio data.');
				body.push(E('div', { 'class': 'usteer-alert warn', 'style': 'margin-bottom:.5rem' }, [
					E('div', {}, [
						E('strong', {}, s.apLabel || _('Unknown AP')),
						' · ' + _('Radio') + ': ' + (s.radio || _('unknown')),
						' ',
						badge(_('Guess: %s').format(roleLabel(s.role)), 'warn', _('Suggested role, not applied automatically'))
					]),
					E('div', {}, [ E('strong', {}, _('Reason:')), ' ' + reason ]),
					E('div', { 'class': 'usteer-muted' }, _('Applying writes explicit documented UCI ap_class and ap_class_radio values after confirmation. Rejecting only hides this guess for the current page session.')),
					E('div', { 'style': 'margin-top:.4rem' }, [
						E('button', {
							'type': 'button',
							'class': 'btn cbi-button-action important',
							'click': function() { self._applySuggestion(s); }
						}, _('Apply guess…')),
						' ',
						E('button', {
							'type': 'button',
							'class': 'btn cbi-button',
							'click': function() { self._rejectHint(s.id); }
						}, _('Reject'))
					])
				]));
			});
		} else if (hasInfo || !st.loaded) {
			body.push(E('p', {}, unclassified ?
				_('%s radio group(s) have no AP class assignment yet. Review them in Network; no non-normal guess is currently offered.').format(String(unclassified)) :
				_('No non-normal role guesses are currently offered. Review AP classes and roles in Network.')));
		}
		body.push(E('div', {}, [ this._tabLink('network', _('Review networks and AP classes'), { 'class': 'btn cbi-button' }) ]));
		return E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Setup review')),
			body
		]);
	},

	_renderEventsCard: function() {
		var self = this;
		var st = this.state;
		var ev = st.events;
		var f = ev.filters;
		var body = [];
		body.push(E('p', { 'class': 'usteer-muted' },
			ev.clearsOnRestart === false ?
				_('Event history retention is reported by the daemon as persistent across restarts; this page never persists event history itself.') :
				_('Event history is an in-memory ring buffer and clears when the daemon restarts. It is not persisted, and older events may be dropped by the daemon.')));
		var filterControls = [
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-ev-client' }, _('Client MAC')),
				textInput(f.client, function(evnt) { f.client = evnt.target.value; }, {
					'id': 'usteer-ev-client',
					'placeholder': 'aa:bb:cc:dd:ee:ff',
					'inputmode': 'text'
				})
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-ev-action' }, _('Action')),
				textInput(f.action, function(evnt) { f.action = evnt.target.value; }, {
					'id': 'usteer-ev-action',
					'placeholder': _('Any action')
				})
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-ev-sev' }, _('Severity')),
				selectInput(f.severity, [
					{ value: '', label: _('Any severity') },
					{ value: 'info', label: _('Info') },
					{ value: 'notice', label: _('Notice') },
					{ value: 'warning', label: _('Warning') },
					{ value: 'error', label: _('Error') }
				], function(evnt) { f.severity = evnt.target.value; }, { 'id': 'usteer-ev-sev' })
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-ev-limit' }, _('Limit')),
				selectInput(String(f.limit), [
					{ value: '10', label: '10' },
					{ value: '25', label: '25' },
					{ value: '50', label: '50' },
					{ value: '100', label: '100' }
				], function(evnt) { f.limit = Number(evnt.target.value) || 25; }, { 'id': 'usteer-ev-limit' })
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button-action important',
					'disabled': ev.loading ? true : null,
					'click': function() { self._runAction(self._reloadEvents()); }
				}, ev.loading ? _('Loading…') : _('Apply filters')),
				' '
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button',
					'disabled': ev.loading ? true : null,
					'click': function() { self._runAction(self._clearEventsFilters()); }
				}, _('Clear filters'))
			])
		];
		body.push(E('div', { 'class': 'usteer-toolbar', 'role': 'search', 'aria-label': _('Filter recent events') }, filterControls));
		if (ev.missing) {
			body.push(E('div', { 'class': 'usteer-alert warn' }, methodMissingText('get_events', ev.error)));
		} else if (!ev.ok && ev.error) {
			body.push(makeErrorCard(_('Events unavailable'), _('get_events failed: %s').format(ev.error), _('Refresh or fix the daemon/API mismatch.')));
		} else if (ev.ok) {
			if (ev.dropped)
				body.push(E('p', { 'class': 'usteer-muted' }, _('The daemon reported %s dropped event(s) from the bounded ring buffer.').format(String(ev.dropped))));
			if (!ev.events.length) {
				body.push(E('p', { 'class': 'usteer-muted' }, _('No events match the current filters.')));
			} else {
				body.push(E('div', { 'class': 'usteer-table-wrap' }, E('table', { 'class': 'usteer-table' }, [
					E('caption', { 'class': 'usteer-muted', 'style': 'text-align:left;padding:.25rem 0' },
						_('Showing %s most recent event(s); newest first as returned by the daemon.').format(String(ev.events.length))),
					E('thead', {}, E('tr', {}, [
						E('th', { 'scope': 'col' }, _('Time')),
						E('th', { 'scope': 'col' }, _('Severity')),
						E('th', { 'scope': 'col' }, _('Action')),
						E('th', { 'scope': 'col' }, _('Reason')),
						E('th', { 'scope': 'col' }, _('Client')),
						E('th', { 'scope': 'col' }, _('BSSID')),
						E('th', { 'scope': 'col' }, _('Node/AP')),
						E('th', { 'scope': 'col' }, _('Target')),
						E('th', { 'scope': 'col' }, _('Detail'))
					])),
					E('tbody', {}, ev.events.map(function(e) {
						var mac = H.normalizeMac(e.mac) || e.mac;
						return E('tr', {}, [
							E('td', {}, formatEventTime(e.time_ms, st.status)),
							E('td', {}, badge(severityLabel(e.severity), severityClass(e.severity))),
							E('td', {}, e.action || '—'),
							E('td', {}, e.reason || '—'),
							E('td', {}, mac ? E('a', {
								'href': self._urlFor('clients', mac),
								'click': function(evnt) { evnt.preventDefault(); self._openClient(mac); }
							}, mac) : '—'),
							E('td', {}, e.bssid || '—'),
							E('td', {}, e.node || '—'),
							E('td', {}, e.target || '—'),
							E('td', {}, e.detail || '—')
						]);
					}))
				])));
			}
		} else if (ev.loading) {
			body.push(E('p', { 'class': 'usteer-muted' }, _('Loading events…')));
		}
		body.push(E('div', { 'class': 'usteer-muted' }, _('Events are read-only steering decisions, attempts and reasons reported by the daemon; this page cannot trigger events or steering actions.')));
		return E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Recent events')),
			body
		]);
	},

	_clientOverrideState: function(client) {
		var st = this.state;
		var mac = client.mac;
		var secs = this._getMacOverrideSections(mac);
		if (secs.length) {
			var vals = this._normalizeOverrideForUi(secs[0]);
			return { active: true, source: 'uci', mode: vals.mode, values: vals };
		}
		var cfg = (st.effective && Array.isArray(st.effective.mac_overrides)) ? st.effective.mac_overrides : [];
		for (var i = 0; i < cfg.length; i++) {
			if (H.normalizeMac(cfg[i] && cfg[i].mac) === mac) {
				var cv = this._normalizeOverrideForUi(cfg[i]);
				return { active: true, source: 'config', mode: cv.mode, values: cv };
			}
		}
		var eff = this._getEffectiveOverride(mac);
		if (eff.source === 'info') {
			var v = eff.values;
			if (v.mode !== 'auto' || v.preferred_method !== 'any' || v.forbidden_method !== 'none' || v.aggressiveness !== 'inherit')
				return { active: true, source: 'info', mode: v.mode, values: v };
		}
		return { active: false, source: 'default', mode: 'auto', values: this._defaultOverrideValues() };
	},

	_filteredClients: function() {
		var st = this.state;
		var view = this;
		var ui = st.clientsUI;
		var q = String(ui.query || '').trim().toLowerCase();
		var list = (st.clientList || []).filter(function(c) {
			if (ui.band) {
				if (ui.band === 'Unknown') {
					if (c.band)
						return false;
				} else if (c.band !== ui.band) {
					return false;
				}
			}
			if (ui.cap) {
				var items = c.capabilities || [];
				if (ui.cap === 'none') {
					var anySupported = items.some(function(it) {
						return it.available === true && (it.key === '11k' || it.key === '11v' || it.key === 'mbo');
					});
					if (anySupported)
						return false;
				} else {
					if (!items.some(function(it) { return it.key === ui.cap && it.available === true; }))
						return false;
				}
			}
			if (ui.conn === 'connected' && !c.connected)
				return false;
			if (ui.conn === 'disconnected' && c.connected)
				return false;
			var ov = view._clientOverrideState(c);
			if (ui.override === 'overridden' && !ov.active)
				return false;
			if (ui.override === 'none' && ov.active)
				return false;
			if (q) {
				var hay = [
					c.mac, c.hostname, c.node, c.apLabel, c.radio, c.bssid, c.band, c.iface, c.ssid,
					c.steeringState, c.steeringReason, ov.values.mode
				].join(' ').toLowerCase();
				if (hay.indexOf(q) < 0)
					return false;
			}
			return true;
		});
		return list;
	},

	_updateClientsTable: function() {
		if (!this.contentEl)
			return;
		var host = this.contentEl.querySelector('#usteer-clients-results');
		if (!host)
			return;
		host.innerHTML = '';
		host.appendChild(this._buildClientsTable());
	},

	_buildClientsTable: function() {
		var self = this;
		var st = this.state;
		var rows = this._filteredClients();
		if (!st.clientsResp.ok) {
			if (st.clientsResp.missing)
				return E('div', { 'class': 'usteer-alert warn' }, methodMissingText('get_clients', st.clientsResp.error));
			return makeErrorCard(_('Clients unavailable'), _('get_clients failed: %s').format(st.clientsResp.error || _('unknown error')), _('Refresh or update the daemon/API mismatch.'));
		}
		if (!(st.clientList || []).length)
			return E('p', { 'class': 'usteer-muted' }, _('No clients have been observed by the daemon yet.'));
		if (!rows.length)
			return E('p', { 'class': 'usteer-muted' }, _('No clients match the current filters.'));
		var table = E('table', { 'class': 'usteer-table' }, [
			E('caption', { 'class': 'usteer-muted', 'style': 'text-align:left;padding:.25rem 0' },
				_('Showing %s of %s client(s).').format(String(rows.length), String(st.clientList.length))),
			E('thead', {}, E('tr', {}, [
				E('th', { 'scope': 'col' }, _('Client')),
				E('th', { 'scope': 'col' }, _('Connection / AP')),
				E('th', { 'scope': 'col' }, _('Radio / band')),
				E('th', { 'scope': 'col' }, _('Signal')),
				E('th', { 'scope': 'col' }, _('Capabilities')),
				E('th', { 'scope': 'col' }, _('Override / state')),
				E('th', { 'scope': 'col' }, _('Details'))
			])),
			E('tbody', {}, rows.map(function(c) {
				var ov = self._clientOverrideState(c);
				var capText = capBadges(c.capabilities || [], [ '11k', '11v', 'mbo' ]);
				var stateBits = [];
				if (ov.active)
					stateBits.push(badge(_('Override: %s').format(modeLabel(ov.mode)), 'warn', _('Per-MAC override from %s').format(ov.source === 'uci' ? _('UCI') : (ov.source === 'config' ? _('effective config') : _('daemon client info')))));
				else
					stateBits.push(badge(_('No override'), 'muted'));
				if (c.steeringState)
					stateBits.push(badge(c.steeringState, 'info', c.steeringReason || null));
				if (c.steeringReason && !c.steeringState)
					stateBits.push(E('div', { 'class': 'usteer-muted' }, c.steeringReason));
				var apText = c.node || c.apLabel || '—';
				if (c.ssid)
					apText += ' · ' + c.ssid;
				var radioText = c.radio || '—';
				var bandBits = [];
				if (c.band)
					bandBits.push(c.band);
				if (c.freq)
					bandBits.push(String(c.freq) + ' MHz');
				if (c.iface)
					bandBits.push(c.iface);
				return E('tr', {}, [
					E('td', {}, [
						E('a', {
							'href': self._urlFor('clients', c.mac),
							'data-client-open': safeDomId(c.mac),
							'click': function(ev) { ev.preventDefault(); self._openClient(c.mac); }
						}, c.hostname || c.mac),
						c.hostname ? E('div', { 'class': 'usteer-muted' }, c.mac) : null
					]),
					E('td', {}, [
						badge(c.connected ? _('Connected') : _('Not connected'), c.connected ? 'good' : 'muted'),
						E('div', {}, apText)
					]),
					E('td', {}, [
						E('div', {}, radioText),
						E('div', { 'class': 'usteer-muted' }, bandBits.length ? bandBits.join(' · ') : _('Band unknown'))
					]),
					E('td', {}, formatSignal(c.signal)),
					E('td', {}, capText),
					E('td', {}, stateBits),
					E('td', {}, E('button', {
						'type': 'button',
						'class': 'btn cbi-button',
						'data-client-open': safeDomId(c.mac),
						'aria-label': _('Open details for %s').format(c.hostname || c.mac),
						'click': function(ev) { ev.preventDefault(); self._openClient(c.mac); }
					}, _('Details')))
				]);
			}))
		]);
		return E('div', { 'class': 'usteer-table-wrap' }, table);
	},

	_drawerKeydown: function(ev) {
		if (ev.key === 'Escape') {
			ev.preventDefault();
			this._closeClient();
			return;
		}
		if (ev.key !== 'Tab')
			return;
		var drawer = ev.currentTarget;
		var nodes = drawer.querySelectorAll('a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
		if (!nodes.length)
			return;
		var first = nodes[0];
		var last = nodes[nodes.length - 1];
		if (ev.shiftKey && document.activeElement === first) {
			ev.preventDefault();
			last.focus();
		} else if (!ev.shiftKey && document.activeElement === last) {
			ev.preventDefault();
			first.focus();
		}
	},

	_drawerSightings: function(base, infoObj) {
		var self = this;
		var raw = null;
		if (infoObj) {
			if (Array.isArray(infoObj.seen)) raw = { kind: 'array', value: infoObj.seen };
			else if (isObject(infoObj.seen)) raw = { kind: 'object', value: infoObj.seen };
			else if (Array.isArray(infoObj.observations)) raw = { kind: 'array', value: infoObj.observations };
			else if (isObject(infoObj.observations)) raw = { kind: 'object', value: infoObj.observations };
			else if (Array.isArray(infoObj.sightings)) raw = { kind: 'array', value: infoObj.sightings };
			else if (isObject(infoObj.nodes)) raw = { kind: 'object', value: infoObj.nodes };
		}
		var out = [];
		if (raw && raw.kind === 'array') {
			raw.value.forEach(function(item) {
				if (!isObject(item))
					return;
				var key = firstString(item.key, item.wlan, item.interface, item.iface, item.bssid, '');
				var n = key ? self._normalizeObservation(item, key, 'local') : null;
				if (n) {
					if (item.apLabel) n.apLabel = item.apLabel;
					if (item.source) n.source = item.source;
					out.push(n);
				}
			});
		} else if (raw && raw.kind === 'object') {
			Object.keys(raw.value).forEach(function(key) {
				var item = raw.value[key];
				if (!isObject(item))
					return;
				var n = self._normalizeObservation(item, key, 'local');
				if (item.apLabel) n.apLabel = item.apLabel;
				if (item.source) n.source = item.source;
				out.push(n);
			});
		}
		if (!out.length && base && base.observations && base.observations.length) {
			base.observations.forEach(function(o) {
				out.push({
					apLabel: o.apLabel,
					source: o.source,
					radio: o.radio,
					iface: o.iface,
					bssid: o.bssid,
					ssid: o.ssid,
					band: o.band,
					freq: o.freq,
					signal: o.signal,
					connected: o.connected
				});
			});
		}
		return out;
	},

	_renderClientDrawer: function() {
		var self = this;
		var st = this.state;
		var mac = st.selectedClient;
		if (!mac)
			return null;
		this._ensureOverrideDraft(mac);
		var base = this._clientByMac(mac);
		var infoEntry = st.clientInfo[mac];
		var infoObj = infoEntry && isObject(infoEntry.data) ? infoEntry.data : {};
		var curObj = isObject(infoObj.current) ? infoObj.current : (isObject(infoObj.connection) ? infoObj.connection : {});
		var ovEff = this._getEffectiveOverride(mac);
		var draft = st.overrideDrafts[mac];
		var ovErr = st.overrideDraftErrors[mac] || '';
		var isMonitor = this._isMonitorOnly();
		var isInfoMissing = !!(infoEntry && infoEntry.mismatch);
		var isLoading = !!(infoEntry && infoEntry.loading);
		var connected = infoObj.connected !== undefined ? !!infoObj.connected :
			(curObj.connected !== undefined ? !!curObj.connected : (base ? base.connected : false));
		if (st.connectedSet && st.connectedSet.has(mac))
			connected = true;
		var hostname = firstString(infoObj.hostname, curObj.hostname, base ? base.hostname : '');
		var node = firstString(infoObj.node, infoObj.ap, infoObj.node_name, curObj.node, curObj.ap, curObj.node_name, base ? base.node : '', base ? base.apLabel : '');
		var radio = firstString(infoObj.radio, curObj.radio, base ? base.radio : '');
		var bssid = firstString(H.normalizeMac(firstString(infoObj.bssid, curObj.bssid)), firstString(infoObj.bssid, curObj.bssid, base ? base.bssid : ''));
		var band = firstString(infoObj.band, curObj.band, base ? base.band : '');
		var freq = firstNumber(infoObj.freq, curObj.freq, base ? base.freq : null);
		if (!band && freq)
			band = freqToBand(freq);
		var iface = firstString(infoObj.interface, infoObj.iface, curObj.interface, curObj.wlan, base ? base.iface : '');
		var ssid = firstString(infoObj.ssid, curObj.ssid, base ? base.ssid : '');
		var signal = unpackSignal(firstNumber(infoObj.signal, infoObj.signal_dbm, curObj.signal, curObj.signal_dbm, base ? base.signal : null));
		var capSources = [];
		if (base && base.raw)
			capSources.push(base.raw);
		if (isObject(infoObj))
			capSources.push(infoObj);
		if (isObject(curObj))
			capSources.push(curObj);
		var capItems = collectCapabilities(capSources);
		var steeringRaw = isObject(infoObj.steering) ? infoObj.steering : (isObject(infoObj.steer) ? infoObj.steer : {});
		var steeringState = firstString(steeringRaw.state, steeringRaw.status, infoObj.steering_state, infoObj.steer_state, infoObj.state, base ? base.steeringState : '');
		var steeringReason = firstString(steeringRaw.reason, steeringRaw.detail, infoObj.steering_reason, infoObj.reason, base ? base.steeringReason : '');
		var steeringExtraKeys = Object.keys(steeringRaw).filter(function(k) { return k !== 'state' && k !== 'reason' && k !== 'status' && k !== 'detail'; });

		var sections = [];
		var titleLabel = hostname ? hostname + ' (' + mac + ')' : mac;
		var head = E('div', { 'class': 'usteer-drawer-head' }, [
			E('div', {},
				E('h3', { 'id': 'usteer-drawer-title', 'style': 'margin:0' }, _('Client details')),
				E('div', {}, [ E('strong', {}, hostname || mac), hostname ? E('div', { 'class': 'usteer-muted' }, mac) : null ])
			),
			E('button', {
				'type': 'button',
				'class': 'btn usteer-drawer-close',
				'aria-label': _('Close client details'),
				'click': function() { self._closeClient(); }
			}, _('Close'))
		]);
		sections.push(head);
		if (isMonitor)
			sections.push(E('div', { 'class': 'usteer-alert warn', 'role': 'status' },
				_('Monitor-only mode is active. No steering actions are sent for any client. Per-MAC overrides are stored in UCI but have no steering effect until monitor_only is disabled.')));
		if (isLoading)
			sections.push(E('p', { 'class': 'usteer-muted', 'aria-busy': 'true' }, _('Loading client diagnostics from get_client_info…')));
		if (isInfoMissing && !isLoading) {
			var infoMsg = (infoEntry && infoEntry.missing) ?
				_('get_client_info is unavailable from the daemon or did not accept the request. Showing the summary from get_clients instead; detailed diagnostics may be incomplete.') :
				_('get_client_info failed (%s). Showing the summary from get_clients instead.').format((infoEntry && infoEntry.error) || _('unknown error'));
			sections.push(E('div', { 'class': 'usteer-alert warn', 'role': 'note' }, infoMsg));
		}
		if (!base && !infoObj.capabilities && !infoObj.steering && !isLoading) {
			sections.push(E('p', { 'class': 'usteer-muted' }, _('No get_clients summary was found for this MAC. Only data returned by get_client_info is shown.')));
		}
		var currentDl = E('dl', { 'class': 'usteer-kv' }, [
			E('dt', {}, _('Connection')), E('dd', {}, badge(connected ? _('Connected') : _('Not connected'), connected ? 'good' : 'muted')),
			E('dt', {}, _('AP/node')), E('dd', {}, node || '—'),
			E('dt', {}, _('Radio')), E('dd', {}, radio || '—'),
			E('dt', {}, _('Band')), E('dd', {}, band || _('Unknown')),
			E('dt', {}, _('BSSID')), E('dd', {}, bssid || '—'),
			E('dt', {}, _('Interface / SSID')), E('dd', {}, [ iface || '—', ssid ? ' · ' + ssid : '' ].join('')),
			freq !== null ? E('dt', {}, _('Frequency')) : null,
			freq !== null ? E('dd', {}, String(freq) + ' MHz') : null,
			E('dt', {}, _('Signal')), E('dd', {}, formatSignal(signal)),
			E('dt', {}, _('Hostname')), E('dd', {}, hostname || '—'),
			E('dt', {}, _('MAC address')), E('dd', {}, mac)
		]);
		sections.push(E('section', {}, [ E('h4', {}, _('Current connection')), currentDl ]));

		var seen = this._drawerSightings(base, infoObj);
		var seenEl;
		if (!seen.length) {
			seenEl = E('p', { 'class': 'usteer-muted' }, _('No AP/BSS sightings are reported for this client.'));
		} else {
			seenEl = E('div', { 'class': 'usteer-table-wrap' }, E('table', { 'class': 'usteer-table' }, [
				E('thead', {}, E('tr', {}, [
					E('th', { 'scope': 'col' }, _('AP')),
					E('th', { 'scope': 'col' }, _('Source')),
					E('th', { 'scope': 'col' }, _('Radio')),
					E('th', { 'scope': 'col' }, _('Interface / BSSID')),
					E('th', { 'scope': 'col' }, _('Band')),
					E('th', { 'scope': 'col' }, _('Signal')),
					E('th', { 'scope': 'col' }, _('Connected'))
				])),
				E('tbody', {}, seen.map(function(s) {
					return E('tr', {}, [
						E('td', {}, s.apLabel || s.node || '—'),
						E('td', {}, s.source === 'remote' ? _('Remote') : _('Local')),
						E('td', {}, s.radio || '—'),
						E('td', {}, [ s.iface || '—', s.bssid ? E('div', { 'class': 'usteer-muted' }, s.bssid) : null ]),
						E('td', {}, (s.band || freqToBand(s.freq) || _('Unknown')) + (s.freq ? ' (' + s.freq + ' MHz)' : '')),
						E('td', {}, formatSignal(s.signal)),
						E('td', {}, badge(s.connected ? _('Yes') : _('No'), s.connected ? 'good' : 'muted'))
					]);
				}))
			]));
		}
		sections.push(E('section', {}, [ E('h4', {}, _('Current and seen AP / BSS / band / signal')), seenEl ]));

		var capsEl;
		if (!capItems.length) {
			capsEl = E('p', { 'class': 'usteer-muted' }, _('Protocol capabilities were not reported by the daemon for this client.'));
		} else {
			capsEl = E('div', {}, capItems.map(function(it) {
				var cls = it.available === true ? 'good' : (it.available === false ? 'muted' : 'info');
				return badge(it.label + ': ' + it.text, cls);
			}));
		}
		sections.push(E('section', {}, [ E('h4', {}, _('Capabilities')), capsEl ]));

		var steerEl = [];
		if (steeringState || steeringReason) {
			steerEl.push(E('dl', { 'class': 'usteer-kv' }, [
				E('dt', {}, _('State')), E('dd', {}, steeringState || '—'),
				E('dt', {}, _('Reason')), E('dd', {}, steeringReason || '—')
			]));
		} else {
			steerEl.push(E('p', { 'class': 'usteer-muted' }, _('No active steering state or reason is reported for this client.')));
		}
		if (steeringExtraKeys.length) {
			steerEl.push(E('dl', { 'class': 'usteer-kv' }, steeringExtraKeys.map(function(k) {
				return [ E('dt', {}, humanizeKey(k)), E('dd', {}, formatValue(steeringRaw[k])) ];
			}).reduce(function(a, b) { return a.concat(b); }, [])));
		}
		if (isMonitor)
			steerEl.push(E('p', { 'class': 'usteer-muted' }, _('Monitor-only is active, so steering state stays passive and no actions are sent.')));
		sections.push(E('section', {}, [ E('h4', {}, _('Steering state and reason')), steerEl ]));

		var attemptsRaw = infoObj.attempts !== undefined ? infoObj.attempts :
			(infoObj.recent_attempts !== undefined ? infoObj.recent_attempts : (base ? base.attempts : []));
		var attempts = [];
		if (Array.isArray(attemptsRaw)) {
			attempts = attemptsRaw.filter(isObject);
		} else if (isObject(attemptsRaw)) {
			attempts = Object.keys(attemptsRaw).map(function(k) {
				var v = attemptsRaw[k];
				return isObject(v) ? Object.assign({ key: k }, v) : { key: k, outcome: v };
			});
		}
		var outcomesRaw = infoObj.outcomes !== undefined ? infoObj.outcomes :
			(infoObj.steering_outcomes !== undefined ? infoObj.steering_outcomes : (base ? base.outcomes : null));
		var cooldownRaw = infoObj.cooldown !== undefined ? infoObj.cooldown :
			(infoObj.cooldown_ms !== undefined ? infoObj.cooldown_ms : (base ? base.cooldown : null));
		var attemptEl = [];
		if (!attempts.length) {
			attemptEl.push(E('p', { 'class': 'usteer-muted' }, _('No recent steering attempts are reported for this client.')));
		} else {
			attemptEl.push(E('div', { 'class': 'usteer-table-wrap' }, E('table', { 'class': 'usteer-table' }, [
				E('thead', {}, E('tr', {}, [
					E('th', { 'scope': 'col' }, _('Time')),
					E('th', { 'scope': 'col' }, _('Method / action')),
					E('th', { 'scope': 'col' }, _('Target')),
					E('th', { 'scope': 'col' }, _('Outcome')),
					E('th', { 'scope': 'col' }, _('Reason / detail'))
				])),
				E('tbody', {}, attempts.map(function(a) {
					var when = firstString(a.time_ms, a.time, a.timestamp, a.at);
					var whenNum = firstNumber(when);
					var timeText = whenNum !== null ? formatEventTime(whenNum, st.status) : (when || '—');
					var method = firstString(a.method, a.action, a.type, a.preferred_method, '—');
					var target = firstString(a.target, a.bssid, a.node, a.ap, '—');
					var outcome = a.outcome !== undefined ? a.outcome : (a.result !== undefined ? a.result : (a.success !== undefined ? a.success : a.status));
					var reason = firstString(a.reason, a.detail, a.message, '');
					return E('tr', {}, [
						E('td', {}, timeText),
						E('td', {}, method),
						E('td', {}, target),
						E('td', {}, outcome === undefined || outcome === null || outcome === '' ? '—' : formatValue(outcome)),
						E('td', {}, reason || formatValue(a.detail) || '—')
					]);
				}))
			])));
		}
		if (outcomesRaw === null || outcomesRaw === undefined || (isObject(outcomesRaw) && !Object.keys(outcomesRaw).length) || (Array.isArray(outcomesRaw) && !outcomesRaw.length)) {
			attemptEl.push(E('p', { 'class': 'usteer-muted' }, _('No outcome summary is reported for this client.')));
		} else if (isObject(outcomesRaw)) {
			attemptEl.push(E('h5', {}, _('Outcomes')));
			attemptEl.push(E('dl', { 'class': 'usteer-kv' }, Object.keys(outcomesRaw).map(function(k) {
				return [ E('dt', {}, humanizeKey(k)), E('dd', {}, formatValue(outcomesRaw[k])) ];
			}).reduce(function(a, b) { return a.concat(b); }, [])));
		} else if (Array.isArray(outcomesRaw)) {
			attemptEl.push(E('h5', {}, _('Outcomes')));
			attemptEl.push(E('ul', {}, outcomesRaw.map(function(o) { return E('li', {}, formatValue(o)); })));
		} else {
			attemptEl.push(E('p', {}, _('Outcomes: %s').format(formatValue(outcomesRaw))));
		}
		attemptEl.push(E('p', {}, [
			E('strong', {}, _('Cooldown:')),
			' ' + (cooldownRaw === null || cooldownRaw === undefined || cooldownRaw === '' ? _('No cooldown reported.') : formatValue(cooldownRaw))
		]));
		sections.push(E('section', {}, [ E('h4', {}, _('Recent attempts, outcomes and cooldown')), attemptEl ]));

		/* Override editor */
		var sourceLabels = {
			uci: _('Stored UCI mac_override'),
			config: _('Reported in effective get_config'),
			info: _('Reported by daemon client info'),
			default: _('No override (automatic defaults)')
		};
		var ovSecs = this._getMacOverrideSections(mac);
		var ovFormChildren = [];
		ovFormChildren.push(E('p', {}, [
			E('strong', {}, _('Override source:')),
			' ',
			badge(sourceLabels[ovEff.source] || ovEff.source, ovEff.source === 'uci' ? 'info' : 'muted')
		]));
		if (ovEff.count > 1)
			ovFormChildren.push(E('div', { 'class': 'usteer-alert warn' }, _('Multiple mac_override sections exist for this MAC (%s). Saving updates the first section; removing deletes all matching sections.').format(String(ovEff.count))));
		if (isMonitor) {
			ovFormChildren.push(E('div', { 'class': 'usteer-alert warn', 'role': 'note' },
				_('Monitor-only effect: overrides are persisted to UCI, but no steering or kick action occurs for this client while monitor_only is active. The override takes effect only after monitor-only is disabled.')));
		} else {
			ovFormChildren.push(E('p', { 'class': 'usteer-muted' },
				_('Overrides change steering policy in the daemon. This page never sends manual roam, steer or kick actions.')));
		}
		var macId = safeDomId(mac);
		var modeSel = selectInput(draft.mode, MODE_VALUES.map(function(m) {
			return { value: m, label: modeLabel(m) };
		}), function(ev) { self._setOverrideDraftField(mac, 'mode', ev.target.value); }, {
			'id': 'usteer-ov-mode-' + macId,
			'data-ov-field': 'mode'
		});
		var prefSel = selectInput(draft.preferred_method, PREFERRED_VALUES.map(function(m) {
			return { value: m, label: preferredLabel(m) };
		}), function(ev) { self._setOverrideDraftField(mac, 'preferred_method', ev.target.value); }, {
			'id': 'usteer-ov-pref-' + macId,
			'data-ov-field': 'preferred_method'
		});
		var forbSel = selectInput(draft.forbidden_method, FORBIDDEN_VALUES.map(function(m) {
			return { value: m, label: forbiddenLabel(m) };
		}), function(ev) { self._setOverrideDraftField(mac, 'forbidden_method', ev.target.value); }, {
			'id': 'usteer-ov-forb-' + macId,
			'data-ov-field': 'forbidden_method'
		});
		var aggrOptions = [ { value: 'inherit', label: _('Inherit from profile') } ];
		for (var ag = 0; ag <= 4; ag++)
			aggrOptions.push({ value: String(ag), label: _('Level %s (0 low – 4 high)').format(String(ag)) });
		var aggrSel = selectInput(draft.aggressiveness, aggrOptions, function(ev) {
			self._setOverrideDraftField(mac, 'aggressiveness', ev.target.value);
		}, { 'id': 'usteer-ov-aggr-' + macId, 'data-ov-field': 'aggressiveness' });
		ovFormChildren.push(E('div', { 'class': 'usteer-inline-form' }, [
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-ov-mode-' + macId }, _('Mode')),
				modeSel
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-ov-pref-' + macId }, _('Preferred method')),
				prefSel
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-ov-forb-' + macId }, _('Forbidden method')),
				forbSel
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-ov-aggr-' + macId }, _('Aggressiveness (0–4)')),
				aggrSel
			])
		]));
		ovFormChildren.push(E('ul', { 'class': 'usteer-muted' }, [
			E('li', {}, _('Auto: normal steering policy applies, bounded by the preferred/forbidden methods and aggressiveness above.')),
			E('li', {}, _('Never: this client is never selected for steering; no steer, roam or kick action is attempted.')),
			E('li', {}, _('Sticky: prefer keeping this client on its current AP/band; steering away is avoided when possible.'))
		]));
		ovFormChildren.push(E('div', {
			'class': 'usteer-error',
			'data-override-error': macId,
			'style': ovErr ? '' : 'display:none',
			'role': 'alert'
		}, ovErr));
		if (!ovSecs.length && ovEff.source !== 'default')
			ovFormChildren.push(E('p', { 'class': 'usteer-muted' }, _('No explicit mac_override UCI section exists yet. Saving creates one explicitly.')));
		ovFormChildren.push(E('div', { 'style': 'margin-top:.5rem' }, [
			E('button', {
				'type': 'button',
				'class': 'btn cbi-button-action important',
				'click': function() { self._runAction(self._saveOverride(mac)); }
			}, _('Save override')),
			' ',
			E('button', {
				'type': 'button',
				'class': 'btn cbi-button',
				'click': function() { self._resetOverrideDraft(mac); }
			}, _('Reset form')),
			' ',
			E('button', {
				'type': 'button',
				'class': 'btn cbi-button-negative',
				'disabled': ovSecs.length ? null : true,
				'title': ovSecs.length ? _('Remove the stored UCI mac_override section') : _('No stored UCI override to remove'),
				'click': function() { self._openRemoveOverrideConfirm(mac); }
			}, _('Remove override'))
		]));
		sections.push(E('section', {}, [ E('h4', {}, _('Per-MAC override')), ovFormChildren ]));

		var drawer = E('aside', {
			'class': 'usteer-drawer',
			'role': 'dialog',
			'aria-modal': 'true',
			'aria-labelledby': 'usteer-drawer-title',
			'tabindex': '-1',
			'keydown': function(ev) { self._drawerKeydown(ev); }
		}, sections);
		var overlay = E('div', {
			'class': 'usteer-drawer-overlay',
			'click': function(ev) {
				if (ev.target === ev.currentTarget)
					self._closeClient();
			}
		}, [ drawer ]);
		return overlay;
	},

	_renderClients: function() {
		var self = this;
		var st = this.state;
		var ui = st.clientsUI;
		var toolbar = E('div', { 'class': 'usteer-toolbar', 'role': 'search', 'aria-label': _('Filter clients') }, [
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-cl-search' }, _('Search')),
				textInput(ui.query, function(ev) {
					ui.query = ev.target.value;
					self._updateClientsTable();
				}, {
					'id': 'usteer-cl-search',
					'placeholder': _('MAC, hostname, AP, radio, BSSID, band')
				})
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-cl-band' }, _('Band')),
				selectInput(ui.band, [
					{ value: '', label: _('All bands') },
					{ value: '2.4 GHz', label: '2.4 GHz' },
					{ value: '5 GHz', label: '5 GHz' },
					{ value: '6 GHz', label: '6 GHz' },
					{ value: 'Unknown', label: _('Unknown') }
				], function(ev) { ui.band = ev.target.value; self._updateClientsTable(); }, { 'id': 'usteer-cl-band' })
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-cl-cap' }, _('Capabilities')),
				selectInput(ui.cap, [
					{ value: '', label: _('All capabilities') },
					{ value: '11k', label: _('802.11k supported') },
					{ value: '11v', label: _('802.11v supported') },
					{ value: 'mbo', label: _('MBO supported') },
					{ value: 'none', label: _('No 802.11k/v/MBO supported') }
				], function(ev) { ui.cap = ev.target.value; self._updateClientsTable(); }, { 'id': 'usteer-cl-cap' })
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-cl-conn' }, _('Connection')),
				selectInput(ui.conn, [
					{ value: '', label: _('All clients') },
					{ value: 'connected', label: _('Connected') },
					{ value: 'disconnected', label: _('Not connected') }
				], function(ev) { ui.conn = ev.target.value; self._updateClientsTable(); }, { 'id': 'usteer-cl-conn' })
			]),
			E('div', { 'class': 'usteer-field' }, [
				E('label', { 'for': 'usteer-cl-ov' }, _('Override')),
				selectInput(ui.override, [
					{ value: '', label: _('All overrides') },
					{ value: 'overridden', label: _('Has override') },
					{ value: 'none', label: _('No override') }
				], function(ev) { ui.override = ev.target.value; self._updateClientsTable(); }, { 'id': 'usteer-cl-ov' })
			])
		]);
		var results = E('div', { 'id': 'usteer-clients-results' }, [ this._buildClientsTable() ]);
		var children = [
			E('p', { 'class': 'usteer-muted' }, _('Observed clients from get_clients. Select a client to inspect get_client_info diagnostics and edit a per-MAC UCI override. This page never triggers manual steering.')),
			E('div', { 'class': 'usteer-card' }, [ toolbar, results ])
		];
		var drawer = this._renderClientDrawer();
		if (drawer)
			children.push(drawer);
		return E('div', { 'class': 'usteer-clients' }, children);
	},

	_renderNetwork: function() {
		var st = this.state;
		var nodes = [];
		if (!st.uci.loaded) {
			nodes.push(makeErrorCard(
				_('UCI configuration unavailable'),
				_('The app could not read /etc/config/usteer-pro through the UCI RPC API. Class/radio edits are disabled until UCI access is restored.'),
				_('Review the ACL for luci-app-usteer-pro (uci access to config usteer-pro) and refresh this page. Detected data from the daemon is still shown below when available.')
			));
		}
		nodes.push(this._networkSummaryCard());
		nodes.push(this._networkSuggestionsCard());
		nodes.push(this._networkRadiosCard());
		nodes.push(this._networkHearingCard());
		nodes.push(this._networkPeersCard());
		return nodes;
	},

	_networkSummaryCard: function() {
		var st = this.state;
		var classes = H.uciSectionsOfType(st.uci.sections, 'ap_class');
		var mappings = H.uciSectionsOfType(st.uci.sections, 'ap_class_radio');
		var groups = st.radioGroups || [];
		var localCount = groups.filter(function(g) { return g.source === 'local'; }).length;
		var remoteCount = groups.filter(function(g) { return g.source === 'remote'; }).length;
		var content = [
			E('p', { 'class': 'usteer-muted' },
				_('Radios are grouped from local_info and remote_info and paired with explicit UCI ap_class / ap_class_radio configuration. Values without daemon data are shown as not reported, never estimated.')),
			E('ul', { 'class': 'usteer-kv' }, [
				E('li', {}, _('Local radios: %s').format(String(localCount))),
				E('li', {}, _('Remote radios: %s').format(String(remoteCount))),
				E('li', {}, _('UCI ap_class sections: %s').format(String(classes.length))),
				E('li', {}, _('UCI ap_class_radio mappings: %s').format(String(mappings.length)))
			]),
			E('p', { 'class': 'usteer-muted' },
				_('Role writes are explicit: New or changed classes write ap_class; radio assignments write ap_class_radio. Edge, directional and last_resort roles always require confirmation. Normal may be written directly. No role is changed silently.'))
		];
		return E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Network radios and AP classes')),
			content
		]);
	},

	_networkSuggestionsCard: function() {
		var self = this;
		var st = this.state;
		var suggestions = this._suggestions();
		var cards = suggestions.map(function(s) {
			return E('div', { 'class': 'usteer-alert warn' }, [
				E('div', { 'class': 'usteer-suggestion-head' }, [
					E('strong', {}, _('Role guess (not applied): %s').format(roleLabel(s.role))),
					badge(_('Guess'), 'warn', _('Derived from detected radio/AP/peer data; this is not a daemon recommendation and is never applied automatically.'))
				]),
				E('p', {}, _('%s — radio %s (%s)').format(s.apLabel || _('Unknown AP'), s.radio || _('unknown radio'), s.source === 'local' ? _('local') : _('remote'))),
				E('p', { 'class': 'usteer-muted' }, firstString(s.reason, _('No reason was supplied by the daemon; this is only a hint from detected radio data.'))),
				E('p', { 'class': 'usteer-muted' }, _('Applying this guess opens a confirmation and writes explicit ap_class and ap_class_radio UCI values.')),
				E('div', { 'class': 'usteer-actions' }, [
					E('button', {
						'type': 'button',
						'class': 'btn cbi-button-action',
						'click': function() { self._applySuggestion(s); }
					}, _('Apply guess…')),
					E('button', {
						'type': 'button',
						'class': 'btn',
						'click': function() { self._rejectHint(s.id); }
					}, _('Reject guess'))
				])
			]);
		});
		return E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Setup and review')),
			E('p', { 'class': 'usteer-muted' },
				_('Non-normal roles suggested from detected radios are shown as guesses for individual review. Rejecting a guess hides it for this session only. Nothing is written until you confirm Apply guess.')),
			cards.length ? E('div', {}, cards) : E('p', { 'class': 'usteer-muted' }, _('No non-normal role guesses are pending for detected radios.'))
		]);
	},

	_networkRadiosCard: function() {
		var self = this;
		var st = this.state;
		var groups = st.radioGroups || [];
		if (!groups.length) {
			var empty = [E('p', { 'class': 'usteer-muted' }, _('No radios were reported by local_info or remote_info.'))];
			if (!st.remoteInfo.ok)
				empty.push(E('p', { 'class': 'usteer-muted' }, _('remote_info is unavailable: %s').format(errorText(st.remoteInfo.error))));
			return E('div', { 'class': 'usteer-card' }, [
				E('h3', {}, _('AP radios')),
				E('div', {}, empty)
			]);
		}
		return E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('AP radios')),
			E('p', { 'class': 'usteer-muted' },
				_('Each card is one AP radio grouped from local or remote info. Hardware capability, load and capacity values are text from the daemon where available; unavailable values are marked as not reported.')),
			groups.map(function(group) { return self._buildRadioGroupCard(group); })
		]);
	},

	_buildRadioGroupCard: function(group) {
		var self = this;
		var st = this.state;
		var edit = this._networkEditFor(group);
		var classes = H.uciSectionsOfType(st.uci.sections, 'ap_class');
		var mapping = H.findSectionBy(st.uci.sections, 'ap_class_radio', 'radio', group.radio);
		var classOptions = classes.map(function(sec) {
			var nm = firstString(sec.name);
			return { value: nm, label: nm + (sec.role ? ' (' + roleLabel(sec.role) + ')' : '') };
		});
		if (edit.classChoice && edit.classChoice !== '__new__' && !classOptions.some(function(o) { return o.value === edit.classChoice; }))
			classOptions.push({ value: edit.classChoice, label: edit.classChoice + ' (' + _('missing') + ')' });
		classOptions.push({ value: '__new__', label: _('New AP class…') });
		var roleOptions = KNOWN_ROLES.map(function(r) { return { value: r, label: roleLabel(r) }; });
		var sourceLabel = group.source === 'local' ? _('Local') : _('Remote');
		var badgeRow = [
			badge(sourceLabel, 'muted'),
			badge(_('Class: %s').format(group.apClass || _('unassigned')), group.apClass ? 'info' : 'muted'),
			badge(_('Role: %s').format(group.roleSource === 'uci' || group.role || group.apClass ? roleLabel(group.role) : _('Normal (automatic)')), group.role === 'normal' || !group.role ? 'muted' : 'warn'),
			group.tier !== null ? badge(_('Tier: %s').format(String(group.tier)), 'muted') : null,
			group.protected ? badge(_('Protected'), 'warn') : null,
			group.fallbackOnly ? badge(_('Fallback only'), 'warn') : null
		];
		var panel = E('div', { 'class': 'usteer-inline-form', 'data-network-edit': safeDomId(group.key) }, [
			E('h4', {}, _('Class and role (explicit UCI)')),
			E('div', { 'class': 'usteer-form-row' }, [
				E('label', {}, _('AP class')),
				selectInput(edit.classChoice, classOptions, function(ev) {
					self._networkEditSetField(group.key, 'classChoice', ev.target.value, panel);
				}, { 'aria-label': _('AP class') })
			]),
			E('div', { 'class': 'usteer-form-row usteer-new-class-row', 'style': edit.classChoice === '__new__' ? '' : 'display:none' }, [
				E('label', {}, _('New class name')),
				textInput(edit.newClassName, function(ev) {
					self._networkEditSetField(group.key, 'newClassName', ev.target.value, panel);
				}, { 'aria-label': _('New class name'), 'placeholder': 'ap_radio_name' })
			]),
			E('div', { 'class': 'usteer-form-row' }, [
				E('label', {}, _('Role')),
				selectInput(edit.role, roleOptions, function(ev) {
					self._networkEditSetField(group.key, 'role', ev.target.value, panel);
				}, { 'aria-label': _('Role') })
			]),
			edit.error ? E('div', { 'class': 'usteer-error', 'role': 'alert' }, edit.error) : null,
			E('p', { 'class': 'usteer-muted' },
				_('New classes write role, tier/protected/fallback defaults per role to ap_class. Radio mapping writes ap_class_radio. Normal roles apply directly; edge, directional and last_resort roles require confirmation.')),
			E('div', { 'class': 'usteer-actions' }, [
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button-action',
					'click': function() { self._runAction(self._saveNetworkClassEdit(group.key)); }
				}, _('Apply class and role')),
				E('button', {
					'type': 'button',
					'class': 'btn',
					'click': function() { self._networkEditReset(group.key); }
				}, _('Reset form')),
				mapping ? E('button', {
					'type': 'button',
					'class': 'btn cbi-button-negative',
					'click': function() { self._openRemoveRadioMappingConfirm(group); }
				}, _('Return radio to automatic…')) : null
			])
		]);
		var entryRows = group.entries.map(function(e) {
			return E('tr', {}, [
				E('td', {}, [
					E('strong', {}, e.iface || _('Unknown interface')),
					e.bssid ? E('div', { 'class': 'usteer-muted usteer-mono' }, e.bssid) : null
				]),
				E('td', {}, [
					e.ssid || _('—'),
					e.bssid ? E('div', { 'class': 'usteer-muted usteer-mono' }, e.bssid) : null
				]),
				E('td', {}, this._bandChannelText(e)),
				E('td', {}, this._countOrDash(e.nAssoc)),
				E('td', {}, this._radioLoadText(e.load, e.usePct, e.maxAssoc)),
				E('td', {}, [
					e.apClass ? E('code', {}, e.apClass) : _('—'),
					E('div', { 'class': 'usteer-muted' }, roleLabel(e.role))
				])
			]);
		}, this);
		return E('div', { 'class': 'usteer-radio-card' }, [
			E('div', { 'class': 'usteer-radio-head' }, [
				E('h4', {}, (group.apLabel || _('Unknown AP')) + ' — ' + (group.radio || _('unknown radio'))),
				E('div', { 'class': 'usteer-badges' }, badgeRow.filter(Boolean))
			]),
			E('dl', { 'class': 'usteer-dl' }, [
				[ _('AP name'), group.apLabel || _('—') ],
				[ _('AP address'), group.apAddr || _('—') ],
				[ _('Radio'), group.radio || _('—') ],
				[ _('Bands'), group.bandText || _('Unknown band') ],
				[ _('Hardware capabilities'), group.capabilityParts.length ? group.capabilityParts.join(' · ') : _('Not reported') ],
				[ _('AP class'), group.apClass || _('Unassigned') ],
				[ _('Role'), roleLabel(group.role) + (group.roleSource ? ' (' + group.roleSource + ')' : '') ],
				[ _('Tier'), group.tier !== null ? String(group.tier) + (group.tierSource ? ' (' + group.tierSource + ')' : '') : _('Not reported') ],
				[ _('Clients'), this._countOrDash(group.clients) ],
				[ _('Capacity / load'), this._radioLoadText(group.load, group.usePct, group.maxAssoc) ],
				[ _('Capacity weight'), group.capacityWeight !== null ? String(group.capacityWeight) + (group.capacityWeightSource ? ' (' + group.capacityWeightSource + ')' : '') : _('Not reported') ],
				[ _('Signal offset'), group.signalOffset !== null ? String(group.signalOffset) + ' dB' : _('Not reported') ]
			].map(function(pair) {
				return E('div', { 'class': 'usteer-dl-item' }, [
					E('dt', {}, pair[0]),
					E('dd', {}, pair[1])
				]);
			})),
			E('div', { 'class': 'usteer-table-wrap' }, E('table', { 'class': 'usteer-table' }, [
				E('thead', {}, E('tr', {}, [
					E('th', { 'scope': 'col' }, _('Interface / BSS')),
					E('th', { 'scope': 'col' }, _('SSID / BSSID')),
					E('th', { 'scope': 'col' }, _('Band / channel')),
					E('th', { 'scope': 'col' }, _('Clients')),
					E('th', { 'scope': 'col' }, _('Load / capacity')),
					E('th', { 'scope': 'col' }, _('Class / role'))
				])),
				E('tbody', {}, entryRows)
			])),
			panel
		]);
	},

	_bandChannelText: function(e) {
		var band = e.band || H.bandFromFreq(e.freq) || _('Unknown band');
		var parts = [band];
		if (e.channel !== null && e.channel !== undefined && e.channel !== '')
			parts.push(_('channel %s').format(String(e.channel)));
		else if (e.freq !== null && e.freq !== undefined && e.freq !== '')
			parts.push(String(e.freq) + ' MHz');
		return parts.join(', ');
	},

	_radioLoadText: function(load, usePct, maxAssoc) {
		var parts = [];
		if (load !== null && load !== undefined)
			parts.push(_('load %s').format(String(load)));
		if (usePct !== null && usePct !== undefined)
			parts.push(_('channel use %s%').format(String(usePct)));
		if (maxAssoc !== null && maxAssoc !== undefined)
			parts.push(_('max %s clients').format(String(maxAssoc)));
		return parts.length ? parts.join(' · ') : _('Not reported');
	},

	_networkPeersCard: function() {
		var st = this.state;
		var peers = st.peers || [];
		if (!peers.length)
			return E('div', { 'class': 'usteer-card' }, [
				E('h3', {}, _('Peers')),
				E('p', { 'class': 'usteer-muted' }, _('No peers were reported by remote_hosts or remote_info.'))
			]);
		return E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Peers')),
			E('div', { 'class': 'usteer-table-wrap' }, E('table', { 'class': 'usteer-table' }, [
				E('thead', {}, E('tr', {}, [
					E('th', { 'scope': 'col' }, _('Peer name')),
					E('th', { 'scope': 'col' }, _('Address')),
					E('th', { 'scope': 'col' }, _('Identifier'))
				])),
				E('tbody', {}, peers.map(function(p) {
					return E('tr', {}, [
						E('td', {}, p.label || p.hostname || _('—')),
						E('td', {}, p.addr || _('—')),
						E('td', {}, p.id || _('—'))
					]);
				}))
			]))
		]);
	},

	_networkHearingCard: function() {
		var self = this;
		var st = this.state;
		var uiState = st.networkUI;
		var bandOptions = [
			{ value: '', label: _('All bands') },
			{ value: '2.4 GHz', label: '2.4 GHz' },
			{ value: '5 GHz', label: '5 GHz' },
			{ value: '6 GHz', label: '6 GHz' },
			{ value: 'Unknown', label: _('Unknown') }
		];
		return E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Hearing map')),
			E('p', { 'class': 'usteer-muted' },
				_('Client sightings from get_clients and local/remote BSS entries from local_info and remote_info. This is a searchable table, not a topology graph.')),
			E('div', { 'class': 'usteer-toolbar' }, [
				textInput(uiState.hearingQuery, function(ev) {
					st.networkUI.hearingQuery = ev.target.value;
					self._updateNetworkHearing();
				}, { 'type': 'search', 'placeholder': _('Search MAC, hostname, AP, BSSID, SSID, interface…'), 'aria-label': _('Search hearing map') }),
				selectInput(uiState.hearingScope, [
					{ value: '', label: _('Local and remote') },
					{ value: 'local', label: _('Local only') },
					{ value: 'remote', label: _('Remote only') }
				], function(ev) {
					st.networkUI.hearingScope = ev.target.value;
					self._updateNetworkHearing();
				}, { 'aria-label': _('Hearing source') }),
				selectInput(uiState.hearingKind, [
					{ value: '', label: _('Sightings and BSS') },
					{ value: 'sightings', label: _('Client sightings only') },
					{ value: 'bss', label: _('BSS entries only') }
				], function(ev) {
					st.networkUI.hearingKind = ev.target.value;
					self._updateNetworkHearing();
				}, { 'aria-label': _('Hearing entry type') }),
				selectInput(uiState.hearingBand, bandOptions, function(ev) {
					st.networkUI.hearingBand = ev.target.value;
					self._updateNetworkHearing();
				}, { 'aria-label': _('Hearing band') })
			]),
			E('div', { 'id': 'usteer-hearing-results' }, this._buildNetworkHearingContent())
		]);
	},

	_updateNetworkHearing: function() {
		if (!this.contentEl)
			return;
		var holder = this.contentEl.querySelector('#usteer-hearing-results');
		if (!holder)
			return;
		while (holder.firstChild)
			holder.removeChild(holder.firstChild);
		var content = this._buildNetworkHearingContent();
		content.forEach(function(node) { holder.appendChild(node); });
	},

	_buildNetworkHearingContent: function() {
		var self = this;
		var st = this.state;
		var uiState = st.networkUI;
		var query = String(uiState.hearingQuery || '').trim().toLowerCase();
		var scope = uiState.hearingScope || '';
		var kind = uiState.hearingKind || '';
		var band = uiState.hearingBand || '';
		var matchHay = function(hay, q) {
			if (!q)
				return true;
			return hay.some(function(part) { return String(part === null || part === undefined ? '' : part).toLowerCase().indexOf(q) >= 0; });
		};
		var sightings = [];
		var bss = [];
		var seenSightings = {};
		var seenBss = {};
		if (kind !== 'bss') {
			(st.clients || []).forEach(function(c) {
				(c.observations || []).forEach(function(o) {
					if (scope && o.source !== scope)
						return;
					var effectiveBand = o.band || H.bandFromFreq(o.freq) || _('Unknown');
					if (band && effectiveBand !== band)
						return;
					var hay = [c.mac, c.hostname, c.label, o.source, o.apLabel, o.apAddr, o.node, o.iface, o.radio, o.bssid, o.ssid, o.signal, effectiveBand, o.freq];
					if (!matchHay(hay, query))
						return;
					var key = [o.source, o.key || '', c.mac].join('|');
					if (seenSightings[key])
						return;
					seenSightings[key] = true;
					sightings.push({ client: c, obs: o, band: effectiveBand });
				});
			});
		}
		if (kind !== 'sightings') {
			var allEntries = (st.localEntries || []).concat(st.remoteEntries || []);
			allEntries.forEach(function(e) {
				if (scope && e.source !== scope)
					return;
				var effectiveBand = e.band || H.bandFromFreq(e.freq) || _('Unknown');
				if (band && effectiveBand !== band)
					return;
				var hay = [e.source, e.apLabel, e.apAddr, e.iface, e.radio, e.bssid, e.ssid, e.band, e.freq, e.channel, e.apClass, e.role];
				if (!matchHay(hay, query))
					return;
				var key = [e.source, e.apKey, e.radio, e.iface, e.bssid].join('|');
				if (seenBss[key])
					return;
				seenBss[key] = true;
				bss.push({ entry: e, band: effectiveBand });
			});
		}
		var blocks = [];
		if (kind !== 'bss') {
			blocks.push(E('h4', {}, _('Client sightings (%s)').format(String(sightings.length))));
			if (!sightings.length) {
				blocks.push(E('p', { 'class': 'usteer-muted' }, _('No client sightings match the current filters.')));
			} else {
				blocks.push(E('div', { 'class': 'usteer-table-wrap' }, E('table', { 'class': 'usteer-table' }, [
					E('thead', {}, E('tr', {}, [
						E('th', { 'scope': 'col' }, _('Client')),
						E('th', { 'scope': 'col' }, _('Source')),
						E('th', { 'scope': 'col' }, _('AP / node')),
						E('th', { 'scope': 'col' }, _('Radio / interface')),
						E('th', { 'scope': 'col' }, _('BSSID / SSID')),
						E('th', { 'scope': 'col' }, _('Band')),
						E('th', { 'scope': 'col' }, _('Signal'))
					])),
					E('tbody', {}, sightings.map(function(item) {
						var c = item.client;
						var o = item.obs;
						return E('tr', {}, [
							E('td', {}, [
								E('a', {
									'href': self._urlFor('clients', c.mac),
									'click': function(ev) {
										ev.preventDefault();
										st.clientsUI.query = c.mac;
										self._openClient(c.mac);
									}
								}, c.mac),
								c.hostname ? E('div', { 'class': 'usteer-muted' }, c.hostname) : null
							]),
							E('td', {}, o.source === 'local' ? _('Local') : _('Remote')),
							E('td', {}, [ o.apLabel || _('—'), o.apAddr && o.apAddr !== o.apLabel ? E('div', { 'class': 'usteer-muted' }, o.apAddr) : null ]),
							E('td', {}, [ o.radio || _('—'), o.iface ? E('div', { 'class': 'usteer-muted' }, o.iface) : null ]),
							E('td', {}, [
								o.bssid ? E('span', { 'class': 'usteer-mono' }, o.bssid) : _('—'),
								o.ssid ? E('div', { 'class': 'usteer-muted' }, o.ssid) : null
							]),
							E('td', {}, item.band),
							E('td', {}, H.formatSignal(o.signal))
						]);
					}, this))
				])));
			}
		}
		if (kind !== 'sightings') {
			blocks.push(E('h4', {}, _('BSS entries (%s)').format(String(bss.length))));
			if (!bss.length) {
				blocks.push(E('p', { 'class': 'usteer-muted' }, _('No BSS entries match the current filters.')));
			} else {
				blocks.push(E('div', { 'class': 'usteer-table-wrap' }, E('table', { 'class': 'usteer-table' }, [
					E('thead', {}, E('tr', {}, [
						E('th', { 'scope': 'col' }, _('Source')),
						E('th', { 'scope': 'col' }, _('AP')),
						E('th', { 'scope': 'col' }, _('Radio / interface')),
						E('th', { 'scope': 'col' }, _('BSSID / SSID')),
						E('th', { 'scope': 'col' }, _('Band / channel')),
						E('th', { 'scope': 'col' }, _('Clients')),
						E('th', { 'scope': 'col' }, _('Load')),
						E('th', { 'scope': 'col' }, _('Class / role'))
					])),
					E('tbody', {}, bss.map(function(item) {
						var e = item.entry;
						return E('tr', {}, [
							E('td', {}, e.source === 'local' ? _('Local') : _('Remote')),
							E('td', {}, [
								e.apLabel || _('—'),
								e.apAddr && e.apAddr !== e.apLabel ? E('div', { 'class': 'usteer-muted' }, e.apAddr) : null
							]),
							E('td', {}, [
								e.radio || _('—'),
								e.iface ? E('div', { 'class': 'usteer-muted' }, e.iface) : null
							]),
							E('td', {}, [
								e.bssid ? E('span', { 'class': 'usteer-mono' }, e.bssid) : _('—'),
								e.ssid ? E('div', { 'class': 'usteer-muted' }, e.ssid) : null
							]),
							E('td', {}, this._bandChannelText(e)),
							E('td', {}, this._countOrDash(e.nAssoc)),
							E('td', {}, this._radioLoadText(e.load, e.usePct, e.maxAssoc)),
							E('td', {}, [ e.apClass ? E('code', {}, e.apClass) : _('—'), E('div', { 'class': 'usteer-muted' }, roleLabel(e.role)) ])
						]);
					}, this))
				])));
			}
		}
		return blocks.filter(Boolean);
	},

	_renderSettings: function() {
		var st = this.state;
		var nodes = [];
		if (!st.schemaOk || !st.schema) {
			nodes.push(makeErrorCard(
				_('Daemon schema unavailable'),
				_('The daemon get_schema method is unavailable or returned an invalid schema: %s').format(st.schemaError || _('no details')),
				_('Update or restart usteer-pro so get_schema is exposed. Settings and profile pickers require the schema so every option, default and range can be validated without inventing values.')
			));
			return nodes;
		}
		if (!st.uci.loaded) {
			nodes.push(makeErrorCard(
				_('UCI configuration unavailable'),
				_('Could not read /etc/config/usteer-pro through the UCI RPC API. Saving, applying profiles and resetting defaults are disabled to avoid writing blind.'),
				_('Check the luci-app-usteer-pro ACL (uci config usteer-pro read/write) and refresh this page.')
			));
		}
		nodes.push(this._settingsProfilesCard());
		nodes.push(this._settingsAdvancedCard());
		nodes.push(this._settingsSaveCard());
		return nodes;
	},

	_profileFeatures: function(profile) {
		var st = this.state;
		var optMap = H.optionMap(st.schema);
		var provided = profile.options || {};
		var getValue = function(name) {
			var opt = optMap[name];
			var raw = H.has(provided, name) ? provided[name] : (opt ? opt.default : undefined);
			return opt ? H.normalizeOptionValue(opt, raw) : raw;
		};
		var numValue = function(name) {
			var n = Number(getValue(name));
			return Number.isFinite(n) ? n : 0;
		};
		var boolValue = function(name) { return !!getValue(name); };
		var features = [];
		var add = function(enabled, text) { features.push({ enabled: enabled, text: text }); };

		if (boolValue('monitor_only')) {
			add(true, _('Monitor-only mode: no steering, disassociation or kick'));
			add(false, _('Automatic AP and band steering'));
			return features;
		}
		var aggressiveness = numValue('aggressiveness');
		add(aggressiveness > 0, aggressiveness > 0 ?
			_('BSS transition steering (aggressiveness %s)').format(String(aggressiveness)) :
			_('BSS transition steering (disabled)'));
		add(boolValue('assoc_steering'), boolValue('assoc_steering') ? _('Association steering') : _('Association steering (disabled)'));
		add(boolValue('probe_steering'), boolValue('probe_steering') ? _('Probe-request steering') : _('Probe-request steering (disabled)'));
		var bandInterval = numValue('band_steering_interval');
		var bandThreshold = numValue('band_steering_threshold');
		add(bandInterval > 0 && bandThreshold > 0, bandInterval > 0 && bandThreshold > 0 ?
			_('Band steering every %s s with %s dB threshold').format(String(bandInterval / 1000), String(bandThreshold)) :
			_('Band steering (disabled)'));
		var loadThreshold = numValue('load_balancing_threshold');
		add(loadThreshold > 0, loadThreshold > 0 ?
			_('Load balancing between APs (threshold %s)').format(String(loadThreshold)) :
			_('Load balancing between APs (disabled)'));
		var loadKick = boolValue('load_kick_enabled');
		add(loadKick, loadKick ? _('Load-based kicks') : _('Load-based kicks (disabled)'));
		var weighting = numValue('ap_class_weighting');
		var bandGating = boolValue('ap_class_band_gating');
		add(weighting > 0 || bandGating, weighting > 0 || bandGating ?
			_('AP class capacity weighting (%s%%)').format(String(weighting)) + (bandGating ? ' + ' + _('band gating') : '') :
			_('AP class capacity weighting (disabled)'));
		return features;
	},

	_settingsProfilesCard: function() {
		var self = this;
		var st = this.state;
		var profiles = st.schema.profiles || [];
		if (!profiles.length) {
			return E('div', { 'class': 'usteer-card' }, [
				E('h3', {}, _('Roaming profile')),
				E('div', { 'class': 'usteer-alert warn' }, _('The daemon schema advertises no profiles. Advanced options remain available below.'))
			]);
		}
		var current = this._currentProfileName();
		var selected = H.has(st.settings, 'profileChoice') && st.settings.profileChoice !== null && st.settings.profileChoice !== undefined ?
			String(st.settings.profileChoice) : (current && current !== 'custom' ? current : '');
		if (selected && !H.getProfile(st.schema, selected))
			selected = '';
		var options = [ { value: '', label: _('Custom / current settings') } ].concat(profiles.map(function(profile) {
			return { value: firstString(profile.name), label: firstString(profile.title, H.profileTitle(st.schema, profile.name)) };
		}));
		var details = E('div', { 'class': 'usteer-profile-details', 'aria-live': 'polite' });
		var applyButton = E('button', {
			'type': 'button',
			'class': 'btn cbi-button-action',
			'disabled': !st.uci.loaded ? true : null
		}, _('Apply profile values'));

		var renderDetails = function(profileName) {
			while (details.firstChild)
				details.removeChild(details.firstChild);
			var profile = H.getProfile(st.schema, profileName);
			if (!profile) {
				applyButton.disabled = true;
				details.appendChild(E('div', {}, [
					E('strong', {}, _('Custom configuration')),
					E('p', { 'class': 'usteer-muted' }, _('The current settings do not match a built-in profile. Select a profile above to preview its settings and values.'))
				]));
				return;
			}
			applyButton.disabled = !st.uci.loaded;
			var title = firstString(profile.title, H.profileTitle(st.schema, profile.name));
			var description = firstString(profile.description, _('No description supplied by the daemon for this profile.'));
			var isCurrent = current === profile.name;
			var features = self._profileFeatures(profile);
			var featureList = E('ul', {}, features.map(function(feature) {
				return E('li', {}, [
					E('span', { 'class': 'usteer-feature-mark ' + (feature.enabled ? 'good' : 'bad'), 'aria-hidden': 'true' }, feature.enabled ? '✓' : '✗'),
					E('span', {}, feature.text)
				]);
			}));
			var nodes = [
				E('h4', {}, [
					title,
					isCurrent ? ' ' + _('(matches current settings)') : null
				]),
				E('p', { 'class': 'usteer-muted' }, description),
				E('h4', {}, _('What this profile does')),
				featureList
			];
			var targetMonitor = H.has(profile.options || {}, 'monitor_only') ?
				H.normalizeOptionValue(H.optionMap(st.schema).monitor_only, profile.options.monitor_only) : null;
			if (Object.keys(st.settings.rawDrafts || {}).length)
				nodes.push(E('div', { 'class': 'usteer-alert warn' }, _('You have unsaved Settings edits. Applying this profile will clear those drafts; they will not be saved.')));
			if (self._isMonitorOnly() && targetMonitor === false)
				nodes.push(E('div', { 'class': 'usteer-alert danger', 'role': 'alert' }, _('Monitor-only is currently active. This profile sets monitor_only to disabled; after applying, steering can become active.')));
			if (targetMonitor === true)
				nodes.push(E('div', { 'class': 'usteer-alert warn' }, _('This profile enables monitor_only; all steering actions will be disabled after applying.')));
			var diff = H.profileDiff(st.schema, profile, st.effective);
			if (diff.skipped.length)
				nodes.push(E('p', { 'class': 'usteer-muted' }, _('Some profile options are unavailable in this daemon schema and will be skipped.')));
			nodes.forEach(function(node) { details.appendChild(node); });
		};

		var select = selectInput(selected, options, function(ev) {
			st.settings.profileChoice = ev.target.value;
			renderDetails(ev.target.value);
		}, { 'class': 'cbi-input-select', 'id': 'usteer-profile-select', 'aria-label': _('Roaming profile') });
		applyButton.addEventListener('click', function() {
			var profile = H.getProfile(st.schema, select.value);
			if (!profile)
				return;
			var diff = H.profileDiff(st.schema, profile, st.effective);
			if (!diff.changed.length) {
				ui.addNotification(_('Profile already applied'), E('p', {}, _('No writable option changes: the current values already match this profile.')), 'info');
				return;
			}
			self._applyProfile(profile, diff.changed);
		});
		renderDetails(selected);

		return E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Roaming profile')),
			E('p', { 'class': 'usteer-muted' },
				_('Choose a tuning preset for your deployment situation. Selecting a profile only previews its settings and values; click Apply profile values to write them to /etc/config/usteer-pro. Other settings such as network, syslog, SSIDs and AP classes are never changed.')),
			E('div', { 'class': 'usteer-profile-picker' }, [ select, applyButton ]),
			details
		]);
	},

	_settingsAdvancedCard: function() {
		var self = this;
		var st = this.state;
		var options = st.schema.options || [];
		var changedCount = 0;
		options.forEach(function(opt) {
			if (opt.kind === 'section') return;
			try {
				if (!H.defaultEquals(st.schema, opt, self._settingValueForDisplay(opt)))
					changedCount++;
			} catch (e) { /* treated as unchanged indicator error */ }
		});
		var open = !!st.settings.advancedOpen;
		var nodes = [
			E('div', { 'class': 'usteer-card-head' }, [
				E('div', { 'class': 'usteer-card-title' }, [
					E('h3', {}, _('Advanced options')),
					E('div', { 'class': 'usteer-badges' }, [
						badge(_('%s options').format(String(options.length)), 'muted'),
						changedCount ? badge(_('%s changed from default').format(String(changedCount)), 'warn') : badge(_('All defaults'), 'muted')
					])
				]),
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button-action',
					'aria-expanded': open ? 'true' : 'false',
					'click': function() {
						st.settings.advancedOpen = !st.settings.advancedOpen;
						self._renderCurrent();
					}
				}, open ? _('Hide advanced options') : _('Show advanced options'))
			]),
			E('p', { 'class': 'usteer-muted' },
				_('Schema options are grouped and shown compactly. Edits are drafts until Save; refreshing the page discards them. Unknown schema types stay visible as warnings and remain read-only.'))
		];
		if (!open)
			return E('div', { 'class': 'usteer-card' }, nodes);
		var groups = [];
		options.forEach(function(opt) {
			var g = firstString(opt.group, 'general');
			if (groups.indexOf(g) < 0)
				groups.push(g);
		});
		var groupChoices = [{ value: '', label: _('All groups') }].concat(groups.map(function(g) {
			return { value: g, label: humanizeKey(g) + ' (' + g + ')' };
		}));
		nodes.push(E('div', { 'class': 'usteer-toolbar usteer-advanced-filters' }, [
			textInput(st.settings.filter, function(ev) {
				st.settings.filter = ev.target.value;
				self._updateAdvancedList();
			}, { 'type': 'search', 'placeholder': _('Search option name, group, description or type…'), 'aria-label': _('Search advanced options') }),
			selectInput(st.settings.group, groupChoices, function(ev) {
				st.settings.group = ev.target.value;
				self._updateAdvancedList();
			}, { 'aria-label': _('Filter by option group') }),
			E('label', { 'class': 'usteer-check' }, [
				E('input', {
					'type': 'checkbox',
					'checked': st.settings.changedOnly ? true : null,
					'change': function(ev) {
						st.settings.changedOnly = !!ev.target.checked;
						self._updateAdvancedList();
					}
				}),
				' ',
				_('Only options changed from default')
			])
		]));
		nodes.push(E('div', { 'id': 'usteer-advanced-body' }, this._buildAdvancedList()));
		return E('div', { 'class': 'usteer-card' }, nodes);
	},

	_updateAdvancedList: function() {
		if (!this.contentEl)
			return;
		var holder = this.contentEl.querySelector('#usteer-advanced-body');
		if (!holder)
			return;
		while (holder.firstChild)
			holder.removeChild(holder.firstChild);
		this._buildAdvancedList().forEach(function(node) { holder.appendChild(node); });
	},

	_buildAdvancedList: function() {
		var self = this;
		var st = this.state;
		var options = st.schema.options || [];
		var q = String(st.settings.filter || '').trim().toLowerCase();
		var groupFilter = st.settings.group || '';
		var changedOnly = !!st.settings.changedOnly;
		var filtered = options.filter(function(opt) {
			var group = firstString(opt.group, 'general');
			if (groupFilter && group !== groupFilter)
				return false;
			if (q) {
				var hay = [opt.name, group, opt.description, opt.type, opt.unit, opt.default].join(' ').toLowerCase();
				if (hay.indexOf(q) < 0)
					return false;
			}
			if (changedOnly) {
				if (opt.kind === 'section')
					return false;
				try {
					var draftChanged = H.has(st.settings.rawDrafts, opt.name) &&
						!H.valuesEqual(H.normalizeOptionValue(opt, self._settingValueForDisplay(opt)), H.normalizeOptionValue(opt, st.effective[opt.name]));
					if (!draftChanged && H.defaultEquals(st.schema, opt, self._settingValueForDisplay(opt)))
						return false;
				} catch (e) {
					return true;
				}
			}
			return true;
		});
		if (!filtered.length) {
			return [E('p', { 'class': 'usteer-muted' }, options.length ? _('No options match the current search or filters.') : _('The daemon schema defines no options.'))];
		}
		var order = [];
		var buckets = {};
		filtered.forEach(function(opt) {
			var g = firstString(opt.group, 'general');
			if (!buckets[g]) {
				buckets[g] = [];
				order.push(g);
			}
			buckets[g].push(opt);
		});
		var blocks = [];
		order.forEach(function(group) {
			var opts = buckets[group];
			blocks.push(E('div', { 'class': 'usteer-opt-group' }, [
				E('h4', { 'class': 'usteer-opt-group-head' }, [
					humanizeKey(group),
					E('span', { 'class': 'usteer-opt-group-count' }, _('%s options').format(String(opts.length)))
				]),
				E('div', { 'class': 'usteer-opt-list' }, opts.map(function(opt) {
					return self._buildAdvancedOptionRow(opt);
				}))
			]));
		});
		return blocks;
	},

	_buildAdvancedOptionRow: function(opt) {
		var self = this;
		var st = this.state;
		var id = safeDomId('opt-' + opt.name);
		var changed = false;
		if (opt.kind !== 'section') {
			try {
				changed = !H.defaultEquals(st.schema, opt, this._settingValueForDisplay(opt));
			} catch (e) {
				changed = true;
			}
		}
		var defVal = H.normalizeOptionValue(opt, opt.default);
		var rangeText = H.rangeText(opt);
		var err = st.settings.validation[opt.name] || '';
		var typeText = firstString(opt.type, opt.kind || _('unknown'));
		var metaParts = [
			_('Type: %s').format(typeText),
			_('Default / recommended: %s').format(this._formatOptionValue(opt, defVal))
		];
		if (opt.min != null || opt.max != null)
			metaParts.push(_('Range: %s').format(rangeText));
		else if (opt.unit)
			metaParts.push(_('Unit: %s').format(opt.unit));
		var info = [
			E('div', { 'class': 'usteer-opt-head' }, [
				E('code', { 'class': 'usteer-opt-name' }, opt.name),
				E('span', {
					'class': 'usteer-badge warn',
					'data-opt-changed': safeDomId(opt.name),
					'style': changed ? '' : 'display:none'
				}, _('Changed'))
			])
		];
		var descText = firstString(opt.description, '');
		if (descText)
			info.push(E('p', { 'class': 'usteer-opt-desc' }, descText));
		info.push(E('div', { 'class': 'usteer-opt-meta' }, metaParts.join(' · ')));
		var controls;
		if (opt.kind === 'section') {
			var spec = H.sectionSpecByOption(st.schema, opt.name);
			var sectionNodes = [];
			if (!spec || !spec.fields || !spec.fields.length) {
				sectionNodes.push(E('div', { 'class': 'usteer-alert warn' },
					_('Schema mismatch: section option %s has no dedicated editor mapping in this app. Its value is shown read-only so it is not hidden.').format(opt.name)));
			} else {
				sectionNodes.push(E('p', { 'class': 'usteer-muted' },
					_('Edit these entries in the %s view; the schema-defined fields are %s.').format(
						spec.view === 'clients' ? _('Clients') : _('Network'),
						spec.fields.map(function(f) { return f.uci; }).join(', '))));
				sectionNodes.push(E('div', { 'class': 'usteer-actions' }, [
					E('a', {
						'class': 'btn',
						'href': this._urlFor(spec.view === 'clients' ? 'clients' : 'network')
					}, spec.view === 'clients' ? _('Open Clients overrides') : _('Open Network class and radio editor'))
				]));
			}
			sectionNodes.push(E('pre', { 'class': 'usteer-muted usteer-section-value' }, formatValue(st.effective[opt.name])));
			controls = E('div', { 'class': 'usteer-opt-control' }, sectionNodes);
		} else if (opt.unknownType) {
			controls = E('div', { 'class': 'usteer-opt-control' }, [
				E('div', { 'class': 'usteer-alert warn', 'role': 'note' },
					_('Unsupported schema type "%s": this option is shown read-only so its value is not changed by accident.').format(opt.type)),
				E('pre', { 'class': 'usteer-muted usteer-section-value' }, formatValue(st.effective[opt.name]))
			]);
		} else {
			var input;
			var raw = this._rawDraftFor(opt);
			if (opt.kind === 'bool') {
				input = E('label', { 'class': 'usteer-check' }, [
					E('input', {
						'id': id,
						'type': 'checkbox',
						'checked': raw ? true : null,
						'change': function(ev) { self._setSettingDraft(opt, !!ev.target.checked); }
					}),
					' ',
					raw ? _('Enabled') : _('Disabled')
				]);
				input.addEventListener('change', function(ev) {
					var textNode = ev.target.nextSibling;
					if (textNode && textNode.nodeType === 3)
						textNode.nodeValue = ev.target.checked ? ' ' + _('Enabled') : ' ' + _('Disabled');
				});
			} else if (opt.kind === 'string' && opt.values && opt.values.length) {
				var opts = opt.values.map(function(v) { return { value: String(v), label: String(v) }; });
				if (opts.every(function(o) { return o.value !== String(raw); }))
					opts.push({ value: String(raw), label: String(raw) + ' (' + _('not in schema values') + ')' });
				input = E('select', {
					'id': id,
					'class': 'cbi-input-select',
					'change': function(ev) { self._setSettingDraft(opt, ev.target.value); }
				}, opts.map(function(o) {
					return E('option', { 'value': o.value, 'selected': o.value === String(raw) ? true : null }, o.label);
				}));
			} else if (opt.kind === 'list') {
				var listItems = H.listOptionItems(opt, raw);
				input = E('textarea', {
					'id': id,
					'class': 'cbi-input-textarea',
					'rows': 2,
					'placeholder': _('One value per line'),
					'input': function(ev) { self._setSettingDraft(opt, ev.target.value); }
				}, listItems.join('\n'));
				if (!listItems.length)
					input.value = String(raw || '');
			} else {
				var attrs = {
					'id': id,
					'type': 'text',
					'class': 'cbi-input-text',
					'value': String(raw === null || raw === undefined ? '' : raw),
					'input': function(ev) { self._setSettingDraft(opt, ev.target.value); }
				};
				if (opt.kind === 'int' || opt.kind === 'uint')
					attrs['inputmode'] = 'numeric';
				if (opt.unit)
					attrs['placeholder'] = opt.unit;
				input = E('input', attrs);
			}
			var resetBtn = E('button', {
				'type': 'button',
				'class': 'btn usteer-opt-reset',
				'title': _('Reset to default'),
				'data-opt-reset': safeDomId(opt.name),
				'style': changed ? '' : 'display:none',
				'click': function() { self._resetSettingFieldToDefault(opt); }
			}, _('Reset'));
			controls = E('div', { 'class': 'usteer-opt-control' }, [
				E('div', { 'class': 'usteer-opt-control-row' }, [ input, resetBtn ]),
				E('div', { 'class': 'usteer-error', 'data-opt-error': safeDomId(opt.name), 'role': 'alert', 'style': err ? '' : 'display:none' }, err)
			]);
		}
		return E('div', { 'class': 'usteer-opt', 'data-option': opt.name }, [
			E('div', { 'class': 'usteer-opt-info' }, info),
			controls
		]);
	},

	_resetSettingFieldToDefault: function(opt) {
		var st = this.state;
		var def = H.normalizeOptionValue(opt, opt.default);
		delete st.settings.rawDrafts[opt.name];
		delete st.settings.validation[opt.name];
		var cur = H.normalizeOptionValue(opt, st.effective[opt.name]);
		if (!H.valuesEqual(def, cur)) {
			var raw;
			if (opt.kind === 'bool')
				raw = !!def;
			else if (opt.kind === 'list')
				raw = (Array.isArray(def) ? def : []).join('\n');
			else
				raw = def === null || def === undefined ? '' : String(def);
			st.settings.rawDrafts[opt.name] = raw;
			var parsed = this._parseRawDraft(opt, raw);
			var err = parsed.error || H.validateOption(opt, parsed.value);
			if (err)
				st.settings.validation[opt.name] = err;
		}
		if (this.contentEl) {
			var row = this.contentEl.querySelector('[data-option="' + safeDomId(opt.name) + '"]');
			var ctrl = row ? row.querySelector('#' + safeDomId('opt-' + opt.name)) : null;
			var displayRaw = this._rawDraftFor(opt);
			if (ctrl) {
				if (opt.kind === 'bool') {
					ctrl.checked = !!displayRaw;
					var label = ctrl.parentNode;
					if (label && label.lastChild && label.lastChild.nodeType === 3)
						label.lastChild.nodeValue = ctrl.checked ? ' ' + _('Enabled') : ' ' + _('Disabled');
				} else {
					ctrl.value = String(displayRaw === null || displayRaw === undefined ? '' : displayRaw);
				}
			}
		}
		this._updateOptionRowUi(opt);
	},

	_settingsSaveCard: function() {
		var self = this;
		var st = this.state;
		var draftCount = Object.keys(st.settings.rawDrafts || {}).length;
		var validationCount = Object.keys(st.settings.validation || {}).length;
		var disabled = !st.uci.loaded;
		var trigger = function(fn) {
			try {
				self._runAction(Promise.resolve(fn()));
			} catch (err) {
				if (!isHandledError(err))
					ui.addNotification(_('Action failed'), E('p', {}, errorText(err)), 'error');
			}
		};
		return E('div', { 'class': 'usteer-card' }, [
			E('h3', {}, _('Apply and reset')),
			E('p', { 'class': 'usteer-muted' },
				_('Drafts stay in this page until you save. Save writes explicit UCI options to the global section of /etc/config/usteer-pro without touching unrelated network, interface, SSID, syslog/logging, class or per-MAC override sections. Save & Apply also asks LuCI to apply the configuration.')),
			E('p', {}, draftCount ?
				_('Unsaved drafts: %s%s').format(String(draftCount), validationCount ? _(' (%s with validation errors)').format(String(validationCount)) : '') :
				_('No unsaved Settings drafts.')),
			E('div', { 'class': 'usteer-actions' }, [
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button-action important',
					'disabled': disabled ? true : null,
					'click': function() { trigger(function() { return self.handleSave(); }); }
				}, _('Save')),
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button-apply important',
					'disabled': disabled ? true : null,
					'click': function() { trigger(function() { return self.handleSaveApply(null, 'reload'); }); }
				}, _('Save & Apply')),
				E('button', {
					'type': 'button',
					'class': 'btn',
					'disabled': !draftCount ? true : null,
					'click': function() { trigger(function() { return self.handleReset(); }); }
				}, _('Reset unsaved edits')),
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button-negative',
					'disabled': disabled ? true : null,
					'click': function() { self._openResetConfirm(); }
				}, _('Reset to automatic defaults…'))
			]),
			E('p', { 'class': 'usteer-muted' },
				_('Reset to automatic defaults asks for confirmation, lists each affected option, and preserves general/network/interface/SSID/hostname, syslog/logging/event-log, monitor-only safety, per-client override and AP class/radio settings.'))
		]);
	}
});
